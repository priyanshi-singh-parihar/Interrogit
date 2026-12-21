"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { TerminalSquare, Loader2 } from "lucide-react";
import ThemeToggle from "@/components/ThemeToggle";
import { checkApiHealth } from "@/lib/api";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const configured = isSupabaseConfigured();

  useEffect(() => {
    // Pre-warm remote backend while user signs in
    checkApiHealth().catch(() => {});

    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get("error_description") || params.get("error");
    if (oauthError) {
      setError(oauthError);
    }

    if (!configured) return;
    const supabase = getSupabaseClient();
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) {
        router.replace("/dashboard");
      }
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        router.replace("/dashboard");
      }
    });

    return () => {
      listener.subscription.unsubscribe();
    };
  }, [configured, router]);

  const handleGoogleSignIn = async () => {
    setError(null);
    if (!configured) {
      setError("Supabase environment variables are missing in frontend/.env.local.");
      return;
    }

    setGoogleLoading(true);
    try {
      const supabase = getSupabaseClient();
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: window.location.origin,
        },
      });
      if (oauthError) {
        setError(oauthError.message);
        setGoogleLoading(false);
      }
    } catch {
      setError("Unable to start Google sign-in. Please try again.");
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!configured) {
      setError("Supabase environment variables are missing in frontend/.env.local.");
      return;
    }

    setLoading(true);
    try {
      const supabase = getSupabaseClient();
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (authError) {
        if (authError.message.toLowerCase().includes("invalid login credentials")) {
          setError(
            "Invalid email or password. If you haven't created a password account yet, click 'Create an account' below — or use 'Continue with Google' in Chrome/Edge."
          );
        } else {
          setError(authError.message);
        }
        return;
      }
      router.replace("/dashboard");
    } catch {
      setError("Unable to sign in right now. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleResetRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!configured) {
      setError("Supabase environment variables are missing in frontend/.env.local.");
      return;
    }

    const cleanedEmail = email.trim();
    if (!cleanedEmail) {
      setError("Please enter your account email address.");
      return;
    }

    setResetLoading(true);
    try {
      const supabase = getSupabaseClient();
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(cleanedEmail, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (resetError) {
        setError(resetError.message);
        return;
      }
      setNotice(
        "Password reset link sent! Check your email inbox (and spam folder) to set a new password."
      );
    } catch {
      setError("Unable to send reset email right now. Please try again.");
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#FAF9F6] px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-[#E5E4DF] bg-white p-8 shadow-sm">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1F1F1D] text-white">
              <TerminalSquare className="h-4 w-4" />
            </div>
            <span className="text-sm font-bold uppercase tracking-[0.14em] text-[#1F1F1D]">
              INTERROGIT
            </span>
          </div>
          <ThemeToggle />
        </div>

        <h1 className="mt-6 text-2xl font-bold tracking-tight text-[#1F1F1D]">
          Sign in to{" "}
          <span className="rounded-md bg-[#FDE68A] px-1.5 py-0.5">defend your code</span>
        </h1>
        <p className="mt-2 text-sm text-[#6B6B65]">
          Practice technical interviews grounded in your actual GitHub repositories.
        </p>

        {!configured && (
          <div className="mt-4 rounded-xl border border-[#F59E0B]/40 bg-[#FEFCE8] p-3 text-xs text-[#92400E]">
            Configure <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
            <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> in <code>frontend/.env.local</code> before signing in.
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-xl border border-[#FCA5A5] bg-[#FEE2E2] p-3 text-sm text-[#B91C1C]">
            {error}
          </div>
        )}

        {notice && (
          <div className="mt-4 rounded-xl border border-[#86EFAC] bg-[#DCFCE7] p-3 text-sm text-[#15803D]">
            {notice}
          </div>
        )}

        {forgotMode ? (
          <form onSubmit={handleResetRequest} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="reset-email"
                className="block text-xs font-semibold uppercase tracking-wide text-[#5C5C57]"
              >
                Account Email
              </label>
              <input
                id="reset-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@university.edu"
                className="mt-1.5 w-full rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-[#1F1F1D] placeholder:text-[#9A9A94] focus:border-[#1F1F1D] focus:bg-white focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={resetLoading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1F1F1D] px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {resetLoading && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{resetLoading ? "Sending reset link..." : "Send Reset Link"}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setForgotMode(false);
                setError(null);
                setNotice(null);
              }}
              className="w-full text-center text-xs font-semibold text-[#5C5C57] hover:text-[#1F1F1D]"
            >
              Back to Sign in
            </button>
          </form>
        ) : (
          <>
            <div className="mt-6">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={googleLoading || loading}
                className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-[#E5E4DF] bg-white px-4 py-2.5 text-sm font-semibold text-[#1F1F1D] transition hover:bg-[#FAF9F6] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {googleLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                )}
                <span>{googleLoading ? "Redirecting to Google..." : "Continue with Google"}</span>
              </button>

              <div className="my-5 flex items-center gap-3">
                <div className="h-px flex-1 bg-[#E5E4DF]" />
                <span className="text-xs font-medium uppercase tracking-wider text-[#8A8A84]">
                  or
                </span>
                <div className="h-px flex-1 bg-[#E5E4DF]" />
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="login-email" className="block text-xs font-semibold uppercase tracking-wide text-[#5C5C57]">
                  Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@university.edu"
                  className="mt-1.5 w-full rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-[#1F1F1D] placeholder:text-[#9A9A94] focus:border-[#1F1F1D] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="login-password" className="block text-xs font-semibold uppercase tracking-wide text-[#5C5C57]">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotMode(true);
                      setError(null);
                      setNotice(null);
                    }}
                    className="text-xs font-semibold text-[#5C5C57] hover:text-[#1F1F1D] hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <input
                  id="login-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="mt-1.5 w-full rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-[#1F1F1D] placeholder:text-[#9A9A94] focus:border-[#1F1F1D] focus:bg-white focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1F1F1D] px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{loading ? "Signing in..." : "Sign in"}</span>
              </button>
            </form>
          </>
        )}

        <p className="mt-6 text-center text-sm text-[#6B6B65]">
          New to Interrogit?{" "}
          <Link href="/signup" className="font-semibold text-[#1F1F1D] underline decoration-[#FDE68A] decoration-2 underline-offset-4">
            Create an account
          </Link>
        </p>
      </div>
    </main>
  );
}
