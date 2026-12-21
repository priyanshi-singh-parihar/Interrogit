"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  ExternalLink,
  FolderGit2,
  Loader2,
  Play,
  AlertTriangle,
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
  createRepo,
  deleteRepo,
  getProgress,
  getRepos,
  reindexRepo,
  type Repo,
} from "@/lib/api";

interface DashboardInterviewRow {
  id: string;
  repo_id: string;
  repo_name: string;
  status: string;
  overall_score: number | null;
  created_at: string | null;
}

const LANG_CHIPS = ["PY", "JS", "TS", "JAVA", "CPP", "SQL"];

function StatusBadge({ status }: { status: string }) {
  if (status === "ready") {
    return (
      <span className="inline-flex items-center rounded-full bg-[#DCFCE7] px-2.5 py-0.5 text-xs font-semibold text-[#15803D]">
        ready
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="inline-flex items-center rounded-full bg-[#FEE2E2] px-2.5 py-0.5 text-xs font-semibold text-[#B91C1C]">
        failed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-semibold text-[#B45309]">
      <Loader2 className="h-3 w-3 animate-spin" />
      {status}
    </span>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const { session, checking } = useRequireAuth();
  const urlInputRef = useRef<HTMLInputElement>(null);

  const [repos, setRepos] = useState<Repo[]>([]);
  const [recentRuns, setRecentRuns] = useState<DashboardInterviewRow[]>([]);
  const [completedCount, setCompletedCount] = useState(0);
  const [averageScore, setAverageScore] = useState<number | null>(null);
  const [topWeakTopic, setTopWeakTopic] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [apiStatus, setApiStatus] = useState<"checking" | "ready" | "offline">("checking");
  const [loadError, setLoadError] = useState<string | null>(null);

  const [githubUrl, setGithubUrl] = useState("");
  const [submittingRepo, setSubmittingRepo] = useState(false);
  const [repoFormError, setRepoFormError] = useState<string | null>(null);

  const [startingRepoId, setStartingRepoId] = useState<string | null>(null);
  const [reindexingRepoId, setReindexingRepoId] = useState<string | null>(null);
  const [deletingRepoId, setDeletingRepoId] = useState<string | null>(null);
  const [interviewError, setInterviewError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [rubricOpen, setRubricOpen] = useState(false);

  const loadDashboardData = useCallback(async () => {
    try {
      const [repoList, progressRes] = await Promise.all([
        getRepos(),
        getProgress().catch(() => ({ interviews: [], weak_topics_summary: [] })),
      ]);
      setRepos(repoList);
      setApiStatus("ready");
      setLoadError(null);

      setCompletedCount(progressRes.interviews.length);
      if (progressRes.interviews.length > 0) {
        const avg =
          progressRes.interviews.reduce((sum, i) => sum + Number(i.overall_score || 0), 0) /
          progressRes.interviews.length;
        setAverageScore(Math.round(avg * 10) / 10);
      } else {
        setAverageScore(null);
      }
      setTopWeakTopic(progressRes.weak_topics_summary?.[0]?.topic ?? null);

      const runs: DashboardInterviewRow[] = [];
      for (const repo of repoList) {
        if (!repo.interviews) continue;
        for (const item of repo.interviews) {
          runs.push({
            id: item.id,
            repo_id: repo.id,
            repo_name: repo.name,
            status: item.status,
            overall_score: item.overall_score,
            created_at: item.created_at,
          });
        }
      }
      runs.sort((a, b) => {
        const ta = a.created_at ? new Date(a.created_at).getTime() : 0;
        const tb = b.created_at ? new Date(b.created_at).getTime() : 0;
        return tb - ta;
      });
      setRecentRuns(runs);
    } catch (err) {
      setApiStatus("offline");
      setLoadError(err instanceof Error ? err.message : "Failed to load dashboard data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!checking && session) {
      loadDashboardData();
    }
  }, [checking, session, loadDashboardData]);

  // Poll GET /repos every 3s while any repo is pending or indexing
  const hasActiveIndexing = useMemo(
    () => repos.some((r) => r.status === "pending" || r.status === "indexing"),
    [repos]
  );

  useEffect(() => {
    if (!session || !hasActiveIndexing) return;
    const timer = setInterval(async () => {
      try {
        const updated = await getRepos();
        setRepos(updated);
        setApiStatus("ready");
      } catch {
        setApiStatus("offline");
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [session, hasActiveIndexing]);

  const handleAnalyzeRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    setRepoFormError(null);
    const trimmed = githubUrl.trim();
    if (!trimmed) {
      setRepoFormError("Please paste a public GitHub repository URL.");
      return;
    }

    setSubmittingRepo(true);
    try {
      await createRepo(trimmed);
      setGithubUrl("");
      await loadDashboardData();
    } catch (err) {
      setRepoFormError(
        err instanceof ApiError ? err.message : "Could not index repository."
      );
    } finally {
      setSubmittingRepo(false);
    }
  };

  const handleStartInterview = async (repoId: string) => {
    setInterviewError(null);
    setStartingRepoId(repoId);
    try {
      const created = await createInterview(repoId);
      router.push(`/interview/${created.interview_id}`);
    } catch (err) {
      setInterviewError(
        err instanceof ApiError ? err.message : "Failed to start interview."
      );
      setStartingRepoId(null);
    }
  };

  const handleReindex = async (repoId: string) => {
    setInterviewError(null);
    setReindexingRepoId(repoId);
    try {
      await reindexRepo(repoId);
      await loadDashboardData();
    } catch (err) {
      setInterviewError(err instanceof ApiError ? err.message : "Failed to re-index repository.");
    } finally {
      setReindexingRepoId(null);
    }
  };

  const handleDeleteRepo = async (repo: Repo) => {
    if (!window.confirm(`Delete ${repo.name} and all its interviews?`)) return;
    setInterviewError(null);
    setDeletingRepoId(repo.id);
    try {
      await deleteRepo(repo.id);
      await loadDashboardData();
    } catch (err) {
      setInterviewError(err instanceof ApiError ? err.message : "Failed to delete repository.");
    } finally {
      setDeletingRepoId(null);
    }
  };

  const latestReadyRepo = useMemo(
    () => repos.find((r) => r.status === "ready") ?? null,
    [repos]
  );

  const handleStartLatestOrFocus = () => {
    if (latestReadyRepo) {
      handleStartInterview(latestReadyRepo.id);
    } else {
      urlInputRef.current?.focus();
    }
  };

  const filteredRepos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return repos;
    return repos.filter(
      (r) => r.name.toLowerCase().includes(q) || r.github_url.toLowerCase().includes(q)
    );
  }, [repos, searchQuery]);

  const filteredRuns = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return recentRuns;
    return recentRuns.filter((run) => run.repo_name.toLowerCase().includes(q));
  }, [recentRuns, searchQuery]);

  if (checking || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF9F6]">
        <Loader2 className="h-6 w-6 animate-spin text-[#1F1F1D]" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF9F6]">
      <Sidebar
        repoCount={repos.length}
        interviewCount={recentRuns.length}
        progressCount={completedCount}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onOpenRubric={() => setRubricOpen(true)}
      />

      <div className="lg:pl-64">
        <TopBar
          breadcrumb="Dashboard"
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          apiStatus={apiStatus}
        />

        <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-8">
          {loadError && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#FCA5A5] bg-[#FEE2E2] px-4 py-3 text-sm text-[#B91C1C]">
              <span>{loadError}</span>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  setLoadError(null);
                  loadDashboardData();
                }}
                className="rounded-lg bg-[#B91C1C] px-3 py-1 text-xs font-semibold text-white hover:opacity-90"
              >
                Retry
              </button>
            </div>
          )}

          {interviewError && (
            <div className="rounded-2xl border border-[#FCA5A5] bg-[#FEE2E2] px-4 py-3 text-sm text-[#B91C1C]">
              {interviewError}
            </div>
          )}

          {/* Hero Section */}
          <section className="grid gap-6 lg:grid-cols-12">
            <div className="flex flex-col justify-between rounded-2xl border border-[#E5E4DF] bg-white p-7 lg:col-span-7">
              <div>
                <h1 className="text-3xl font-bold leading-tight tracking-tight text-[#1F1F1D] sm:text-4xl">
                  Interrogit:{" "}
                  <span className="inline-block rounded-lg bg-[#FDE68A] px-2 py-0.5">
                    Defend Your Real Code
                  </span>{" "}
                  in Every Interview.
                </h1>
                <p className="mt-4 max-w-xl text-sm leading-relaxed text-[#5C5C57] sm:text-base">
                  Connect any public GitHub repository, face five code-grounded questions with adaptive follow-ups, and review real snippet evidence for every answer.
                </p>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleStartLatestOrFocus}
                  disabled={startingRepoId !== null}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#1F1F1D] px-5 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
                >
                  {startingRepoId ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  <span>
                    {startingRepoId ? "Starting interview..." : "Start New Interview"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setRubricOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#E5E4DF] bg-white px-5 py-2.5 text-sm font-semibold text-[#1F1F1D] transition hover:bg-[#FAF9F6]"
                >
                  <BookOpen className="h-4 w-4" />
                  <span>How scoring works</span>
                </button>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-[#E5E4DF] bg-[#FEFCE8] p-7 lg:col-span-5">
              <div>
                <h2 className="text-lg font-bold text-[#1F1F1D]">Paste a GitHub Repo</h2>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {LANG_CHIPS.map((chip) => (
                    <span
                      key={chip}
                      className="rounded-md border border-[#E5E4DF] bg-white px-2 py-0.5 text-[11px] font-semibold tracking-wide text-[#5C5C57]"
                    >
                      {chip}
                    </span>
                  ))}
                </div>

                <form onSubmit={handleAnalyzeRepo} className="mt-4 space-y-3">
                  <input
                    ref={urlInputRef}
                    type="url"
                    value={githubUrl}
                    onChange={(e) => setGithubUrl(e.target.value)}
                    placeholder="https://github.com/owner/repository"
                    aria-label="Public GitHub repository URL"
                    className="w-full rounded-xl border border-[#E5E4DF] bg-white px-3.5 py-2.5 text-sm text-[#1F1F1D] placeholder:text-[#9A9A94] focus:border-[#1F1F1D] focus:outline-none"
                  />

                  {repoFormError && (
                    <p className="text-xs font-medium text-[#B91C1C]">{repoFormError}</p>
                  )}

                  <button
                    type="submit"
                    disabled={submittingRepo}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1F1F1D] px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
                  >
                    {submittingRepo && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>{submittingRepo ? "Submitting..." : "Analyze Repo"}</span>
                  </button>
                </form>
              </div>

              <p className="mt-4 text-xs text-[#6B6B65]">
                Public repos only · max 40 files indexed
              </p>
            </div>
          </section>

          {/* Quick Actions Pill Row */}
          <section className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleStartLatestOrFocus}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E4DF] bg-white px-3.5 py-1.5 text-xs font-medium text-[#1F1F1D] transition hover:bg-[#F2F1EC]"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Start latest repo</span>
              </button>

              <Link
                href="/progress#weak"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E4DF] bg-white px-3.5 py-1.5 text-xs font-medium text-[#1F1F1D] transition hover:bg-[#F2F1EC]"
              >
                <AlertTriangle className="h-3.5 w-3.5 text-[#B91C1C]" />
                <span>View weak topics</span>
              </Link>

              <Link
                href="/progress"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E4DF] bg-white px-3.5 py-1.5 text-xs font-medium text-[#1F1F1D] transition hover:bg-[#F2F1EC]"
              >
                <BarChart3 className="h-3.5 w-3.5 text-[#4338CA]" />
                <span>Open progress chart</span>
              </Link>

              <button
                type="button"
                onClick={() => setRubricOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E4DF] bg-white px-3.5 py-1.5 text-xs font-medium text-[#1F1F1D] transition hover:bg-[#F2F1EC]"
              >
                <BookOpen className="h-3.5 w-3.5 text-[#B45309]" />
                <span>Rubric guide</span>
              </button>
            </div>

            {!loading && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full border border-[#E5E4DF] bg-white px-3 py-1 font-medium text-[#5C5C57]">
                  Avg score:{" "}
                  <strong className="text-[#1F1F1D]">
                    {averageScore !== null ? `${averageScore.toFixed(1)}/10` : "—"}
                  </strong>
                </span>
                {topWeakTopic && (
                  <Link
                    href="/progress#weak"
                    className="rounded-full bg-[#FEE2E2] px-3 py-1 font-semibold text-[#B91C1C] hover:opacity-90"
                  >
                    Focus: {topWeakTopic}
                  </Link>
                )}
              </div>
            )}
          </section>

          {/* Recently Indexed Repos + Recent Interviews */}
          <section className="grid gap-6 lg:grid-cols-2">
            {/* Recently Indexed Repos */}
            <div id="repos" className="rounded-2xl border border-[#E5E4DF] bg-white p-6">
              <div className="flex items-center justify-between border-b border-[#E5E4DF] pb-4">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-6 w-7 items-center justify-center rounded-md bg-[#DBEAFE] text-[11px] font-bold text-[#1D4ED8]">
                    01
                  </span>
                  <h2 className="text-base font-bold text-[#1F1F1D]">Recently Indexed Repos</h2>
                </div>
                <span className="text-xs font-medium text-[#787872]">
                  {filteredRepos.length} total
                </span>
              </div>

              {loading ? (
                <div className="flex items-center justify-center py-12 text-sm text-[#6B6B65]">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Loading repositories...
                </div>
              ) : filteredRepos.length === 0 ? (
                <div className="py-12 text-center">
                  <FolderGit2 className="mx-auto h-8 w-8 text-[#B8B7B0]" />
                  <p className="mt-2 text-sm font-medium text-[#1F1F1D]">
                    {searchQuery ? "No matching repositories" : "No repositories indexed yet"}
                  </p>
                  <p className="mt-1 text-xs text-[#6B6B65]">
                    {searchQuery
                      ? "Try clearing your search filter."
                      : "Paste a public GitHub URL above to index your first project."}
                  </p>
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  {filteredRepos.map((repo) => (
                    <div
                      key={repo.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] p-4 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/repos/${repo.id}`}
                            className="truncate text-sm font-semibold text-[#1F1F1D] hover:underline"
                          >
                            {repo.name}
                          </Link>
                          <StatusBadge status={repo.status} />
                        </div>
                        <p className="mt-1 text-xs text-[#6B6B65]">
                          {repo.chunk_count} code chunks indexed
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <Link
                          href={`/repos/${repo.id}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] bg-white px-2.5 py-1.5 text-xs font-medium text-[#4A4A46] hover:bg-[#F2F1EC]"
                        >
                          <span>Details</span>
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                        <button
                          type="button"
                          title="Re-index repository"
                          disabled={
                            repo.status === "indexing" ||
                            reindexingRepoId === repo.id ||
                            deletingRepoId === repo.id
                          }
                          onClick={() => handleReindex(repo.id)}
                          className="inline-flex items-center rounded-lg border border-[#E5E4DF] bg-white p-1.5 text-[#4A4A46] hover:bg-[#F2F1EC] disabled:opacity-40"
                          aria-label={`Re-index ${repo.name}`}
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${
                              reindexingRepoId === repo.id ? "animate-spin" : ""
                            }`}
                          />
                        </button>
                        <button
                          type="button"
                          title="Delete repository"
                          disabled={deletingRepoId === repo.id}
                          onClick={() => handleDeleteRepo(repo)}
                          className="inline-flex items-center rounded-lg border border-[#E5E4DF] bg-white p-1.5 text-[#B91C1C] hover:bg-[#FEE2E2]/50 disabled:opacity-40"
                          aria-label={`Delete ${repo.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={repo.status !== "ready" || startingRepoId !== null}
                          onClick={() => handleStartInterview(repo.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F1F1D] px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {startingRepoId === repo.id && (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          )}
                          <span>Start Interview</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Recent Interviews */}
            <div id="runs" className="rounded-2xl border border-[#E5E4DF] bg-white p-6">
              <div className="flex items-center justify-between border-b border-[#E5E4DF] pb-4">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-6 w-7 items-center justify-center rounded-md bg-[#FEE2E2] text-[11px] font-bold text-[#B91C1C]">
                    02
                  </span>
                  <h2 className="text-base font-bold text-[#1F1F1D]">Recent Interviews</h2>
                </div>
                <span className="text-xs font-medium text-[#787872]">
                  {filteredRuns.length} runs
                </span>
              </div>

              {loading ? (
                <div className="flex items-center justify-center py-12 text-sm text-[#6B6B65]">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Loading interviews...
                </div>
              ) : filteredRuns.length === 0 ? (
                <div className="py-12 text-center">
                  <BarChart3 className="mx-auto h-8 w-8 text-[#B8B7B0]" />
                  <p className="mt-2 text-sm font-medium text-[#1F1F1D]">
                    {searchQuery ? "No matching interviews" : "No interviews started yet"}
                  </p>
                  <p className="mt-1 text-xs text-[#6B6B65]">
                    {searchQuery
                      ? "Try clearing your search filter."
                      : "Start an interview on a ready repository to see your scores here."}
                  </p>
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  {filteredRuns.map((run) => (
                    <div
                      key={run.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] p-4 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#1F1F1D]">
                          {run.repo_name}
                        </p>
                        <p className="mt-1 text-xs text-[#6B6B65]">
                          {run.status === "completed" && run.overall_score !== null
                            ? `Score: ${Number(run.overall_score).toFixed(1)} / 10`
                            : "In progress"}
                          {run.created_at
                            ? ` · ${new Date(run.created_at).toLocaleDateString()}`
                            : ""}
                        </p>
                      </div>

                      <div className="shrink-0">
                        {run.status === "completed" ? (
                          <Link
                            href={`/report/${run.id}`}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-white px-3 py-1.5 text-xs font-semibold text-[#1F1F1D] hover:bg-[#F2F1EC]"
                          >
                            <span>View Report</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        ) : (
                          <Link
                            href={`/interview/${run.id}`}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F1F1D] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                          >
                            <span>Continue</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </main>
      </div>

      <RubricModal open={rubricOpen} onClose={() => setRubricOpen(false)} />
    </div>
  );
}
