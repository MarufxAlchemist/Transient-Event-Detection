import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { Telescope, Lock, Mail, User, AlertCircle } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { GoogleLogin } from "@react-oauth/google";
import { useTheme } from "@/lib/ThemeContext";
import { GrbSkyCanvas } from "@/components/GrbSkyCanvas";

type Mode = "login" | "register";

/** Google renders its button in an iframe at a fixed pixel width (max 400);
 *  match the card's inner width, shrinking on narrow phones. */
const GOOGLE_BUTTON_WIDTH =
  typeof window === "undefined" ? 330 : Math.max(200, Math.min(330, window.innerWidth - 90));

interface ApiAuthResponse {
  token: string;
  user: { id: string; email: string; name: string; role: string };
  error?: string;
}

/**
 * An invitation link lands here as /login?register=1&email=<invited address>.
 *
 * Both parts matter. Registration matches an invitation BY EMAIL, so an
 * invitee who retypes a different address gets "Registration requires an
 * invitation" with no hint that the address is the problem — prefilling it
 * removes the whole failure mode. Read once at mount rather than held in
 * state, so a later edit by the user is never overwritten.
 */
function inviteFromUrl(): { register: boolean; email: string } {
  if (typeof window === "undefined") return { register: false, email: "" };
  const q = new URLSearchParams(window.location.search);
  return { register: q.get("register") === "1", email: q.get("email") ?? "" };
}

