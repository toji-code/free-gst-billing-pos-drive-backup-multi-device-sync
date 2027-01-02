/**
 * Pure-Node Optional BYOK MCP AI Chatbot Orchestrator.
 *
 * STRICT SECURITY & COST GUARDRAILS (ENFORCED IN CODE OUTSIDE THE LLM):
 * 1. ZERO `electron` imports — safe inside worker_threads, tests, and MCP server.
 * 2. Strictly OFF by default (`DISABLED` error returned immediately with 0 HTTP calls).
 * 3. Direct multi-provider HTTP (Gemini, OpenAI, Anthropic, OpenRouter, Ollama, Custom OpenAI-compatible).
 * 4. Read-only MCP tool execution ONLY: rejects any unknown or non-allowlisted tool name.
 * 5. Hard `maxToolSteps` loop cap (default 5, clamped 1..8) + 12 KB / 50-row output truncation + 30s timeout.
 * 6. ZERO secret leakage: never includes API keys, passwords, or vault paths in prompts or tool outputs.
 */
import { SQLiteConnection } from '../db/connection';
import {
  AiChatbotInternalConfig,
  ApiVaultService,
  DEFAULT_CHATBOT_BASE_URLS,
} from './api-vault.service';
import {
  BgsToolDefinition,
  createBgsToolRegistry,
  EWayBillStatusProvider,
} from '../mcp/tool-registry';

export interface ChatbotMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatbotToolUsage {
  name: string;
  summary: string;
  isError?: boolean;
}

export interface ChatbotSendResult {
  success: boolean;
  code?: 'DISABLED' | 'VAULT_LOCKED' | 'CONFIG_INVALID' | 'PROVIDER_ERROR' | 'NETWORK_ERROR' | 'STEP_LIMIT';
  reply?: string;
  toolsUsed?: ChatbotToolUsage[];
  provider?: string;
  model?: string;
  error?: string;
}

export interface ChatbotTestResult {
  success: boolean;
  code?: 'DISABLED' | 'VAULT_LOCKED' | 'CONFIG_INVALID' | 'PROVIDER_ERROR' | 'NETWORK_ERROR';
  provider?: string;
  model?: string;
  latencyMs?: number;
  message?: string;
  error?: string;
}

const MAX_TOOL_OUTPUT_BYTES = 12 * 1024;
const MAX_ARRAY_ITEMS = 50;

const SYSTEM_PROMPT = [
  'You are BGS Business Assistant, a strictly read-only accounting and GST helper inside BGS Billing Software.',
  'Always answer using verified numbers from the provided MCP tools. Use Indian Rupee formatting (₹) and concise bullet points.',
  'You cannot create, edit, delete, or file invoices or government E-Way Bills. If the user asks to generate or cancel an E-Way Bill or modify data, guide them to the corresponding app screen.',
].join(' ');

function truncateData(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[truncated]';
  if (Array.isArray(value)) {
    const sliced = value.slice(0, MAX_ARRAY_ITEMS).map((v) => truncateData(v, depth + 1));
    if (value.length > MAX_ARRAY_ITEMS) {
      return [...sliced, { _truncated: `${value.length - MAX_ARRAY_ITEMS} more rows omitted` }];
    }
    return sliced;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      // Defensive redaction in case any key looks like a secret
      if (/secret|password|apikey|api_key|authtoken/i.test(k)) continue;
      out[k] = truncateData(v, depth + 1);
    }
    return out;
  }
  if (typeof value === 'string' && value.length > 1500) {
    return `${value.slice(0, 1500)}…`;
  }
  return value;
}

function serializeToolOutput(summary: string, data: unknown): string {
  const safeData = truncateData(data);
  let text = JSON.stringify({ summary, data: safeData });
  if (Buffer.byteLength(text, 'utf8') > MAX_TOOL_OUTPUT_BYTES) {
    text = `${text.slice(0, MAX_TOOL_OUTPUT_BYTES - 60)}… [output truncated at 12 KB]`;
  }
  return text;
}

