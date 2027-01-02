import http from 'http';
import crypto from 'crypto';
import { AddressInfo } from 'net';
import { URL } from 'url';
import {
  DEFAULT_GOOGLE_DESKTOP_CLIENT_ID,
  GoogleOAuthClientConfig,
  SecureVaultService,
  GoogleTokenBundle,
} from './secure-vault.service';

export { DEFAULT_GOOGLE_DESKTOP_CLIENT_ID };
export const DEFAULT_GOOGLE_OAUTH_RELAY_BASE = 'https://bgs-order-relay.mrxunknowngaming.workers.dev';

let electronShell: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  electronShell = require('electron')?.shell || null;
} catch {
  electronShell = null;
}

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
  state: string;
}

export const GOOGLE_OAUTH_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/gmail.send',
];

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function generatePkcePair(): PkcePair {
  const codeVerifier = toBase64Url(crypto.randomBytes(32));
  const codeChallenge = toBase64Url(crypto.createHash('sha256').update(codeVerifier).digest());
  const state = crypto.randomBytes(16).toString('hex');
  return { codeVerifier, codeChallenge, state };
}

function escapeHtmlText(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderCallbackHtml(success: boolean, message: string, email?: string): string {
  const title = success ? 'Google Account Connected' : 'Google Sign-In Failed';
  const safeMsg = escapeHtmlText(message);
  const safeEmail = email ? escapeHtmlText(email) : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title} — BGS Billing &amp; GST Software</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background-color: #FAFAFC;
      background-image:
        radial-gradient(circle at 85% 12%, rgba(220, 38, 38, 0.08), transparent 42%),
        radial-gradient(circle at 12% 88%, rgba(225, 29, 72, 0.06), transparent 44%),
        linear-gradient(to right, rgba(226, 232, 240, 0.45) 1px, transparent 1px),
        linear-gradient(to bottom, rgba(226, 232, 240, 0.45) 1px, transparent 1px);
      background-size: 100% 100%, 100% 100%, 28px 28px, 28px 28px;
      color: #0F172A;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      margin: 0;
      padding: 24px;
      -webkit-font-smoothing: antialiased;
    }
    .card {
      width: 100%;
      max-width: 440px;
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-radius: 24px;
      overflow: hidden;
      box-shadow: 0 24px 64px -16px rgba(220, 38, 38, 0.16), 0 6px 20px -4px rgba(15, 23, 42, 0.06);
      text-align: center;
    }
    .header {
      background: linear-gradient(135deg, #DC2626 0%, #E11D48 55%, #B91C1C 100%);
      color: #FFFFFF;
      padding: 18px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .brand-left {
      display: flex;
      align-items: center;
      gap: 10px;
      text-align: left;
    }
    .brand-emblem {
      width: 34px;
      height: 34px;
      border-radius: 10px;
      background: rgba(255, 255, 255, 0.18);
      border: 1px solid rgba(255, 255, 255, 0.28);
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 800;
      font-size: 13px;
      letter-spacing: -0.02em;
      color: #FFFFFF;
      flex-shrink: 0;
    }
    .eyebrow {
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: rgba(255, 255, 255, 0.92);
    }
    .header-sub {
      font-size: 11px;
      font-weight: 600;
      color: rgba(255, 228, 230, 0.95);
      margin-top: 1px;
    }
    .header-pill {
      display: inline-flex;
      align-items: center;
      padding: 4px 11px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.18);
      border: 1px solid rgba(255, 255, 255, 0.32);
      font-size: 11px;
      font-weight: 700;
      color: #FFFFFF;
      white-space: nowrap;
    }
    .body {
      padding: 32px 28px 28px;
    }
    .icon-ring {
      width: 68px;
      height: 68px;
      margin: 0 auto 18px;
      border-radius: 999px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: ${success ? '#ECFDF5' : '#FEF2F2'};
      border: 2px solid ${success ? '#10B981' : '#DC2626'};
      animation: popIn 0.35s cubic-bezier(0.2, 0.9, 0.3, 1.15);
    }
    @keyframes popIn {
      0% { transform: scale(0.65); opacity: 0; }
      100% { transform: scale(1); opacity: 1; }
    }
    .check-path {
      stroke-dasharray: 40;
      stroke-dashoffset: 40;
      animation: drawCheck 0.45s 0.12s ease-out forwards;
    }
    @keyframes drawCheck {
      to { stroke-dashoffset: 0; }
    }
    h1 {
      font-family: 'Plus Jakarta Sans', 'Inter', sans-serif;
      font-size: 22px;
      font-weight: 800;
      margin: 0 0 8px;
      color: #0F172A;
      letter-spacing: -0.025em;
    }
    .email-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 14px;
      margin: 6px 0 14px;
      border-radius: 999px;
      background: #FEF2F2;
      border: 1px solid #FECACA;
      color: #B91C1C;
      font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif;
      font-size: 13px;
      font-weight: 600;
      letter-spacing: -0.01em;
    }
    p {
      font-size: 13.5px;
      font-weight: 500;
      color: #475569;
      line-height: 1.55;
      margin: 0 auto 18px;
      max-width: 360px;
    }
    .footer-note {
      padding: 12px 16px;
      border-radius: 14px;
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      font-size: 12px;
      color: #475569;
      font-weight: 600;
      line-height: 1.45;
    }
    .countdown-num {
      color: #DC2626;
      font-weight: 800;
    }
  </style>
