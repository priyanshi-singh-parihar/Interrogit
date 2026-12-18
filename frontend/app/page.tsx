"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      router.replace("/login");
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get("error_description") || params.get("error");
    if (oauthError) {
      router.replace(`/login?error_description=${encodeURIComponent(oauthError)}`);
      return;
    }

    const supabase = getSupabaseClient();
    let redirected = false;

    const go = (path: string) => {
      if (redirected) return;
      redirected = true;
      router.replace(path);
    };

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        go("/dashboard");
      }
    });

    const hasAuthCallback =
      params.has("code") ||
      window.location.hash.includes("access_token=") ||
      window.location.hash.includes("refresh_token=");

    supabase.auth.getSession().then(({ data }) => {
      if (data.session) {
        go("/dashboard");
      } else if (!hasAuthCallback) {
        go("/login");
      }
    });

    const fallbackTimer = hasAuthCallback
      ? setTimeout(() => {
          supabase.auth.getSession().then(({ data }) => {
            go(data.session ? "/dashboard" : "/login");
          });
        }, 4000)
      : null;

    return () => {
      listener.subscription.unsubscribe();
      if (fallbackTimer) clearTimeout(fallbackTimer);
    };
  }, [router]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#FAF9F6]">
      <div className="flex items-center gap-2.5 text-sm font-medium text-[#5C5C57]">
        <Loader2 className="h-5 w-5 animate-spin text-[#1F1F1D]" />
        <span>Loading Interrogit...</span>
      </div>
    </main>
  );
}
