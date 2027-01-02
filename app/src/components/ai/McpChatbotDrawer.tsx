import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  ChevronDown,
  ChevronRight,
  Loader2,
  Send,
  Settings,
  ShieldCheck,
  Square,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useUIStore } from '../../store/ui.store';
import { useCompanyStore } from '../../store/company.store';

interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
  toolsUsed?: Array<{ name: string; summary: string; isError?: boolean }>;
  isError?: boolean;
}

const STARTER_PROMPTS = [
  "Today's sales & cash summary",
  'Top 10 overdue customers',
  'Show >₹50k bills pending E-Way Bill',
  'Low stock items',
  'This month GST summary',
];

interface McpChatbotDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  provider?: string;
  model?: string;
}

export const McpChatbotDrawer: React.FC<McpChatbotDrawerProps> = ({
  isOpen,
  onClose,
  provider = '',
  model = '',
}) => {
  const { setCurrentRoute, setSettingsTargetTab } = useUIStore();
  const activeCompanyId = useCompanyStore((s) => s.activeCompany?.id || '');
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [expandedToolsIdx, setExpandedToolsIdx] = useState<number | null>(null);
  const cancelTokenRef = useRef(0);
  const activeRequestIdRef = useRef<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  // Company-switch isolation: immediately abort active request and wipe previous company's chat
  useEffect(() => {
    cancelTokenRef.current++;
    if (activeRequestIdRef.current) {
      const reqId = activeRequestIdRef.current;
      activeRequestIdRef.current = null;
      void window.api?.abortChatbotMessage?.(reqId);
    }
    setTurns([]);
    setInput('');
    setBusy(false);
    setExpandedToolsIdx(null);
  }, [activeCompanyId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, busy]);

  if (!isOpen) return null;

  const sendPrompt = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    const token = ++cancelTokenRef.current;
    const reqId = `chat-${Date.now()}-${token}`;
    activeRequestIdRef.current = reqId;
    const nextTurns: ChatTurn[] = [...turns, { role: 'user', content: trimmed }];
    setTurns(nextTurns);
    setInput('');
    setBusy(true);

    try {
      const res = await window.api?.sendChatbotMessage?.(
        nextTurns.map((t) => ({ role: t.role, content: t.content })),
        reqId
      );
      if (cancelTokenRef.current !== token) return;
      if (res?.success) {
        setTurns((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: res.reply || 'No response returned.',
            toolsUsed: res.toolsUsed || [],
          },
        ]);
      } else {
        setTurns((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: res?.error || 'Assistant could not answer. Check Settings → API Settings.',
            toolsUsed: res?.toolsUsed || [],
            isError: true,
          },
        ]);
      }
    } catch (err: any) {
      if (cancelTokenRef.current !== token) return;
      setTurns((prev) => [
        ...prev,
        { role: 'assistant', content: err?.message || 'Request failed.', isError: true },
      ]);
    } finally {
      if (activeRequestIdRef.current === reqId) activeRequestIdRef.current = null;
      if (cancelTokenRef.current === token) setBusy(false);
    }
  };

  const handleStop = () => {
    cancelTokenRef.current++;
    if (activeRequestIdRef.current) {
      const reqId = activeRequestIdRef.current;
      activeRequestIdRef.current = null;
      void window.api?.abortChatbotMessage?.(reqId);
    }
    setBusy(false);
  };

  const openApiSettings = () => {
    onClose();
    setSettingsTargetTab('api-settings' as any);
    setCurrentRoute('settings');
  };

  return (
    <div className="fixed inset-0 z-[120] flex justify-end bg-black/40 backdrop-blur-[1px]" onClick={onClose}>
      <div
        className="w-full max-w-md h-full bg-card border-l border-border shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2 bg-secondary/40">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="h-7 w-7 rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <Bot className="w-4 h-4" />
              </div>
              <span className="text-sm font-bold text-foreground truncate">AI Business Assistant</span>
            </div>
            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
                <ShieldCheck className="w-3 h-3" /> Read-Only MCP Active
              </span>
              {(provider || model) && (
                <span className="px-1.5 py-0.5 rounded bg-secondary text-muted-foreground font-mono text-[10px] truncate max-w-[190px]">
                  {provider}{model ? ` · ${model}` : ''}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={openApiSettings}
              title="API Settings"
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setTurns([])}
              title="Clear Chat"
              className="p-1.5 rounded-lg text-muted-foreground hover:text-rose-500 hover:bg-secondary"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close"
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
          {turns.length === 0 ? (
            <div className="space-y-4 py-4">
              <div className="text-center space-y-1">
                <div className="text-xs font-semibold text-foreground">Ask your business books in plain English</div>
                <div className="text-[11px] text-muted-foreground">
                  Powered by verified read-only MCP tools. Never modifies data or files government bills.
                </div>
              </div>
              <div className="flex flex-wrap gap-2 justify-center">
                {STARTER_PROMPTS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => void sendPrompt(chip)}
                    className="px-2.5 py-1.5 rounded-full border border-border bg-secondary/50 hover:bg-secondary text-[11px] font-medium text-foreground transition-colors"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            turns.map((turn, idx) => (
              <div
                key={idx}
                className={`flex flex-col ${turn.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] rounded-xl px-3 py-2 text-xs whitespace-pre-wrap break-words leading-relaxed select-text ${
                    turn.role === 'user'
                      ? 'bg-primary text-primary-foreground'
                      : turn.isError
                        ? 'bg-rose-500/10 border border-rose-500/35 text-rose-700 dark:text-rose-200'
                        : 'bg-secondary/70 border border-border text-foreground'
                  }`}
                >
                  {turn.content}
                </div>
                {turn.toolsUsed && turn.toolsUsed.length > 0 && (
                  <div className="mt-1 max-w-[90%]">
                    <button
                      type="button"
                      onClick={() => setExpandedToolsIdx(expandedToolsIdx === idx ? null : idx)}
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-muted-foreground hover:text-foreground"
                    >
                      <Wrench className="w-3 h-3" />
                      MCP Tools Used ({turn.toolsUsed.length})
                      {expandedToolsIdx === idx ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                    </button>
                    {expandedToolsIdx === idx && (
                      <div className="mt-1 space-y-1">
                        {turn.toolsUsed.map((t, i) => (
                          <div
                            key={i}
                            className="px-2 py-1 rounded border border-border bg-background text-[10px] font-mono text-muted-foreground"
                          >
                            <span className={t.isError ? 'text-rose-500 font-bold' : 'text-emerald-600 dark:text-emerald-400 font-bold'}>
                              {t.name}
                            </span>
                            : {t.summary}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
          {busy && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
              Querying read-only MCP tools…
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendPrompt(input);
          }}
          className="p-3 border-t border-border bg-card flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about sales, GST, parties, stock, E-Way Bills…"
            className="flex-1 h-9 px-3 rounded-lg border border-border bg-background text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
          {busy ? (
            <button
              type="button"
              onClick={handleStop}
              className="h-9 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1"
            >
              <Square className="w-3.5 h-3.5" /> Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="h-9 px-3 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold disabled:opacity-50 inline-flex items-center gap-1"
            >
              <Send className="w-3.5 h-3.5" /> Send
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