</head>
<body>
  <main class="card">
    <div class="header">
      <div class="brand-left">
        <div class="brand-emblem">BGS</div>
        <div>
          <div class="eyebrow">BGS BILLING</div>
          <div class="header-sub">Cloud Vault &amp; Sync Identity</div>
        </div>
      </div>
      <span class="header-pill">${success ? '✓ Verified' : 'Action Required'}</span>
    </div>
    <div class="body">
      <div class="icon-ring" aria-hidden="true">
        ${
          success
            ? `<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#059669" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><polyline class="check-path" points="20 6 9 17 4 12"></polyline></svg>`
            : `<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#DC2626" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`
        }
      </div>
      <h1>${title}</h1>
      ${safeEmail ? `<div class="email-chip">${safeEmail}</div>` : ''}
      <p>${safeMsg}</p>
      <div class="footer-note" id="closeStatus">
        ${
          success
            ? 'You can return to BGS Billing &amp; GST Software — this tab will close automatically in <span class="countdown-num" id="sec">3</span>s.'
            : 'Close this tab and retry signing in from BGS Billing &amp; GST Software.'
        }
      </div>
    </div>
  </main>
  ${
    success
      ? `<script>
    (function () {
      var secs = 3;
      var el = document.getElementById('sec');
      var timer = setInterval(function () {
        secs -= 1;
        if (el) el.textContent = String(Math.max(0, secs));
        if (secs <= 0) {
          clearInterval(timer);
          try { window.open('', '_self'); window.close(); } catch (e) {}
          var box = document.getElementById('closeStatus');
          if (box) box.textContent = 'Connected! You may safely close this browser tab and return to BGS Billing.';
        }
      }, 1000);
    })();
  </script>`
      : ''
  }
