"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Loader2,
  Play,
  AlertCircle,
} from "lucide-react";
import Sidebar from "@/components/Sidebar";
import TopBar from "@/components/TopBar";
import RubricModal from "@/components/RubricModal";
import { useRequireAuth } from "@/lib/supabase";
import { ApiError, createInterview, getRepo, type Repo } from "@/lib/api";

export default function RepoDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { session, checking } = useRequireAuth();
  const repoId = params?.id;

  const [repo, setRepo] = useState<Repo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [rubricOpen, setRubricOpen] = useState(false);

  const loadRepo = useCallback(async () => {
    if (!repoId) return;
    try {
      const data = await getRepo(repoId);
      setRepo(data);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load repository.");
    } finally {
      setLoading(false);
    }
  }, [repoId]);

  useEffect(() => {
    if (!checking && session) {
      loadRepo();
    }
  }, [checking, session, loadRepo]);

  useEffect(() => {
    if (!session || !repo) return;
    if (repo.status !== "pending" && repo.status !== "indexing") return;
    const timer = setInterval(loadRepo, 3000);
    return () => clearInterval(timer);
  }, [session, repo, loadRepo]);

  const handleStart = async () => {
    if (!repo) return;
    setStartError(null);
    setStarting(true);
    try {
      const created = await createInterview(repo.id);
      router.push(`/interview/${created.interview_id}`);
    } catch (err) {
      setStartError(err instanceof ApiError ? err.message : "Failed to start interview.");
      setStarting(false);
    }
  };

  if (checking || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF9F6]">
        <Loader2 className="h-6 w-6 animate-spin text-[#1F1F1D]" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF9F6]">
      <Sidebar onOpenRubric={() => setRubricOpen(true)} />
      <div className="lg:pl-64">
        <TopBar breadcrumb={repo?.name ?? "Repository"} />

        <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-8">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5C5C57] hover:text-[#1F1F1D]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Dashboard</span>
          </Link>

          {loading ? (
            <div className="flex items-center justify-center rounded-2xl border border-[#E5E4DF] bg-white p-12 text-sm text-[#6B6B65]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading repository details...
            </div>
          ) : error || !repo ? (
            <div className="rounded-2xl border border-[#FCA5A5] bg-[#FEE2E2] p-6 text-sm text-[#B91C1C]">
              {error || "Repository not found."}
            </div>
          ) : (
            <>
              <section className="rounded-2xl border border-[#E5E4DF] bg-white p-7">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h1 className="text-2xl font-bold text-[#1F1F1D]">{repo.name}</h1>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          repo.status === "ready"
                            ? "bg-[#DCFCE7] text-[#15803D]"
                            : repo.status === "failed"
                            ? "bg-[#FEE2E2] text-[#B91C1C]"
                            : "bg-[#FEF3C7] text-[#B45309]"
                        }`}
                      >
                        {(repo.status === "pending" || repo.status === "indexing") && (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        )}
                        {repo.status}
                      </span>
                    </div>

                    <a
                      href={repo.github_url}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#5C5C57] hover:text-[#1F1F1D] hover:underline"
                    >
                      <span>{repo.github_url}</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>

                    <p className="mt-3 text-sm text-[#5C5C57]">
                      <strong className="font-semibold text-[#1F1F1D]">
                        {repo.chunk_count}
                      </strong>{" "}
                      indexed code chunks
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={repo.status !== "ready" || starting}
                    onClick={handleStart}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#1F1F1D] px-5 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {starting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Play className="h-4 w-4" />
                    )}
                    <span>{starting ? "Starting..." : "Start Interview"}</span>
                  </button>
                </div>

                {startError && (
                  <div className="mt-4 rounded-xl border border-[#FCA5A5] bg-[#FEE2E2] p-3 text-sm text-[#B91C1C]">
                    {startError}
                  </div>
                )}

                {repo.status === "failed" && repo.failure_message && (
                  <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-[#FCA5A5] bg-[#FEE2E2] p-4 text-sm text-[#B91C1C]">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{repo.failure_message}</span>
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-[#E5E4DF] bg-white p-6">
                <h2 className="text-base font-bold text-[#1F1F1D]">
                  Interviews for this Repository
                </h2>

                {!repo.interviews || repo.interviews.length === 0 ? (
                  <p className="mt-4 text-sm text-[#6B6B65]">
                    No interviews yet. Click Start Interview once the repository status is ready.
                  </p>
                ) : (
                  <div className="mt-4 space-y-3">
                    {repo.interviews.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] p-4"
                      >
                        <div>
                          <p className="text-sm font-semibold text-[#1F1F1D]">
                            {item.status === "completed" && item.overall_score !== null
                              ? `Completed · ${Number(item.overall_score).toFixed(1)} / 10`
                              : "In Progress"}
                          </p>
                          <p className="mt-0.5 text-xs text-[#6B6B65]">
                            {item.created_at
                              ? new Date(item.created_at).toLocaleString()
                              : ""}
                          </p>
                        </div>

                        {item.status === "completed" ? (
                          <Link
                            href={`/report/${item.id}`}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-white px-3 py-1.5 text-xs font-semibold text-[#1F1F1D] hover:bg-[#F2F1EC]"
                          >
                            <span>View Report</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        ) : (
                          <Link
                            href={`/interview/${item.id}`}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F1F1D] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                          >
                            <span>Continue</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </main>
      </div>

      <RubricModal open={rubricOpen} onClose={() => setRubricOpen(false)} />
    </div>
  );
}
