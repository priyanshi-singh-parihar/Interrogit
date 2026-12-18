"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { TerminalSquare, Loader2 } from "lucide-react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const configured = isSupabaseConfigured();

  useEffect(() => {
    if (!configured) return;
    const supabase = getSupabaseClient();
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) {
        router.replace("/dashboard");
      }
    });
  }, [configured, router]);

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
        setError(authError.message);
        return;
      }
      router.replace("/dashboard");
    } catch {
      setError("Unable to sign in right now. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#FAF9F6] px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-[#E5E4DF] bg-white p-8 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1F1F1D] text-white">
            <TerminalSquare className="h-4 w-4" />
          </div>
          <span className="text-sm font-bold uppercase tracking-[0.14em] text-[#1F1F1D]">
            INTERROGIT
          </span>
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

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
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
            <label htmlFor="login-password" className="block text-xs font-semibold uppercase tracking-wide text-[#5C5C57]">
              Password
            </label>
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
