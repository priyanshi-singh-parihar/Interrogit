"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Search, TerminalSquare } from "lucide-react";
import { checkApiHealth } from "@/lib/api";
import ThemeToggle from "./ThemeToggle";

interface TopBarProps {
  breadcrumb: string;
  searchQuery?: string;
  onSearchChange?: (value: string) => void;
  apiStatus?: "checking" | "ready" | "offline";
}

export default function TopBar({
  breadcrumb,
  searchQuery = "",
  onSearchChange,
  apiStatus,
}: TopBarProps) {
  const [probedStatus, setProbedStatus] = useState<"checking" | "ready" | "offline">("checking");

  useEffect(() => {
    // Keep remote backend warm while an active tab is open
    const keepAlive = setInterval(() => {
      checkApiHealth().catch(() => {});
    }, 240_000);

    if (apiStatus) {
      return () => clearInterval(keepAlive);
    }

    let active = true;
    checkApiHealth()
      .then((ok) => {
        if (active) setProbedStatus(ok ? "ready" : "offline");
      })
      .catch(() => {
        if (active) setProbedStatus("offline");
      });
    return () => {
      active = false;
      clearInterval(keepAlive);
    };
  }, [apiStatus]);

  const effectiveStatus = apiStatus ?? probedStatus;

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-[#E5E4DF] bg-[#FAF9F6]/90 px-4 backdrop-blur-sm sm:px-8">
      <div className="flex items-center gap-3">
        <Link
          href="/dashboard"
          className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1F1F1D] text-white lg:hidden"
          aria-label="Interrogit Dashboard"
        >
          <TerminalSquare className="h-4 w-4" />
        </Link>
        <div className="flex items-center gap-2 text-sm">
          <Link href="/dashboard" className="font-medium text-[#787872] hover:text-[#1F1F1D]">
            Interrogit
          </Link>
          <span className="text-[#B8B7B0]">/</span>
          <span className="font-semibold text-[#1F1F1D]">{breadcrumb}</span>
        </div>
      </div>

      <div className="flex items-center gap-3">
        {onSearchChange && (
          <div className="relative hidden sm:block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#787872]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search..."
              aria-label="Search"
              className="w-44 rounded-xl border border-[#E5E4DF] bg-white py-1.5 pl-8 pr-3 text-xs text-[#1F1F1D] placeholder:text-[#8A8A84] focus:border-[#1F1F1D] focus:outline-none md:w-56"
            />
          </div>
        )}

        <ThemeToggle />

        {effectiveStatus === "ready" ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#DCFCE7] px-3 py-1 text-xs font-semibold text-[#15803D]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
            API Ready
          </span>
        ) : effectiveStatus === "offline" ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FEE2E2] px-3 py-1 text-xs font-semibold text-[#B91C1C]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#B91C1C]" />
            API Offline
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E4DF] bg-[#FEF3C7] px-3 py-1 text-xs font-semibold text-[#B45309]">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#B45309]" />
            Waking API...
          </span>
        )}
      </div>
    </header>
  );
}