export default function LoginPage() {
  const invite = inviteFromUrl();
  const [mode, setMode] = useState<Mode>(invite.register ? "register" : "login");
  const [email, setEmail] = useState(invite.email);
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const [, navigate] = useLocation();
  const { isDark } = useTheme();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    if (code) {
      // Clear the code from URL to prevent replay on refresh
      window.history.replaceState({}, document.title, window.location.pathname);
      
      setLoading(true);
      setError("");
      const redirectUri = window.location.origin + "/login";
      
      fetch("/api/auth/orcid", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, redirectUri }),
      })
      .then(res => res.json().then(data => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (!ok) {
          setError(data.error ?? "ORCID authentication failed");
          setLoading(false);
          return;
        }
        login(data.token, { userId: data.user.id, email: data.user.email, name: data.user.name, role: data.user.role });
        navigate("/");
      })
      .catch(() => {
        setError("Network error during ORCID callback");
        setLoading(false);
      });
    }
  }, [login, navigate]);

  function handleOrcidLogin() {
    const clientId = import.meta.env.VITE_ORCID_CLIENT_ID;
    if (!clientId) {
      setError("ORCID client ID not configured");
      return;
    }
    const redirectUri = encodeURIComponent(window.location.origin + "/login");
    window.location.href = `https://orcid.org/oauth/authorize?client_id=${clientId}&response_type=code&scope=openid%20email&redirect_uri=${redirectUri}`;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const body: Record<string, string> = { email, password };
      if (mode === "register" && name) body["name"] = name;

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data: ApiAuthResponse = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Request failed");
        return;
      }
      login(data.token, { userId: data.user.id, email: data.user.email, name: data.user.name, role: data.user.role });
      navigate("/");
    } catch {
      setError("Network error — check your connection");
    } finally {
      setLoading(false);
    }
  }

  const inputClass =
    "w-full h-10 pl-9 pr-3 text-sm bg-white/40 dark:bg-black/25 border border-black/10 dark:border-white/10 rounded-md text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20 transition-colors";

  return (
    <div className="relative flex-1 overflow-hidden bg-background">
      {/* Soft glow behind the card; static CSS, costs nothing per frame. */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "radial-gradient(ellipse 60% 50% at 50% 45%, hsl(var(--primary) / 0.10), transparent 70%)",
        }}
      />
      <GrbSkyCanvas className="absolute inset-0 w-full h-full pointer-events-none" />

      <div className="relative h-full overflow-y-auto flex px-4 py-10">
        <div className="m-auto w-full max-w-sm animate-in fade-in slide-in-from-bottom-4 duration-700">
          <div
            className="relative rounded-2xl border px-7 pt-8 pb-7"
            style={{
              // Frosted glass: a translucent white wash with a diagonal sheen,
              // blurring the sky and bursts behind it.
              background: isDark
                ? "linear-gradient(135deg, rgb(255 255 255 / 0.10) 0%, rgb(255 255 255 / 0.04) 45%, rgb(255 255 255 / 0.06) 100%)"
                : "linear-gradient(135deg, rgb(255 255 255 / 0.62) 0%, rgb(255 255 255 / 0.32) 50%, rgb(255 255 255 / 0.45) 100%)",
              backdropFilter: "blur(14px) saturate(150%)",
              WebkitBackdropFilter: "blur(14px) saturate(150%)",
              borderColor: isDark ? "rgb(255 255 255 / 0.13)" : "rgb(255 255 255 / 0.7)",
              // Outer shadows past the border: a deep drop shadow below and a
              // soft theme-coloured glow around the edge; inset top highlight.
              boxShadow: isDark
                ? "0 0 0 1px hsl(var(--primary) / 0.10), 0 24px 60px -12px rgb(0 0 0 / 0.65), 0 0 48px -6px hsl(var(--primary) / 0.28), inset 0 1px 0 hsl(var(--foreground) / 0.07)"
                : "0 0 0 1px hsl(var(--primary) / 0.08), 0 22px 48px -16px rgb(0 0 0 / 0.22), 0 0 36px -10px hsl(var(--primary) / 0.30), inset 0 1px 0 rgb(255 255 255 / 0.6)",
            }}
          >
            {/* Accent hairline along the top edge */}
            <div className="absolute top-0 inset-x-10 h-px bg-gradient-to-r from-transparent via-primary/70 to-transparent" />

            {/* Header */}
            <div className="flex flex-col items-center gap-4 mb-7">
              <div className="relative">
                <span aria-hidden="true" className="login-halo absolute inset-0 rounded-xl border border-primary/50" />
                <div className="relative bg-primary/15 p-3 rounded-xl border border-primary/30">
                  <Telescope className="w-6 h-6 text-primary" />
                </div>
              </div>
              <div className="text-center">
                <h1 className="text-xl font-bold text-foreground tracking-tight">Transient Event Detection</h1>
                <p className="text-xs text-muted-foreground mt-1">Researcher Access Portal</p>
              </div>
            </div>

            {/* Tab switcher */}
            <div className="flex gap-1 p-1 rounded-lg border border-black/10 dark:border-white/10 bg-white/35 dark:bg-black/25 mb-5">
              {(["login", "register"] as Mode[]).map(m => (
                <button
                  key={m}
                  type="button"
                  onClick={() => { setMode(m); setError(""); }}
                  className={`flex-1 py-1.5 rounded-md text-[11px] font-mono font-semibold uppercase tracking-wider transition-all ${mode === m
                    ? "bg-primary/15 text-primary shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                    }`}
                >
                  {m === "login" ? "Sign in" : "Register"}
                </button>
              ))}
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit} className="space-y-3">
              {mode === "register" && (
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                  <input
                    type="text"
                    placeholder="Display name"
                    value={name}
                    onChange={e => setName(e.target.value)}
                    className={inputClass}
                  />
                </div>
              )}
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                <input
                  type="email"
                  placeholder="Institutional email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                  className={inputClass}
                />
              </div>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                <input
                  type="password"
                  placeholder={mode === "register" ? "Min. 8 characters" : "Password"}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  required
                  autoComplete={mode === "register" ? "new-password" : "current-password"}
                  className={inputClass}
                />
              </div>

              {error && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-md border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 text-[11px]">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-10 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 shadow-[0_6px_24px_-8px_hsl(var(--primary)/0.7)] disabled:opacity-60 disabled:cursor-not-allowed transition-colors mt-1"
              >
                {loading ? "Processing…" : mode === "login" ? "Sign in" : "Create account"}
              </button>
            </form>

            <div className="flex items-center gap-3 my-5">
              <div className="flex-1 h-px bg-black/10 dark:bg-white/10" />
              <span className="text-[10px] text-muted-foreground uppercase tracking-widest font-semibold">Or</span>
              <div className="flex-1 h-px bg-black/10 dark:bg-white/10" />
            </div>

            <div className="flex flex-col gap-3">
              <div className="flex justify-center">
                <GoogleLogin
                  onSuccess={async (credentialResponse) => {
                    setError("");
                    setLoading(true);
                    try {
                      const res = await fetch("/api/auth/google", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ token: credentialResponse.credential }),
                      });
                      const data: ApiAuthResponse = await res.json();
                      if (!res.ok) {
                        setError(data.error ?? "Google authentication failed");
                        return;
                      }
                      login(data.token, { userId: data.user.id, email: data.user.email, name: data.user.name, role: data.user.role });
                      navigate("/");
                    } catch {
                      setError("Network error — check your connection");
                    } finally {
                      setLoading(false);
                    }
                  }}
                  onError={() => setError("Google authentication failed")}
                  theme={isDark ? "filled_black" : "outline"}
                  shape="rectangular"
                  width={GOOGLE_BUTTON_WIDTH}
                  text={mode === "login" ? "signin_with" : "signup_with"}
                />
              </div>

              <button
                type="button"
                onClick={handleOrcidLogin}
                disabled={loading}
                className="w-full h-10 flex items-center justify-center gap-2 border border-black/10 dark:border-white/10 rounded-md bg-white/40 dark:bg-black/25 hover:bg-white/60 dark:hover:bg-white/10 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <img src="https://orcid.org/assets/vectors/orcid.logo.icon.svg" alt="ORCID" className="w-4 h-4" />
                <span className="text-sm font-semibold text-foreground">Continue with ORCID</span>
              </button>
            </div>

            {mode === "register" && (
              <p className="mt-4 text-center text-[10px] text-muted-foreground leading-relaxed">
                The first registered account is granted admin access.<br />
                Subsequent accounts require team invitation.
              </p>
            )}
          </div>

        </div>
      </div>
    </div>
  );
}