</body>
</html>`;
}

export interface GmailAttachment {
  filename: string;
  content: Buffer;
  contentType?: string;
}

function encodeRfc2047Header(value: string): string {
  // Always encode non-ASCII headers cleanly as RFC 2047 UTF-8 Base64 so currency symbols (₹) never corrupt
  if (/^[\x20-\x7E]*$/.test(value)) {
    return value;
  }
  return `=?UTF-8?B?${Buffer.from(value, 'utf-8').toString('base64')}?=`;
}

function wrapBase64(b64: string, lineLength = 76): string {
  const chunks: string[] = [];
  for (let i = 0; i < b64.length; i += lineLength) {
    chunks.push(b64.slice(i, i + lineLength));
  }
  return chunks.join('\r\n');
}

export function buildRfc2822MimeMessage(input: {
  from?: string;
  to: string;
  subject: string;
  textBody: string;
  htmlBody?: string;
  attachments?: GmailAttachment[];
}): string {
  const mixedBoundary = `bgs_mix_${crypto.randomBytes(12).toString('hex')}`;
  const altBoundary = `bgs_alt_${crypto.randomBytes(12).toString('hex')}`;
  const cleanAttachments = (input.attachments || []).filter(
    (att) => att && att.filename && att.content && att.content.length > 0
  );

  const headers: string[] = [];
  if (input.from) headers.push(`From: ${input.from}`);
  headers.push(`To: ${input.to}`);
  headers.push(`Subject: ${encodeRfc2047Header(input.subject)}`);
  headers.push('MIME-Version: 1.0');

  const buildBodyPart = (): string[] => {
    if (input.htmlBody) {
      return [
        `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
        '',
        `--${altBoundary}`,
        'Content-Type: text/plain; charset="UTF-8"',
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64(Buffer.from(input.textBody || '', 'utf-8').toString('base64')),
        '',
        `--${altBoundary}`,
        'Content-Type: text/html; charset="UTF-8"',
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64(Buffer.from(input.htmlBody, 'utf-8').toString('base64')),
        '',
        `--${altBoundary}--`,
      ];
    }
    return [
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      wrapBase64(Buffer.from(input.textBody || '', 'utf-8').toString('base64')),
    ];
  };

  if (cleanAttachments.length === 0) {
    return [...headers, ...buildBodyPart()].join('\r\n');
  }

  const lines: string[] = [
    ...headers,
    `Content-Type: multipart/mixed; boundary="${mixedBoundary}"`,
    '',
    `--${mixedBoundary}`,
    ...buildBodyPart(),
  ];

  for (const att of cleanAttachments) {
    const safeName = att.filename.replace(/["\r\n\\]/g, '_');
    const cType = att.contentType || 'application/octet-stream';
    lines.push(
      '',
      `--${mixedBoundary}`,
      `Content-Type: ${cType}; name="${safeName}"`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${safeName}"`,
      '',
      wrapBase64(att.content.toString('base64'))
    );
  }

  lines.push('', `--${mixedBoundary}--`);
  return lines.join('\r\n');
}

export class GoogleOAuthService {
  private static getOAuthRelayBase(): string {
    return (
      SecureVaultService.getEnvVarValue?.('GOOGLE_OAUTH_BROKER_URL') ||
      DEFAULT_GOOGLE_OAUTH_RELAY_BASE
    )
      .trim()
      .replace(/\/+$/, '');
  }

  private static async postTokenToRelay(payload: Record<string, string>): Promise<{
    res: Response;
    json: any;
  }> {
    const relayBase = this.getOAuthRelayBase();
    const res = await fetch(`${relayBase}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const ct = res.headers.get('content-type') || '';
    const json = ct.includes('application/json') ? await res.json().catch(() => ({})) : {};
    return { res, json };
  }

  private static async performTokenRequest(
    client: GoogleOAuthClientConfig,
    baseFields: Record<string, string>,
    isRefresh = false
  ): Promise<any> {
    const hasCustomSecret = Boolean(client.clientSecret?.trim());
    const usingBuiltInNoSecret =
      !hasCustomSecret &&
      (SecureVaultService.isUsingBuiltInGoogleOAuthClient() ||
        client.clientId === DEFAULT_GOOGLE_DESKTOP_CLIENT_ID);

    const buildError = (res: Response, json: any): Error => {
      const errCode = String(json?.error || '').toLowerCase();
      if (isRefresh && errCode === 'invalid_grant') {
        return new Error(
          'Google OAuth session expired or was revoked (invalid_grant). Please reconnect your Google Account in Sync & Accounts.'
        );
      }
      const msg =
        json?.error_description ||
        json?.error ||
        `Google OAuth token request failed (HTTP ${res.status}).`;
      return new Error(msg);
    };

    if (usingBuiltInNoSecret) {
      const { res, json } = await this.postTokenToRelay(baseFields);
      if (!res.ok || !json?.access_token) {
        throw buildError(res, json);
      }
      return json;
    }

    const tokenParams = new URLSearchParams(baseFields);
    if (hasCustomSecret) {
      tokenParams.set('client_secret', client.clientSecret!.trim());
    }

    let tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenParams.toString(),
    });
    let tokenJson = (await tokenRes.json().catch(() => ({}))) as any;

    if (
      (!tokenRes.ok || !tokenJson?.access_token) &&
      hasCustomSecret &&
      String(tokenJson?.error || '').toLowerCase() === 'invalid_client'
    ) {
      const pkceOnlyParams = new URLSearchParams(baseFields);
      const retryRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: pkceOnlyParams.toString(),
      });
      const retryJson = (await retryRes.json().catch(() => ({}))) as any;
      if (retryRes.ok && retryJson?.access_token) {
        tokenRes = retryRes;
        tokenJson = retryJson;
        SecureVaultService.setGoogleOAuthClient({ clientId: client.clientId });
      }
    }

    if (
      (!tokenRes.ok || !tokenJson?.access_token) &&
      /client_secret is missing/i.test(String(tokenJson?.error_description || ''))
    ) {
      const broker = await this.postTokenToRelay(baseFields);
      if (broker.json?.access_token || broker.json?.error) {
        tokenRes = broker.res;
        tokenJson = broker.json;
      }
    }

    if (!tokenRes.ok || !tokenJson?.access_token) {
      throw buildError(tokenRes, tokenJson);
    }
    return tokenJson;
  }

  /**
   * Exchanges an authorization code + PKCE verifier for live Google OAuth tokens.
   * Uses `${relayBase}/oauth/token` seamlessly whenever the built-in Desktop Client ID
   * is active with no custom `clientSecret`.
   */
  public static async exchangeCodeForTokens(input: {
    client: GoogleOAuthClientConfig;
    code: string;
    codeVerifier: string;
    redirectUri: string;
  }): Promise<any> {
    return this.performTokenRequest(
      input.client,
      {
        grant_type: 'authorization_code',
        client_id: input.client.clientId,
        code: input.code,
        code_verifier: input.codeVerifier,
        redirect_uri: input.redirectUri,
      },
      false
    );
  }

  /**
   * Refreshes an expired Google OAuth access_token seamlessly via `${relayBase}/oauth/token`
   * when using the built-in Desktop Client ID with no custom `clientSecret`.
   */
  public static async refreshAccessToken(input: {
    client: GoogleOAuthClientConfig;
    refreshToken: string;
  }): Promise<any> {
    return this.performTokenRequest(
      input.client,
      {
        grant_type: 'refresh_token',
        client_id: input.client.clientId,
        refresh_token: input.refreshToken,
      },
      true
    );
  }

  /**
   * Executes live Google OAuth 2.0 Authorization Code + PKCE flow via ephemeral localhost callback.
   * When `skipPrimarySave` is true (used by Collective Storage Hive), returns the verified token bundle
   * including `googleSub` without overwriting the primary company Google identity.
   */
  public static async startGoogleOAuthFlow(options?: {
    skipPrimarySave?: boolean;
  }): Promise<GoogleTokenBundle> {
    const client = SecureVaultService.getGoogleOAuthClient();
    if (!client?.clientId) {
      throw new Error(
        'Google OAuth Client ID is not configured. Click "Configure Google OAuth Credentials" to add your Google Cloud Desktop App Client ID.'
      );
    }

    const { openSafeExternalUrl } = await import('../utils/safe-url');
    if (!electronShell) {
      throw new Error('Electron shell is unavailable to open the system browser.');
    }

    const { codeVerifier, codeChallenge, state } = generatePkcePair();

    return await new Promise<GoogleTokenBundle>((resolve, reject) => {
      let settled = false;
      let localRedirectUri = '';
      const server = http.createServer(async (req, res) => {
        try {
          const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
          if (reqUrl.pathname !== '/oauth2callback') {
            res.writeHead(404);
            res.end('Not Found');
            return;
          }

          const returnedState = reqUrl.searchParams.get('state') || '';
          const errorParam = reqUrl.searchParams.get('error');
          const authCode = reqUrl.searchParams.get('code');

          if (errorParam) {
            res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(
              renderCallbackHtml(
                false,
                `Google returned "${errorParam}". Please return to BGS Billing and try again.`
              )
            );
            cleanup();
            if (!settled) {
              settled = true;
              reject(new Error(`Google OAuth denied: ${errorParam}`));
            }
            return;
          }

          const stateValid =
            returnedState.length === state.length &&
            crypto.timingSafeEqual(Buffer.from(returnedState), Buffer.from(state));

          if (!stateValid || !authCode) {
            res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(renderCallbackHtml(false, 'Invalid security state or missing authorization code.'));
            cleanup();
            if (!settled) {
              settled = true;
              reject(new Error('OAuth state verification failed or missing authorization code.'));
            }
            return;
          }

          const tokenJson = await this.exchangeCodeForTokens({
            client,
            code: authCode,
            codeVerifier,
            redirectUri: localRedirectUri,
          });

          const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
            headers: { Authorization: `Bearer ${tokenJson.access_token}` },
          });
          const profileJson = (await profileRes.json()) as any;
          if (!profileRes.ok || !profileJson.email) {
            throw new Error('Failed to fetch verified Google user profile.');
          }

          const existingPrimary = !options?.skipPrimarySave ? SecureVaultService.getGoogleTokens() : null;
          const bundle: GoogleTokenBundle = {
            googleSub: profileJson.sub ? String(profileJson.sub) : undefined,
            access_token: tokenJson.access_token,
            refresh_token: tokenJson.refresh_token || existingPrimary?.refresh_token,
            expiry_date: Date.now() + Number(tokenJson.expires_in || 3600) * 1000,
            scope: tokenJson.scope || GOOGLE_OAUTH_SCOPES.join(' '),
            token_type: tokenJson.token_type || 'Bearer',
            email: String(profileJson.email).toLowerCase(),
            name: String(profileJson.name || profileJson.email.split('@')[0]),
            picture: profileJson.picture,
            connectedAt: new Date().toISOString(),
          };
          if (!options?.skipPrimarySave) {
            SecureVaultService.setGoogleTokens(bundle);
          }

          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            renderCallbackHtml(
              true,
              'Your Google Drive & Gmail permissions are linked securely to your desktop vault.',
              bundle.email
            )
          );
          cleanup();
          if (!settled) {
            settled = true;
            resolve(bundle);
          }
        } catch (err: any) {
          const msg = err?.message || 'Could not complete Google Sign-In.';
          res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(renderCallbackHtml(false, msg));
          cleanup();
          if (!settled) {
            settled = true;
            reject(err);
          }
        }
      });

      const timeout = setTimeout(() => {
        cleanup();
        if (!settled) {
          settled = true;
          reject(new Error('Google sign-in timed out after 120 seconds. Please try again.'));
        }
      }, 120_000);

      const cleanup = () => {
        clearTimeout(timeout);
        try {
          server.close();
        } catch {
          // ignore
        }
      };

      server.on('error', (err) => {
        cleanup();
        if (!settled) {
          settled = true;
          reject(err);
        }
      });

      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        localRedirectUri = `http://127.0.0.1:${addr.port}/oauth2callback`;

        const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        authUrl.searchParams.set('client_id', client.clientId);
        authUrl.searchParams.set('redirect_uri', localRedirectUri);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', GOOGLE_OAUTH_SCOPES.join(' '));
        authUrl.searchParams.set('code_challenge', codeChallenge);
        authUrl.searchParams.set('code_challenge_method', 'S256');
        authUrl.searchParams.set('state', state);
        authUrl.searchParams.set('access_type', 'offline');
        authUrl.searchParams.set('prompt', 'consent');

        openSafeExternalUrl(authUrl.toString()).catch((err: any) => {
          cleanup();
          if (!settled) {
            settled = true;
            reject(err);
          }
        });
      });
    });
  }

  /**
   * Sends a real email via Gmail API v1 using authenticated user's OAuth token,
   * supporting RFC-2822 multipart attachments and automatic 401 token refresh retry.
   */
  public static async sendGmailMessage(
    toEmail: string,
    subject: string,
    textBody: string,
    htmlBody?: string,
    attachments?: GmailAttachment[]
  ): Promise<{ messageId: string }> {
    const tokens = SecureVaultService.getGoogleTokens();
    const fromHeader = tokens?.email
      ? `${encodeRfc2047Header(tokens.name || 'BGS Billing')} <${tokens.email}>`
      : undefined;

    const rawMime = buildRfc2822MimeMessage({
      from: fromHeader,
      to: toEmail,
      subject,
      textBody,
      htmlBody,
      attachments,
    });
    const rawEncoded = toBase64Url(Buffer.from(rawMime, 'utf-8'));

    const postSend = async (accessToken: string) =>
      fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ raw: rawEncoded }),
      });

    let accessToken = await SecureVaultService.getValidGoogleAccessToken(false);
    let res = await postSend(accessToken);

    if (res.status === 401 && tokens?.refresh_token) {
      accessToken = await SecureVaultService.getValidGoogleAccessToken(true);
      res = await postSend(accessToken);
    }

    const json = (await res.json()) as any;
    if (!res.ok) {
      throw new Error(json?.error?.message || `Gmail send failed (HTTP ${res.status})`);
    }
    return { messageId: json.id };
  }

  public static logoutGoogle(): void {
    SecureVaultService.setGoogleTokens(null);
    SecureVaultService.updateDriveBackupSettings({ driveFolderId: undefined });
  }
}
