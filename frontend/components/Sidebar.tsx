"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  History,
  AlertTriangle,
  Search,
  TerminalSquare,
  LogOut,
  Settings,
} from "lucide-react";
import { getSupabaseClient } from "@/lib/supabase";

interface SidebarProps {
  repoCount?: number;
  interviewCount?: number;
  progressCount?: number;
  searchQuery?: string;
  onSearchChange?: (value: string) => void;
  onOpenRubric: () => void;
}

export default function Sidebar({
  repoCount = 0,
  interviewCount = 0,
  progressCount = 0,
  searchQuery = "",
  onSearchChange,
  onOpenRubric,
}: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleSignOut = async () => {
    const supabase = getSupabaseClient();
    await supabase.auth.signOut();
    router.replace("/login");
  };

  const isDashboard = pathname === "/dashboard";
  const isProgress = pathname === "/progress";
  const isSettings = pathname === "/settings" || pathname === "/account";

  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-[#E5E4DF] bg-white lg:flex">
      <div className="flex items-center gap-2.5 border-b border-[#E5E4DF] px-5 py-4">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1F1F1D] text-white">
          <TerminalSquare className="h-4 w-4" />
        </div>
        <span className="text-sm font-bold uppercase tracking-[0.14em] text-[#1F1F1D]">
          INTERROGIT
        </span>
      </div>

      <div className="px-4 pt-4">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#787872]" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange?.(e.target.value)}
            placeholder="Filter repos & runs..."
            aria-label="Filter repos and runs"
            className="w-full rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] py-2 pl-8 pr-12 text-xs text-[#1F1F1D] placeholder:text-[#8A8A84] focus:border-[#1F1F1D] focus:bg-white focus:outline-none"
          />
          <kbd className="pointer-events-none absolute right-2.5 rounded border border-[#E5E4DF] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#787872]">
            ⌘K
          </kbd>
        </div>
      </div>

      <nav className="mt-5 flex-1 space-y-6 overflow-y-auto px-4">
        <div>
          <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-[#8A8A84]">
            Workspace
          </p>
          <div className="mt-2 space-y-1">
            <Link
              href="/dashboard"
              className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition ${
                isDashboard
                  ? "bg-[#1F1F1D] text-white"
                  : "text-[#4A4A46] hover:bg-[#FAF9F6] hover:text-[#1F1F1D]"
              }`}
            >
              <LayoutDashboard className="h-4 w-4" />
              <span>Dashboard</span>
            </Link>

            <Link
              href="/dashboard#runs"
              className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-[#4A4A46] transition hover:bg-[#FAF9F6] hover:text-[#1F1F1D]"
            >
              <History className="h-4 w-4" />
              <span>Recent Runs</span>
            </Link>

            <Link
              href="/progress#weak"
              className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition ${
                isProgress
                  ? "bg-[#1F1F1D] text-white"
                  : "text-[#4A4A46] hover:bg-[#FAF9F6] hover:text-[#1F1F1D]"
              }`}
            >
              <AlertTriangle className="h-4 w-4" />
              <span>Weak Topics</span>
            </Link>
          </div>
        </div>

        <div>
          <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-[#8A8A84]">
            Categories
          </p>
          <div className="mt-2 space-y-1.5">
            <Link
              href="/dashboard#repos"
              className="flex items-center justify-between rounded-xl px-2.5 py-2 text-sm font-medium text-[#3F3F3B] transition hover:bg-[#FAF9F6]"
            >
              <span className="flex items-center gap-2.5">
                <span className="inline-flex h-6 w-7 items-center justify-center rounded-md bg-[#DBEAFE] text-[11px] font-bold text-[#1D4ED8]">
                  01
                </span>
                <span>Repos</span>
              </span>
              <span className="text-xs font-semibold tabular-nums text-[#787872]">
                {repoCount}
              </span>
            </Link>

            <Link
              href="/dashboard#runs"
              className="flex items-center justify-between rounded-xl px-2.5 py-2 text-sm font-medium text-[#3F3F3B] transition hover:bg-[#FAF9F6]"
            >
              <span className="flex items-center gap-2.5">
                <span className="inline-flex h-6 w-7 items-center justify-center rounded-md bg-[#FEE2E2] text-[11px] font-bold text-[#B91C1C]">
                  02
                </span>
                <span>Interviews</span>
              </span>
              <span className="text-xs font-semibold tabular-nums text-[#787872]">
                {interviewCount}
              </span>
            </Link>

            <Link
              href="/progress"
              className="flex items-center justify-between rounded-xl px-2.5 py-2 text-sm font-medium text-[#3F3F3B] transition hover:bg-[#FAF9F6]"
            >
              <span className="flex items-center gap-2.5">
                <span className="inline-flex h-6 w-7 items-center justify-center rounded-md bg-[#E0E7FF] text-[11px] font-bold text-[#4338CA]">
                  03
                </span>
                <span>Progress</span>
              </span>
              <span className="text-xs font-semibold tabular-nums text-[#787872]">
                {progressCount}
              </span>
            </Link>

            <button
              type="button"
              onClick={onOpenRubric}
              className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-sm font-medium text-[#3F3F3B] transition hover:bg-[#FAF9F6]"
            >
              <span className="flex items-center gap-2.5">
                <span className="inline-flex h-6 w-7 items-center justify-center rounded-md bg-[#FEF3C7] text-[11px] font-bold text-[#B45309]">
                  04
                </span>
                <span>Rubric Guide</span>
              </span>
              <span className="text-xs font-semibold text-[#787872]">4</span>
            </button>
          </div>
        </div>
      </nav>

      <div className="space-y-2 border-t border-[#E5E4DF] p-4">
        <Link
          href="/settings"
          className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition ${
            isSettings
              ? "bg-[#1F1F1D] text-white"
              : "border border-[#E5E4DF] bg-white text-[#4A4A46] hover:bg-[#FAF9F6] hover:text-[#1F1F1D]"
          }`}
        >
          <Settings className="h-4 w-4" />
          <span>Account & Settings</span>
        </Link>
        <button
          type="button"
          onClick={handleSignOut}
          className="flex w-full items-center gap-2.5 rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-2 text-sm font-medium text-[#4A4A46] transition hover:bg-[#F2F1EC] hover:text-[#1F1F1D]"
        >
          <LogOut className="h-4 w-4" />
          <span>Sign out</span>
        </button>
      </div>
    </aside>
  );
}
