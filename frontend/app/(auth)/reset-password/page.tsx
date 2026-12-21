"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { TerminalSquare, Loader2, CheckCircle2 } from "lucide-react";
import ThemeToggle from "@/components/ThemeToggle";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const configured = isSupabaseConfigured();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const linkError = params.get("error_description") || params.get("error");
    if (linkError) {
      setError(linkError);
    }

    if (!configured) return;
    const supabase = getSupabaseClient();

    supabase.auth.getSession().then(({ data }) => {
      if (data.session) {
        setReady(true);
      }
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if ((event === "PASSWORD_RECOVERY" || event === "SIGNED_IN") && session) {
        setReady(true);
      }
    });

    return () => {
      listener.subscription.unsubscribe();
    };
  }, [configured]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const supabase = getSupabaseClient();
      const { error: updateErr } = await supabase.auth.updateUser({ password });
      if (updateErr) {
        setError(updateErr.message);
        return;
      }
      setSuccess(true);
      setTimeout(() => {
        router.replace("/dashboard");
      }, 1500);
    } catch {
      setError("Unable to update password right now. Please request a new reset link.");
    } finally {
      setLoading(false);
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
          Set a{" "}
          <span className="rounded-md bg-[#FDE68A] px-1.5 py-0.5">new password</span>
        </h1>
        <p className="mt-2 text-sm text-[#6B6B65]">
          Choose a new password for your Interrogit account.
        </p>

        {error && (
          <div className="mt-4 rounded-xl border border-[#FCA5A5] bg-[#FEE2E2] p-3 text-sm text-[#B91C1C]">
            {error}
          </div>
        )}

        {success ? (
          <div className="mt-6 flex items-center gap-2 rounded-xl border border-[#86EFAC] bg-[#DCFCE7] p-4 text-sm font-medium text-[#15803D]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>Password updated! Redirecting to your dashboard...</span>
          </div>
        ) : !ready ? (
          <div className="mt-6 rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] p-4 text-sm text-[#5C5C57]">
            Verifying your reset link... If this link expired or wasn&apos;t opened from your email, request a fresh one from{" "}
            <Link href="/login" className="font-semibold text-[#1F1F1D] underline">
              Sign in
            </Link>
            .
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="new-password"
                className="block text-xs font-semibold uppercase tracking-wide text-[#5C5C57]"
              >
                New Password
              </label>
              <input
                id="new-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="mt-1.5 w-full rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-[#1F1F1D] placeholder:text-[#9A9A94] focus:border-[#1F1F1D] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="confirm-password"
                className="block text-xs font-semibold uppercase tracking-wide text-[#5C5C57]"
              >
                Confirm New Password
              </label>
              <input
                id="confirm-password"
                type="password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="mt-1.5 w-full rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-[#1F1F1D] placeholder:text-[#9A9A94] focus:border-[#1F1F1D] focus:bg-white focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1F1F1D] px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{loading ? "Updating password..." : "Update Password"}</span>
            </button>
          </form>
        )}

        <p className="mt-6 text-center text-sm text-[#6B6B65]">
          <Link href="/login" className="font-semibold text-[#1F1F1D] underline decoration-[#FDE68A] decoration-2 underline-offset-4">
            Back to Sign in
          </Link>
        </p>
      </div>
    </main>
  );
}
