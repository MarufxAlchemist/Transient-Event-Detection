import { beforeEach, describe, expect, it } from "vitest";
import {
  CODE_TTL_MS, MAX_ATTEMPTS, MAX_REQUESTS_PER_HOUR, PasswordResetStore,
  RESEND_COOLDOWN_MS, TOKEN_TTL_MS, passwordResetEmail,
} from "./passwordReset.js";

const EMAIL = "a@lab.org";
let now: number;
let store: PasswordResetStore;

function issue(email = EMAIL, userId: string | null = "u1"): string {
  const r = store.request(email, userId);
  if (!r.ok) throw new Error("expected a code");
  return r.code;
}
const wrong = (code: string) => (code === "000000" ? "000001" : "000000");

beforeEach(() => {
  now = 1_000_000;
  store = new PasswordResetStore(() => now);
});

describe("PasswordResetStore", () => {
  it("turns a correct code into a token that works once", () => {
    const code = issue();
    expect(code).toMatch(/^\d{6}$/);
    const token = store.verify(EMAIL, code)!;
    expect(store.verify(EMAIL, code)).toBeNull();
    expect(store.consume(token)).toBe("u1");
    expect(store.consume(token)).toBeNull();
  });

  it("rejects an expired code and an expired token", () => {
    const code = issue();
    now += CODE_TTL_MS;
    expect(store.verify(EMAIL, code)).toBeNull();
    const token = store.verify(EMAIL, issue())!;
    now += TOKEN_TTL_MS;
    expect(store.consume(token)).toBeNull();
  });

  it("burns the code after too many wrong attempts", () => {
    const code = issue();
    for (let i = 0; i < MAX_ATTEMPTS; i++) expect(store.verify(EMAIL, wrong(code))).toBeNull();
    expect(store.verify(EMAIL, code)).toBeNull();
  });

  it("enforces the cooldown and the hourly limit", () => {
    issue();
    expect(store.request(EMAIL, "u1")).toEqual({ ok: false, retryAfterSec: 60 });
    for (let i = 1; i < MAX_REQUESTS_PER_HOUR; i++) { now += RESEND_COOLDOWN_MS; issue(); }
    now += RESEND_COOLDOWN_MS;
    expect(store.request(EMAIL, "u1").ok).toBe(false);
    now += 60 * 60_000;
    expect(store.request(EMAIL, "u1").ok).toBe(true);
  });

  it("never yields a token for an unregistered address, but throttles it the same", () => {
    const code = issue("nobody@lab.org", null);
    expect(store.verify("nobody@lab.org", code)).toBeNull();
    expect(store.request("nobody@lab.org", null)).toEqual({ ok: false, retryAfterSec: 60 });
  });

  it("does not accept one address's code for another", () => {
    const code = issue();
    issue("b@lab.org", "u2");
    now += 1;
    const other = store.verify("c@lab.org", code);
    expect(other).toBeNull();
  });
});

describe("passwordResetEmail", () => {
  it("keeps the code out of the subject and escapes the name", () => {
    const m = passwordResetEmail({ name: "<b>x</b>", email: EMAIL }, "123456");
    expect(m.subject).not.toContain("123456");
    expect(m.text).toContain("123456");
    expect(m.html).not.toContain("<b>x</b>");
  });
});
