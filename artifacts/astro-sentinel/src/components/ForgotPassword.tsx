import { useEffect, useState } from "react";
import { AlertCircle, ArrowLeft, Lock, Mail } from "lucide-react";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";

type Step = "email" | "code" | "password";

interface Props {
  initialEmail: string;
  inputClass: string;
  onBack: () => void;
  /** Called once the password has been changed. */
  onDone: (email: string) => void;
}

const TITLES: Record<Step, string> = {
  email: "Forgot your password?",
  code: "Enter the code",
  password: "Choose a new password",
};

async function post(path: string, body: unknown) {
  const res = await fetch(`/api/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as { error?: string; retryAfterSec?: number; resetToken?: string };
  return { ok: res.ok, status: res.status, data };
}

/** Password recovery inside the sign-in card: email → 6-digit code → new password. */
export function ForgotPassword({ initialEmail, inputClass, onBack, onDone }: Props) {
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn(s => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  async function run(action: () => Promise<void>) {
    if (loading) return;
    setError("");
    setLoading(true);
    try {
      await action();
    } catch {
      setError("Network error — check your connection");
    } finally {
      setLoading(false);
    }
  }

  const sendCode = () => run(async () => {
    const { ok, status, data } = await post("forgot-password", { email });
    if (status === 429) {
      // A code was requested moments ago and may still be valid, so let it be used.
      setResendIn(data.retryAfterSec ?? 60);
      setError("A code was requested recently. Use that one, or wait to request another.");
      setStep("code");
      return;
    }
    if (!ok) { setError(data.error ?? "Could not send the code"); return; }
    setCode("");
    setResendIn(60);
    setStep("code");
  });

  const checkCode = (value: string) => run(async () => {
    const { ok, data } = await post("verify-reset-code", { email, code: value });
    if (!ok || !data.resetToken) {
      setCode("");
      setError(data.error ?? "That code is incorrect or has expired");
      return;
    }
    setResetToken(data.resetToken);
    setStep("password");
  });

  const savePassword = () => run(async () => {
    if (password !== confirm) { setError("The passwords do not match"); return; }
    const { ok, data } = await post("reset-password", { resetToken, password });
    if (!ok) { setError(data.error ?? "Could not reset the password"); return; }
    onDone(email.trim());
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (step === "email") void sendCode();
    else if (step === "code") void checkCode(code);
    else void savePassword();
  }

  const minutes = Math.ceil(resendIn / 60);

  return (
    <div>
      <h2 className="text-sm font-semibold text-foreground">{TITLES[step]}</h2>
      <p className="mt-1 mb-4 text-xs text-muted-foreground leading-relaxed">
        {step === "email" && "Enter your sign-in email, the address your team invitation was sent to. We'll email you a 6-digit code."}
        {step === "code" && <>If <span className="text-foreground break-all">{email}</span> has an account, a code is on its way. It expires in 10 minutes. Check your spam folder too.</>}
        {step === "password" && "Code accepted. Your new password needs at least 8 characters."}
      </p>

      <form onSubmit={handleSubmit} className="space-y-3">
        {step === "email" && (
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <input
              type="email" required autoFocus autoComplete="email"
              aria-label="Sign-in email" placeholder="Institutional email"
              value={email} onChange={e => setEmail(e.target.value)}
              className={inputClass}
            />
          </div>
        )}

        {step === "code" && (
          <InputOTP
            maxLength={6} autoFocus autoComplete="one-time-code" inputMode="numeric" pattern="^[0-9]*$"
            aria-label="6-digit code"
            value={code} onChange={setCode}
            onComplete={(value: string) => void checkCode(value)}
            containerClassName="justify-center py-1"
          >
            <InputOTPGroup>
              {[0, 1, 2, 3, 4, 5].map(i => (
                <InputOTPSlot
                  key={i} index={i}
                  className="h-11 w-11 text-lg font-mono text-foreground border-black/15 dark:border-white/15 bg-white/40 dark:bg-black/25"
                />
              ))}
            </InputOTPGroup>
          </InputOTP>
        )}

        {step === "password" && [
          { label: "New password", value: password, set: setPassword },
          { label: "Confirm new password", value: confirm, set: setConfirm },
        ].map((f, i) => (
          <div key={f.label} className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <input
              type="password" required minLength={8} autoFocus={i === 0} autoComplete="new-password"
              aria-label={f.label} placeholder={f.label}
              value={f.value} onChange={e => f.set(e.target.value)}
              className={inputClass}
            />
          </div>
        ))}

        {error && (
          <div role="alert" className="flex items-center gap-2 px-3 py-2 rounded-md border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 text-[11px]">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={loading || (step === "code" && code.length < 6)}
          className="w-full h-10 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 shadow-[0_6px_24px_-8px_hsl(var(--primary)/0.7)] disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
        >
          {loading ? "Processing…" : step === "email" ? "Send code" : step === "code" ? "Verify code" : "Reset password"}
        </button>
      </form>

      <div className="mt-4 flex items-center justify-between text-xs">
        <button type="button" onClick={onBack} className="flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft className="w-3 h-3" /> Back to sign in
        </button>
        {step === "code" && (
          <button
            type="button"
            onClick={() => void sendCode()}
            disabled={loading || resendIn > 0}
            className="text-primary hover:underline disabled:text-muted-foreground disabled:no-underline disabled:cursor-not-allowed"
          >
            {resendIn > 60 ? `New code in ${minutes} min` : resendIn > 0 ? `New code in ${resendIn}s` : "Send a new code"}
          </button>
        )}
      </div>
    </div>
  );
}
