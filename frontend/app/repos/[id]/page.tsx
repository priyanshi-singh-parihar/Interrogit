"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  FileCode2,
  Loader2,
  Play,
  AlertCircle,
  RefreshCw,
  Trash2,
} from "lucide-react";
import Sidebar from "@/components/Sidebar";
import TopBar from "@/components/TopBar";
import RubricModal from "@/components/RubricModal";
import { useRequireAuth } from "@/lib/supabase";
import {
  ApiError,
  createInterview,
  deleteRepo,
  getRepo,
  getRepoFiles,
  reindexRepo,
  type Repo,
  type RepoFileSummary,
} from "@/lib/api";

export default function RepoDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { session, checking } = useRequireAuth();
  const repoId = params?.id;

  const [repo, setRepo] = useState<Repo | null>(null);
  const [files, setFiles] = useState<RepoFileSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [reindexing, setReindexing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [rubricOpen, setRubricOpen] = useState(false);

  const [customDepth, setCustomDepth] = useState<"standard" | "deep" | "principal">("deep");
  const [customTarget, setCustomTarget] = useState<number>(8);

  const loadRepo = useCallback(async () => {
    if (!repoId) return;
    try {
      const [data, filesRes] = await Promise.all([
        getRepo(repoId),
        getRepoFiles(repoId).catch(() => ({ files: [] })),
      ]);
      setRepo(data);
      setFiles(filesRes.files || []);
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
      const created = await createInterview(repo.id, {
        question_depth: customDepth,
        target_questions: customTarget,
      });
      router.push(`/interview/${created.interview_id}`);
    } catch (err) {
      setStartError(err instanceof ApiError ? err.message : "Failed to start interview.");
      setStarting(false);
    }
  };

  const handleReindex = async () => {
    if (!repo) return;
    setStartError(null);
    setReindexing(true);
    try {
      await reindexRepo(repo.id);
      await loadRepo();
    } catch (err) {
      setStartError(err instanceof ApiError ? err.message : "Failed to re-index repository.");
    } finally {
      setReindexing(false);
    }
  };

  const handleDelete = async () => {
    if (!repo) return;
    if (!window.confirm(`Delete ${repo.name} and all its interviews?`)) return;
    setDeleting(true);
    try {
      await deleteRepo(repo.id);
      router.replace("/dashboard");
    } catch (err) {
      setStartError(err instanceof ApiError ? err.message : "Failed to delete repository.");
      setDeleting(false);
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

        <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-8">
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
                      indexed code chunks across{" "}
                      <strong className="font-semibold text-[#1F1F1D]">{files.length}</strong>{" "}
                      files
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={repo.status === "indexing" || reindexing}
                      onClick={handleReindex}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E4DF] bg-white px-3.5 py-2 text-xs font-semibold text-[#1F1F1D] hover:bg-[#FAF9F6] disabled:opacity-40"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${reindexing ? "animate-spin" : ""}`} />
                      <span>Re-index</span>
                    </button>

                    <button
                      type="button"
                      disabled={deleting}
                      onClick={handleDelete}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#FCA5A5] bg-white px-3.5 py-2 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEE2E2]/50 disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{deleting ? "Deleting..." : "Delete"}</span>
                    </button>
                  </div>
                </div>

                {/* Custom Interview Launch Bar */}
                <div className="mt-6 flex flex-wrap items-end gap-4 rounded-xl border border-[#E5E4DF] bg-[#FEFCE8] p-4">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#5C5C57]">
                      Question Depth
                    </label>
                    <select
                      value={customDepth}
                      onChange={(e) =>
                        setCustomDepth(e.target.value as "standard" | "deep" | "principal")
                      }
                      className="mt-1 rounded-lg border border-[#E5E4DF] bg-white px-3 py-1.5 text-xs font-medium text-[#1F1F1D] focus:border-[#1F1F1D] focus:outline-none"
                    >
                      <option value="standard">Standard</option>
                      <option value="deep">Deep (Senior)</option>
                      <option value="principal">Principal</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#5C5C57]">
                      Target Questions
                    </label>
                    <select
                      value={customTarget}
                      onChange={(e) => setCustomTarget(Number(e.target.value))}
                      className="mt-1 rounded-lg border border-[#E5E4DF] bg-white px-3 py-1.5 text-xs font-medium text-[#1F1F1D] focus:border-[#1F1F1D] focus:outline-none"
                    >
                      {[5, 8, 10, 12, 15].map((n) => (
                        <option key={n} value={n}>
                          {n} questions (adaptive)
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    disabled={repo.status !== "ready" || starting}
                    onClick={handleStart}
                    className="ml-auto inline-flex items-center gap-2 rounded-xl bg-[#1F1F1D] px-5 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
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

              <div className="grid gap-6 lg:grid-cols-2">
                {/* Indexed Files Explorer */}
                <section className="rounded-2xl border border-[#E5E4DF] bg-white p-6">
                  <div className="flex items-center justify-between border-b border-[#E5E4DF] pb-3">
                    <h2 className="text-base font-bold text-[#1F1F1D]">Indexed Files</h2>
                    <span className="text-xs font-medium text-[#787872]">
                      {files.length} files
                    </span>
                  </div>

                  {files.length === 0 ? (
                    <p className="mt-4 text-sm text-[#6B6B65]">
                      No indexed files available yet.
                    </p>
                  ) : (
                    <div className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">
                      {files.map((f) => (
                        <div
                          key={f.file_path}
                          className="flex items-center justify-between gap-3 rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-2"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" />
                            <span className="truncate font-mono text-xs text-[#1F1F1D]">
                              {f.file_path}
                            </span>
                          </div>
                          <span className="shrink-0 text-[11px] font-medium text-[#6B6B65]">
                            {f.chunk_count} chunk{f.chunk_count === 1 ? "" : "s"}
                            {f.start_line && f.end_line
                              ? ` · L${f.start_line}-${f.end_line}`
                              : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Repo Interviews */}
                <section className="rounded-2xl border border-[#E5E4DF] bg-white p-6">
                  <div className="flex items-center justify-between border-b border-[#E5E4DF] pb-3">
                    <h2 className="text-base font-bold text-[#1F1F1D]">
                      Interviews for this Repository
                    </h2>
                    <span className="text-xs font-medium text-[#787872]">
                      {repo.interviews?.length ?? 0} total
                    </span>
                  </div>

                  {!repo.interviews || repo.interviews.length === 0 ? (
                    <p className="mt-4 text-sm text-[#6B6B65]">
                      No interviews yet. Click Start Interview once the repository status is ready.
                    </p>
                  ) : (
                    <div className="mt-3 space-y-2.5">
                      {repo.interviews.map((item) => (
                        <div
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] p-3.5"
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
              </div>
            </>
          )}
        </main>
      </div>

      <RubricModal open={rubricOpen} onClose={() => setRubricOpen(false)} />
    </div>
  );
}