function translateProviderError(provider: string, status: number, bodyText: string): string {
  const snippet = bodyText.slice(0, 200).replace(/\s+/g, ' ').trim();
  if (status === 401 || status === 403) {
    return `Invalid API key or unauthorized (${status}) for ${provider}. Check Settings → API Settings.`;
  }
  if (status === 429) {
    return `Rate limit / quota exceeded (429) from ${provider}. Wait a moment or check your billing quota.`;
  }
  if (status === 404) {
    return `Model or endpoint not found (404) on ${provider}. Verify model name and Base URL.`;
  }
  if (status >= 500) {
    return `${provider} server error (${status}). Please try again later.`;
  }
  return snippet ? `${provider} error (${status}): ${snippet}` : `${provider} error (${status}).`;
}

function translateNetworkError(provider: string, err: any): string {
  if (err?.name === 'AbortError') return `Request to ${provider} timed out after 30s.`;
  const msg = String(err?.cause?.code || err?.code || err?.message || err);
  if (msg.includes('ECONNREFUSED') && provider === 'ollama') {
    return 'Cannot connect to local Ollama (127.0.0.1:11434). Make sure Ollama is running (`ollama serve`).';
  }
  if (msg.includes('ECONNREFUSED')) return `Connection refused by ${provider} endpoint.`;
  if (msg.includes('ENOTFOUND')) return `Network offline or host unreachable for ${provider}.`;
  return `Network error talking to ${provider}: ${msg}`;
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs = 30000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export class McpChatbotService {
  private readonly vault: ApiVaultService;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly nowFn: () => number;

  constructor(opts: {
    vault: ApiVaultService;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    nowFn?: () => number;
  }) {
    this.vault = opts.vault;
    this.fetchImpl = opts.fetchImpl || globalThis.fetch;
    this.timeoutMs = opts.timeoutMs ?? 30000;
    this.nowFn = opts.nowFn || (() => Date.now());
  }

  private getConfigOrError():
    | { ok: true; config: AiChatbotInternalConfig }
    | { ok: false; code: 'DISABLED' | 'VAULT_LOCKED' | 'CONFIG_INVALID'; error: string } {
    const read = this.vault.readInternal();
    if (read.status === 'VAULT_LOCKED') {
      return { ok: false, code: 'VAULT_LOCKED', error: read.error || 'API Vault is locked.' };
    }
    const cfg = read.config.aiChatbot;
    if (!cfg.enabled) {
      return {
        ok: false,
        code: 'DISABLED',
        error: 'AI Business Chatbot is disabled. Enable it in Settings → API Settings.',
      };
    }
    if (cfg.provider !== 'ollama' && cfg.provider !== 'custom' && !cfg.apiKey) {
      return {
        ok: false,
        code: 'CONFIG_INVALID',
        error: `Please enter your ${cfg.provider} API key in Settings → API Settings.`,
      };
    }
    return { ok: true, config: cfg };
  }

  public listAvailableTools(
    db: SQLiteConnection,
    getEWayBillApiStatus?: EWayBillStatusProvider
  ): Array<{ name: string; title: string; description: string }> {
    return createBgsToolRegistry(db, { getEWayBillApiStatus }).map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
    }));
  }

  private async executeAllowlistedTool(
    toolMap: Map<string, BgsToolDefinition>,
    db: SQLiteConnection,
    name: string,
    args: Record<string, any>,
    toolsUsed: ChatbotToolUsage[]
  ): Promise<string> {
    const tool = toolMap.get(name);
    if (!tool) {
      const msg = `Blocked non-allowlisted or unknown tool "${name}". Only read-only BGS MCP tools are permitted.`;
      toolsUsed.push({ name, summary: msg, isError: true });
      return serializeToolOutput(msg, { error: msg });
    }
    // Enforce strict read-only query mode during tool execution
    try {
      const prev = db.prepare('PRAGMA query_only').get() as any;
      const wasOn = Number(prev?.query_only ?? prev?.['query_only'] ?? 0) === 1;
      if (!wasOn) {
        try {
          db.exec('PRAGMA query_only = ON');
        } catch {
          // ignore if connection wrapper doesn't support exec pragma toggling
        }
      }
      try {
        const res = await tool.execute(args || {});
        toolsUsed.push({ name, summary: res.summary, isError: res.isError });
        return serializeToolOutput(res.summary, res.data);
      } finally {
        if (!wasOn) {
          try {
            db.exec('PRAGMA query_only = OFF');
          } catch {
            // ignore
          }
        }
      }
    } catch (err: any) {
      const msg = err?.message || String(err);
      toolsUsed.push({ name, summary: msg, isError: true });
      return serializeToolOutput(`Error: ${msg}`, { error: msg });
    }
  }

  public async sendMessage(params: {
    db: SQLiteConnection;
    messages: ChatbotMessage[];
    getEWayBillApiStatus?: EWayBillStatusProvider;
  }): Promise<ChatbotSendResult> {
    const cfgRes = this.getConfigOrError();
    if (!cfgRes.ok) {
      return { success: false, code: cfgRes.code, error: cfgRes.error };
    }
    const cfg = cfgRes.config;
    const registry = createBgsToolRegistry(params.db, {
      getEWayBillApiStatus: params.getEWayBillApiStatus,
    });
    const toolMap = new Map(registry.map((t) => [t.name, t]));
    const toolsUsed: ChatbotToolUsage[] = [];
    const maxSteps = Math.max(1, Math.min(8, cfg.maxToolSteps || 5));

    try {
      if (cfg.provider === 'gemini') {
        const reply = await this.runGeminiLoop(cfg, registry, toolMap, params.db, params.messages, toolsUsed, maxSteps);
        return { success: true, reply, toolsUsed, provider: cfg.provider, model: cfg.model };
      }
      if (cfg.provider === 'anthropic') {
        const reply = await this.runAnthropicLoop(cfg, registry, toolMap, params.db, params.messages, toolsUsed, maxSteps);
        return { success: true, reply, toolsUsed, provider: cfg.provider, model: cfg.model };
      }
      const reply = await this.runOpenAiCompatibleLoop(cfg, registry, toolMap, params.db, params.messages, toolsUsed, maxSteps);
      return { success: true, reply, toolsUsed, provider: cfg.provider, model: cfg.model };
    } catch (err: any) {
      if (err?.__bgsCode) {
        return {
          success: false,
          code: err.__bgsCode,
          toolsUsed,
          provider: cfg.provider,
          model: cfg.model,
          error: err.message,
        };
      }
      return {
        success: false,
        code: 'NETWORK_ERROR',
        toolsUsed,
        provider: cfg.provider,
        model: cfg.model,
        error: translateNetworkError(cfg.provider, err),
      };
    }
  }

  public async testConnection(): Promise<ChatbotTestResult> {
    const cfgRes = this.getConfigOrError();
    if (!cfgRes.ok) {
      return { success: false, code: cfgRes.code, error: cfgRes.error };
    }
    const cfg = cfgRes.config;
    const start = this.nowFn();
    try {
      let url = '';
      let init: RequestInit = {};
      if (cfg.provider === 'gemini') {
        const base = (cfg.baseUrl || DEFAULT_CHATBOT_BASE_URLS.gemini).replace(/\/+$/, '');
        url = `${base}/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
        init = {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }],
            generationConfig: { maxOutputTokens: 8 },
          }),
        };
      } else if (cfg.provider === 'anthropic') {
        const base = (cfg.baseUrl || DEFAULT_CHATBOT_BASE_URLS.anthropic).replace(/\/+$/, '');
        url = `${base}/messages`;
        init = {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': cfg.apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: cfg.model,
            max_tokens: 8,
            messages: [{ role: 'user', content: 'Reply with OK' }],
          }),
        };
      } else {
        const base = (cfg.baseUrl || DEFAULT_CHATBOT_BASE_URLS[cfg.provider]).replace(/\/+$/, '');
        url = `${base}/chat/completions`;
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
        init = {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: cfg.model,
            max_tokens: 8,
            messages: [{ role: 'user', content: 'Reply with OK' }],
          }),
        };
      }

      const res = await fetchWithTimeout(this.fetchImpl, url, init, this.timeoutMs);
      const text = await res.text();
      if (!res.ok) {
        return {
          success: false,
          code: 'PROVIDER_ERROR',
          provider: cfg.provider,
          model: cfg.model,
          error: translateProviderError(cfg.provider, res.status, text),
        };
      }
      const latencyMs = Math.max(0, this.nowFn() - start);
      return {
        success: true,
        provider: cfg.provider,
        model: cfg.model,
        latencyMs,
        message: `Connected to ${cfg.provider} (${cfg.model}) in ${latencyMs} ms. Read-only MCP guard active.`,
      };
    } catch (err: any) {
      return {
        success: false,
        code: 'NETWORK_ERROR',
        provider: cfg.provider,
        model: cfg.model,
        error: translateNetworkError(cfg.provider, err),
      };
    }
  }

  private async runGeminiLoop(
    cfg: AiChatbotInternalConfig,
    registry: BgsToolDefinition[],
    toolMap: Map<string, BgsToolDefinition>,
    db: SQLiteConnection,
    messages: ChatbotMessage[],
    toolsUsed: ChatbotToolUsage[],
    maxSteps: number
  ): Promise<string> {
    const base = (cfg.baseUrl || DEFAULT_CHATBOT_BASE_URLS.gemini).replace(/\/+$/, '');
    const url = `${base}/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
    const functionDeclarations = registry.map((t) => ({
      name: t.name,
      description: t.description,
      parameters: t.jsonSchema,
    }));
    const contents: any[] = messages.slice(-12).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

    for (let step = 0; step < maxSteps; step++) {
      const res = await fetchWithTimeout(
        this.fetchImpl,
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
            contents,
            tools: [{ functionDeclarations }],
          }),
        },
        this.timeoutMs
      );
      const text = await res.text();
      if (!res.ok) {
        const err: any = new Error(translateProviderError('gemini', res.status, text));
        err.__bgsCode = 'PROVIDER_ERROR';
        throw err;
      }
      const data = JSON.parse(text);
      const parts: any[] = data?.candidates?.[0]?.content?.parts || [];
      const calls = parts.filter((p) => p?.functionCall);
      if (calls.length === 0) {
        return parts.map((p) => p?.text || '').join('').trim() || 'No response returned.';
      }
      contents.push({ role: 'model', parts });
      const responseParts: any[] = [];
      for (const part of calls) {
        const fc = part.functionCall;
        const outputText = await this.executeAllowlistedTool(toolMap, db, String(fc.name || ''), fc.args || {}, toolsUsed);
        responseParts.push({
          functionResponse: {
            name: fc.name,
            response: { result: outputText },
          },
        });
      }
      contents.push({ role: 'user', parts: responseParts });
    }

    const err: any = new Error(`Reached maximum tool call limit (${maxSteps} steps). Please ask a more specific question.`);
    err.__bgsCode = 'STEP_LIMIT';
    throw err;
  }

  private async runOpenAiCompatibleLoop(
    cfg: AiChatbotInternalConfig,
    registry: BgsToolDefinition[],
    toolMap: Map<string, BgsToolDefinition>,
    db: SQLiteConnection,
    messages: ChatbotMessage[],
    toolsUsed: ChatbotToolUsage[],
    maxSteps: number
  ): Promise<string> {
    const base = (cfg.baseUrl || DEFAULT_CHATBOT_BASE_URLS[cfg.provider]).replace(/\/+$/, '');
    const url = `${base}/chat/completions`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
    const tools = registry.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.jsonSchema,
      },
    }));
    const history: any[] = [
      { role: 'system', content: SYSTEM_PROMPT },
      ...messages.slice(-12).map((m) => ({ role: m.role, content: m.content })),
    ];

    for (let step = 0; step < maxSteps; step++) {
      const res = await fetchWithTimeout(
        this.fetchImpl,
        url,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ model: cfg.model, messages: history, tools, tool_choice: 'auto' }),
        },
        this.timeoutMs
      );
      const text = await res.text();
      if (!res.ok) {
        const err: any = new Error(translateProviderError(cfg.provider, res.status, text));
        err.__bgsCode = 'PROVIDER_ERROR';
        throw err;
      }
      const data = JSON.parse(text);
      const msg = data?.choices?.[0]?.message;
      const toolCalls: any[] = Array.isArray(msg?.tool_calls) ? msg.tool_calls : [];
      if (toolCalls.length === 0) {
        return String(msg?.content || '').trim() || 'No response returned.';
      }
      history.push(msg);
      for (const tc of toolCalls) {
        const fnName = String(tc?.function?.name || '');
        let args: Record<string, any> = {};
        try {
          args = tc?.function?.arguments ? JSON.parse(tc.function.arguments) : {};
        } catch {
          args = {};
        }
        const outputText = await this.executeAllowlistedTool(toolMap, db, fnName, args, toolsUsed);
        history.push({ role: 'tool', tool_call_id: tc.id || fnName, content: outputText });
      }
    }

    const err: any = new Error(`Reached maximum tool call limit (${maxSteps} steps). Please ask a more specific question.`);
    err.__bgsCode = 'STEP_LIMIT';
    throw err;
  }

  private async runAnthropicLoop(
    cfg: AiChatbotInternalConfig,
    registry: BgsToolDefinition[],
    toolMap: Map<string, BgsToolDefinition>,
    db: SQLiteConnection,
    messages: ChatbotMessage[],
    toolsUsed: ChatbotToolUsage[],
    maxSteps: number
  ): Promise<string> {
    const base = (cfg.baseUrl || DEFAULT_CHATBOT_BASE_URLS.anthropic).replace(/\/+$/, '');
    const url = `${base}/messages`;
    const tools = registry.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.jsonSchema,
    }));
    const history: any[] = messages.slice(-12).map((m) => ({ role: m.role, content: m.content }));

    for (let step = 0; step < maxSteps; step++) {
      const res = await fetchWithTimeout(
        this.fetchImpl,
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': cfg.apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: cfg.model,
            max_tokens: 1024,
            system: SYSTEM_PROMPT,
            tools,
            messages: history,
          }),
        },
        this.timeoutMs
      );
      const text = await res.text();
      if (!res.ok) {
        const err: any = new Error(translateProviderError('anthropic', res.status, text));
        err.__bgsCode = 'PROVIDER_ERROR';
        throw err;
      }
      const data = JSON.parse(text);
      const blocks: any[] = Array.isArray(data?.content) ? data.content : [];
      const toolUses = blocks.filter((b) => b?.type === 'tool_use');
      if (toolUses.length === 0) {
        return blocks
          .filter((b) => b?.type === 'text')
          .map((b) => b.text || '')
          .join('')
          .trim() || 'No response returned.';
      }
      history.push({ role: 'assistant', content: blocks });
      const toolResults: any[] = [];
      for (const tu of toolUses) {
        const outputText = await this.executeAllowlistedTool(toolMap, db, String(tu.name || ''), tu.input || {}, toolsUsed);
        toolResults.push({ type: 'tool_result', tool_use_id: tu.id, content: outputText });
      }
      history.push({ role: 'user', content: toolResults });
    }

    const err: any = new Error(`Reached maximum tool call limit (${maxSteps} steps). Please ask a more specific question.`);
    err.__bgsCode = 'STEP_LIMIT';
    throw err;
  }
}
