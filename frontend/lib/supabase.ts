"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";

let cachedClient: SupabaseClient | null = null;

function cleanEnvValue(raw: string | undefined): string {
  let val = (raw ?? "").trim();
  if (val.length >= 2 && ((val[0] === '"' && val[val.length - 1] === '"') || (val[0] === "'" && val[val.length - 1] === "'"))) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

function getValidatedSupabaseEnv(): { url: string; key: string; valid: boolean } {
  const url = cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_URL).replace(/\/+$/, "");
  const key = cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  const valid = /^https?:\/\/[^/\s]+/i.test(url) && key.length > 10;
  return { url, key, valid };
}

export function isSupabaseConfigured(): boolean {
  return getValidatedSupabaseEnv().valid;
}

export function getSupabaseClient(): SupabaseClient {
  if (!cachedClient) {
    const { url, key, valid } = getValidatedSupabaseEnv();
    cachedClient = createClient(
      valid ? url : "https://placeholder.supabase.co",
      valid ? key : "placeholder-anon-key",
      {
        auth: {
          detectSessionInUrl: true,
          persistSession: true,
          autoRefreshToken: true,
        },
      }
    );
  }
  return cachedClient;
}

export function useRequireAuth() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;

    if (!isSupabaseConfigured()) {
      setChecking(false);
      router.replace("/login");
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const hasAuthCallback =
      params.has("code") ||
      window.location.hash.includes("access_token=") ||
      window.location.hash.includes("refresh_token=");

    const supabase = getSupabaseClient();

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      if (nextSession) {
        setSession(nextSession);
        setChecking(false);
      } else if (!hasAuthCallback) {
        setSession(null);
        setChecking(false);
        router.replace("/login");
      }
    });

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (data.session) {
        setSession(data.session);
        setChecking(false);
      } else if (!hasAuthCallback) {
        setSession(null);
        setChecking(false);
        router.replace("/login");
      }
    });

    const callbackFallback = hasAuthCallback
      ? setTimeout(() => {
          if (!active) return;
          supabase.auth.getSession().then(({ data }) => {
            if (!active) return;
            if (data.session) {
              setSession(data.session);
              setChecking(false);
            } else {
              setSession(null);
              setChecking(false);
              router.replace("/login");
            }
          });
        }, 4000)
      : null;

    return () => {
      active = false;
      listener.subscription.unsubscribe();
      if (callbackFallback) clearTimeout(callbackFallback);
    };
  }, [router]);

  return { session, checking };
}
