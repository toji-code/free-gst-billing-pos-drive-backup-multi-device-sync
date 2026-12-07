import crypto from 'crypto';
import QRCode from 'qrcode';
import { getDatabaseConnection } from '../db/connection';
import { SecureVaultService } from './secure-vault.service';
import { EmailDispatchService, resolveGmailSendEligibility } from './email-dispatch.service';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export type OtpPurpose = 'LOGIN_2FA' | 'PASSWORD_RESET' | 'VERIFY_EMAIL';

export interface EmailOtpRecord {
  hash: string;
  salt: string;
  expiresAt: number;
  createdAt?: number;
  attemptsLeft: number;
  previous?: Array<{
    hash: string;
    salt: string;
    expiresAt: number;
    createdAt: number;
    attemptsLeft: number;
  }>;
}

export function encodeBase32(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/=+$/g, '').replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/**
 * RFC 6238 HOTP/TOTP generator (HMAC-SHA1, 30s period, 6 digits).
 */
export function generateTotpCode(base32Secret: string, timestampMs = Date.now(), periodSec = 30, digits = 6): string {
  const key = decodeBase32(base32Secret);
  if (key.length === 0) {
    throw new Error('Invalid TOTP Base32 secret.');
  }
  const counter = Math.floor(timestampMs / 1000 / periodSec);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const mod = Math.pow(10, digits);
  return String(binary % mod).padStart(digits, '0');
}

export function generateTotpSecret(numBytes = 20): string {
  return encodeBase32(crypto.randomBytes(numBytes));
}

export function buildOtpAuthUri(accountLabel: string, base32Secret: string, issuer = 'BGS Billing'): string {
  const encodedIssuer = encodeURIComponent(issuer);
  const encodedLabel = encodeURIComponent(accountLabel);
  return `otpauth://totp/${encodedIssuer}:${encodedLabel}?secret=${base32Secret}&issuer=${encodedIssuer}&algorithm=SHA1&digits=6&period=30`;
}

/**
 * Verifies a 6-digit RFC 6238 TOTP code across +/- window steps (default +/-1 = 90s drift tolerance).
 */
export function verifyTotpCode(
  base32Secret: string,
  code: string,
  window = 2,
  timestampMs = Date.now(),
  periodSec = 30
): boolean {
  const cleanCode = code.trim().replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) return false;

  const candidateBuf = Buffer.from(cleanCode, 'utf-8');
  for (let step = -window; step <= window; step++) {
    const stepMs = timestampMs + step * periodSec * 1000;
    const expected = generateTotpCode(base32Secret, stepMs, periodSec, 6);
    const expectedBuf = Buffer.from(expected, 'utf-8');
    if (candidateBuf.length === expectedBuf.length && crypto.timingSafeEqual(candidateBuf, expectedBuf)) {
      return true;
    }
  }
  return false;
}

export class TwoFactorService {
  private static emailOtpStore: Map<string, EmailOtpRecord> = new Map();
  private static readonly OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
  private static readonly OTP_MAX_ATTEMPTS = 5;
  private static readonly PREVIOUS_OTP_GRACE_MS = 3 * 60 * 1000; // keep prior active code valid briefly across rapid double-clicks

  private static otpKey(purpose: OtpPurpose, email: string): string {
    return `${purpose}:${email.trim().toLowerCase()}`;
  }

  private static dbSettingKey(key: string): string {
    return `otp_vault_${crypto.createHash('sha256').update(key).digest('hex').slice(0, 24)}`;
  }

  private static readPersistedOtp(key: string): EmailOtpRecord | null {
    const inMem = this.emailOtpStore.get(key);
    if (inMem) return inMem;
    try {
      const conn = getDatabaseConnection();
      const row = conn
        .prepare('SELECT setting_value FROM kb_settings WHERE setting_key = ?')
        .get(this.dbSettingKey(key)) as { setting_value?: string } | undefined;
      if (row?.setting_value) {
        const parsed = JSON.parse(row.setting_value) as EmailOtpRecord;
        if (parsed && parsed.hash && parsed.salt) {
          this.emailOtpStore.set(key, parsed);
          return parsed;
        }
      }
    } catch {
      // Ignore if DB not initialized
    }
    return null;
  }

