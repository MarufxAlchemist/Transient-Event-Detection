import crypto from "crypto";

/**
 * One-time codes for "forgot password".
 *
 *   request(email) → 6-digit code, emailed by the caller
 *   verify(email, code) → single-use reset token
 *   consume(token) → the user whose password may now be changed
 *
 * Held in memory, not in Postgres: a code lives ten minutes, the api-server is
 * a single process, and the worst a restart can do is make someone request a
 * new code. Running several api-server replicas would need a shared store.
 *
 * Unknown addresses get a record too (userId null, never mailed), so cooldowns,
 * attempt limits and errors are identical for registered and unregistered
 * emails and the endpoints cannot be used to discover who has an account.
 */

export const CODE_TTL_MS = 10 * 60_000;
export const TOKEN_TTL_MS = 10 * 60_000;
export const RESEND_COOLDOWN_MS = 60_000;
export const MAX_ATTEMPTS = 5;
export const MAX_REQUESTS_PER_HOUR = 5;
const HOUR_MS = 60 * 60_000;
const MAX_RECORDS = 10_000;

interface CodeRecord {
  userId: string | null;
  /** null once used, or after too many wrong attempts. */
  codeHash: Buffer | null;
  expiresAt: number;
  attempts: number;
  /** Times of requests in the last hour, oldest first. */
  requests: number[];
}

export type RequestResult = { ok: true; code: string } | { ok: false; retryAfterSec: number };

export class PasswordResetStore {
  private readonly codes = new Map<string, CodeRecord>();
  private readonly tokens = new Map<string, { userId: string; expiresAt: number }>();
  private readonly key = crypto.randomBytes(32);

  constructor(private readonly now: () => number = Date.now) {}

  /** Seconds until this address may request another code; 0 if it may now. */
  retryAfter(email: string): number {
    const now = this.now();
    const recent = (this.codes.get(email)?.requests ?? []).filter(t => now - t < HOUR_MS);
    if (recent.length === 0) return 0;
    const cooldown = recent[recent.length - 1]! + RESEND_COOLDOWN_MS - now;
    const hourly = recent.length >= MAX_REQUESTS_PER_HOUR ? recent[0]! + HOUR_MS - now : 0;
    return Math.max(0, Math.ceil(Math.max(cooldown, hourly) / 1000));
  }

  /** Issue a code, replacing any earlier one for this address. */
  request(email: string, userId: string | null): RequestResult {
    const retryAfterSec = this.retryAfter(email);
    if (retryAfterSec > 0) return { ok: false, retryAfterSec };

    this.prune();
    const now = this.now();
    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
    const requests = (this.codes.get(email)?.requests ?? []).filter(t => now - t < HOUR_MS);
    this.codes.delete(email); // re-insert last, so eviction drops the stalest
    this.codes.set(email, {
      userId,
      codeHash: this.hash(email, code),
      expiresAt: now + CODE_TTL_MS,
      attempts: 0,
      requests: [...requests, now],
    });
    return { ok: true, code };
  }

  /** Exchange a correct code for a reset token. null = wrong, expired or used up. */
  verify(email: string, code: string): string | null {
    const rec = this.codes.get(email);
    if (!rec?.codeHash || this.now() >= rec.expiresAt) return null;

    const matches = crypto.timingSafeEqual(rec.codeHash, this.hash(email, code));
    if (!matches || !rec.userId) {
      if (++rec.attempts >= MAX_ATTEMPTS) rec.codeHash = null;
      return null;
    }

    rec.codeHash = null;
    const token = crypto.randomBytes(32).toString("hex");
    this.tokens.set(token, { userId: rec.userId, expiresAt: this.now() + TOKEN_TTL_MS });
    return token;
  }

  /** Spend a reset token. Returns the user id, or null if invalid or expired. */
  consume(token: string): string | null {
    const rec = this.tokens.get(token);
    if (!rec) return null;
    this.tokens.delete(token);
    if (this.now() >= rec.expiresAt) return null;
    // Any other token outstanding for this user dies with the reset.
    for (const [t, r] of this.tokens) if (r.userId === rec.userId) this.tokens.delete(t);
    return rec.userId;
  }

  private hash(email: string, code: string): Buffer {
    return crypto.createHmac("sha256", this.key).update(`${email}\n${code}`).digest();
  }

  private prune(): void {
    const now = this.now();
    for (const [email, r] of this.codes) {
      if (now >= r.expiresAt && now - r.requests[r.requests.length - 1]! >= HOUR_MS) this.codes.delete(email);
    }
    for (const [t, r] of this.tokens) if (now >= r.expiresAt) this.tokens.delete(t);
    while (this.codes.size >= MAX_RECORDS) this.codes.delete(this.codes.keys().next().value!);
  }
}

export const passwordResets = new PasswordResetStore();

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/** The code stays out of the subject: subjects are logged and shown on lock screens. */
export function passwordResetEmail(user: { name: string; email: string }, code: string) {
  const minutes = CODE_TTL_MS / 60_000;
  const name = escapeHtml(user.name);
  const email = escapeHtml(user.email);
  return {
    to: user.email,
    subject: "Transient Event Detection: your password reset code",
    text:
      `Hello ${user.name},\n\n` +
      `Your password reset code is: ${code}\n\n` +
      `Enter it on the sign-in page within ${minutes} minutes to choose a new password.\n` +
      `Your sign-in ID is this email address: ${user.email}\n\n` +
      `If you did not ask for this, ignore this email. Your password has not changed. ` +
      `Never share this code with anyone.\n`,
    html:
      `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;color:#1f2937">` +
      `<h2 style="margin:0 0 16px">Reset your password</h2>` +
      `<p>Hello ${name},</p>` +
      `<p>Enter this code on the sign-in page within ${minutes} minutes to choose a new password:</p>` +
      `<p style="font-size:32px;font-weight:bold;letter-spacing:8px;text-align:center;` +
      `background:#f1f5f9;border-radius:8px;padding:16px;margin:24px 0">${code}</p>` +
      `<p>Your sign-in ID is this email address: <strong>${email}</strong></p>` +
      `<p style="color:#6b7280;font-size:13px">If you did not ask for this, ignore this email. ` +
      `Your password has not changed. Never share this code with anyone.</p></div>`,
  };
}