  private static writePersistedOtp(key: string, record: EmailOtpRecord | null): void {
    if (!record) {
      this.emailOtpStore.delete(key);
      try {
        getDatabaseConnection()
          .prepare('DELETE FROM kb_settings WHERE setting_key = ?')
          .run(this.dbSettingKey(key));
      } catch {
        // Ignore
      }
      return;
    }

    this.emailOtpStore.set(key, record);
    try {
      getDatabaseConnection()
        .prepare(
          `INSERT INTO kb_settings (setting_key, setting_value)
           VALUES (?, ?)
           ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
        )
        .run(this.dbSettingKey(key), JSON.stringify(record));
    } catch {
      // Ignore if DB not initialized
    }
  }

  public static async createTotpEnrollment(accountLabel: string): Promise<{
    secret: string;
    otpAuthUri: string;
    qrDataUrl: string;
  }> {
    const secret = generateTotpSecret(20);
    const otpAuthUri = buildOtpAuthUri(accountLabel, secret, 'BGS Billing');
    const qrDataUrl = await QRCode.toDataURL(otpAuthUri, { width: 220, margin: 1 });
    return { secret, otpAuthUri, qrDataUrl };
  }

  public static verifyTotp(base32Secret: string, code: string, timestampMs = Date.now()): boolean {
    return verifyTotpCode(base32Secret, code, 2, timestampMs);
  }

  /**
   * Generates a cryptographically secure 6-digit OTP and returns salted scrypt record + plaintext.
   */
  public static generateEmailOtpPayload(ttlMs = TwoFactorService.OTP_TTL_MS, nowMs = Date.now()): {
    code: string;
    record: EmailOtpRecord;
  } {
    const code = String(crypto.randomInt(100000, 1000000));
    const { hash, salt } = SecureVaultService.hashSecret(code);
    return {
      code,
      record: {
        hash,
        salt,
        createdAt: nowMs,
        expiresAt: nowMs + ttlMs,
        attemptsLeft: TwoFactorService.OTP_MAX_ATTEMPTS,
      },
    };
  }

  public static verifyEmailOtpRecord(record: EmailOtpRecord, code: string, nowMs = Date.now()): {
    valid: boolean;
    expired?: boolean;
    exhausted?: boolean;
  } {
    const cleanCode = String(code || '').replace(/[\s-]+/g, '').trim();
    if (!cleanCode) {
      return { valid: false };
    }

    if (nowMs > record.expiresAt) {
      return { valid: false, expired: true };
    }
    if (record.attemptsLeft <= 0) {
      return { valid: false, exhausted: true };
    }

    if (SecureVaultService.verifySecret(cleanCode, record.hash, record.salt)) {
      return { valid: true };
    }

    // Check previous rapid-resend OTP slot if still within expiration window
    if (Array.isArray(record.previous)) {
      for (const prev of record.previous) {
        if (nowMs <= prev.expiresAt && prev.attemptsLeft > 0) {
          if (SecureVaultService.verifySecret(cleanCode, prev.hash, prev.salt)) {
            return { valid: true };
          }
        }
      }
    }

    record.attemptsLeft -= 1;
    return { valid: false, exhausted: record.attemptsLeft <= 0 };
  }

  /**
   * Sends a real 6-digit OTP email through the unified EmailDispatchService
   * (auto-refreshing Gmail OAuth + Custom SMTP fallback).
   */
  public static async sendLiveEmailOtp(
    purpose: OtpPurpose,
    email: string,
    recipientName = 'User',
    options?: { allowGmailApi?: boolean }
  ): Promise<{ expiresAt: number; transport: 'GMAIL_API' | 'SMTP'; provider: 'gmail' | 'smtp'; messageId?: string }> {
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error('Please provide a valid email address.');
    }

    const { code, record } = this.generateEmailOtpPayload();
    const key = this.otpKey(purpose, cleanEmail);

    const purposeLabel =
      purpose === 'LOGIN_2FA'
        ? 'Two-Factor Login Verification'
        : purpose === 'PASSWORD_RESET'
        ? 'Password / PIN Reset Verification'
        : 'Email Channel Verification';

    const subject = `[BGS Billing] ${purposeLabel} Code: ${code}`;
    const textBody =
      `Hello ${recipientName},\n\n` +
      `Your 6-digit ${purposeLabel} code is: ${code}\n\n` +
      `This code expires in 10 minutes and allows up to ${TwoFactorService.OTP_MAX_ATTEMPTS} attempts.\n` +
      `If you did not request this code, please secure your BGS Billing account immediately.\n`;

    const htmlBody = `
      <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px; color: #0f172a;">
        <h2 style="margin: 0 0 8px; font-size: 18px; color: #1e293b;">BGS Billing Security Verification</h2>
        <p style="margin: 0 0 16px; font-size: 13px; color: #475569;">Hello ${recipientName}, use this verification code to complete <strong>${purposeLabel}</strong>:</p>
        <div style="background: #f1f5f9; border-radius: 10px; padding: 16px; text-align: center; font-family: monospace; font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #0f172a; margin-bottom: 16px;">
          ${code}
        </div>
        <p style="margin: 0; font-size: 12px; color: #64748b;">This code expires in <strong>10 minutes</strong> and allows a maximum of ${TwoFactorService.OTP_MAX_ATTEMPTS} verification attempts.</p>
      </div>
    `;

    const eligibility = resolveGmailSendEligibility();
    const allowGmail =
      options?.allowGmailApi !== undefined
        ? options.allowGmailApi
        : eligibility.otpEnabledSetting || eligibility.gmailEnabledSetting || !eligibility.smtpConfigured;

    const sendRes = await EmailDispatchService.sendEmail({
      to: cleanEmail,
      subject,
      text: textBody,
      html: htmlBody,
      fromName: 'BGS Billing Security',
      allowGmailApi: allowGmail,
    });

    if (!sendRes.success || !sendRes.provider) {
      throw new Error(
        sendRes.error ||
          'No live email transport is configured. Connect your Google Account (with Gmail Send permission) or configure Custom SMTP in Security Setup.'
      );
    }

    // Preserve previous unexpired recent code briefly so rapid double-clicks don't invalidate first arriving OTP
    const existing = this.readPersistedOtp(key);
    const now = Date.now();
    if (
      existing &&
      existing.expiresAt > now &&
      existing.attemptsLeft > 0 &&
      now - (existing.createdAt || 0) <= TwoFactorService.PREVIOUS_OTP_GRACE_MS
    ) {
      record.previous = [
        {
          hash: existing.hash,
          salt: existing.salt,
          expiresAt: existing.expiresAt,
          createdAt: existing.createdAt || now,
          attemptsLeft: existing.attemptsLeft,
        },
      ];
    }

    this.writePersistedOtp(key, record);

    const transport: 'GMAIL_API' | 'SMTP' = sendRes.provider === 'gmail' ? 'GMAIL_API' : 'SMTP';
    return {
      expiresAt: record.expiresAt,
      transport,
      provider: sendRes.provider,
      messageId: sendRes.messageId,
    };
  }

  public static verifyLiveEmailOtp(
    purpose: OtpPurpose,
    email: string,
    code: string
  ): { valid: boolean; error?: string } {
    const key = this.otpKey(purpose, email);
    const record = this.readPersistedOtp(key);
    if (!record) {
      return { valid: false, error: 'No active OTP request found. Please request a new 6-digit code.' };
    }

    const res = this.verifyEmailOtpRecord(record, code);
    if (res.valid) {
      this.writePersistedOtp(key, null);
      return { valid: true };
    }
    if (res.expired) {
      this.writePersistedOtp(key, null);
      return { valid: false, error: 'OTP expired (10-minute limit). Please request a new code.' };
    }
    if (res.exhausted) {
      this.writePersistedOtp(key, null);
      return { valid: false, error: 'Maximum OTP attempts exceeded. Please request a new code.' };
    }
    this.writePersistedOtp(key, record);
    return {
      valid: false,
      error: `Incorrect OTP code (${record.attemptsLeft} attempt${record.attemptsLeft === 1 ? '' : 's'} remaining).`,
    };
  }
}
