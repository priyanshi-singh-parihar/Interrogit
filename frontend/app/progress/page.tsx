"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Loader2,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import Sidebar from "@/components/Sidebar";
import TopBar from "@/components/TopBar";
import ScoreBars from "@/components/ScoreBars";
import RubricModal from "@/components/RubricModal";
import { useRequireAuth } from "@/lib/supabase";
import { ApiError, getProgress, type ProgressResponse, type Scores } from "@/lib/api";

export default function ProgressPage() {
  const { session, checking } = useRequireAuth();
  const [data, setData] = useState<ProgressResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rubricOpen, setRubricOpen] = useState(false);

  const loadProgress = useCallback(async () => {
    try {
      const res = await getProgress();
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load progress data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!checking && session) {
      loadProgress();
    }
  }, [checking, session, loadProgress]);

  const chartData = useMemo(() => {
    if (!data) return [];
    return data.interviews.map((item, idx) => ({
      label: item.created_at
        ? new Date(item.created_at).toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
          })
        : `#${idx + 1}`,
      repo: item.repo_name,
      score: Number(item.overall_score),
    }));
  }, [data]);

  const aggregateRubric: Scores | null = useMemo(() => {
    if (!data || data.interviews.length === 0) return null;
    const n = data.interviews.length;
    return {
      correctness:
        Math.round(
          (data.interviews.reduce((s, i) => s + Number(i.rubric_averages.correctness), 0) / n) *
            10
        ) / 10,
      depth:
        Math.round(
          (data.interviews.reduce((s, i) => s + Number(i.rubric_averages.depth), 0) / n) * 10
        ) / 10,
      code_evidence:
        Math.round(
          (data.interviews.reduce((s, i) => s + Number(i.rubric_averages.code_evidence), 0) / n) *
            10
        ) / 10,
      clarity:
        Math.round(
          (data.interviews.reduce((s, i) => s + Number(i.rubric_averages.clarity), 0) / n) * 10
        ) / 10,
    };
  }, [data]);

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
        progressCount={data?.interviews.length ?? 0}
        onOpenRubric={() => setRubricOpen(true)}
      />

      <div className="lg:pl-64">
        <TopBar breadcrumb="Progress" />

        <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-8">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5C5C57] hover:text-[#1F1F1D]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Dashboard</span>
          </Link>

          <div>
            <span className="inline-flex items-center rounded-md bg-[#E0E7FF] px-2.5 py-0.5 text-xs font-bold text-[#4338CA]">
              03 Progress
            </span>
            <h1 className="mt-2 text-2xl font-bold text-[#1F1F1D]">
              Score Trends & Weak Topics
            </h1>
            <p className="mt-1 text-sm text-[#6B6B65]">
              Track how your code defence scores improve across completed interviews.
            </p>
          </div>

          {loading ? (
            <div className="flex items-center justify-center rounded-2xl border border-[#E5E4DF] bg-white p-14 text-sm text-[#6B6B65]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading progress...
            </div>
          ) : error || !data ? (
            <div className="rounded-2xl border border-[#FCA5A5] bg-[#FEE2E2] p-6 text-sm text-[#B91C1C]">
              {error || "Failed to load progress."}
            </div>
          ) : (
            <>
              {/* Recharts Line Chart + Overall Rubric Averages */}
              <div className="grid gap-6 lg:grid-cols-12">
                <section className="rounded-2xl border border-[#E5E4DF] bg-white p-6 lg:col-span-8">
                <div className="flex items-center justify-between border-b border-[#E5E4DF] pb-4">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="h-4 w-4 text-[#4338CA]" />
                    <h2 className="text-base font-bold text-[#1F1F1D]">
                      Overall Score Over Time
                    </h2>
                  </div>
                  <span className="text-xs font-medium text-[#787872]">
                    {data.interviews.length} completed
                  </span>
                </div>

                {chartData.length === 0 ? (
                  <div className="py-12 text-center">
                    <p className="text-sm font-medium text-[#1F1F1D]">
                      No completed interviews yet
                    </p>
                    <p className="mt-1 text-xs text-[#6B6B65]">
                      Finish an interview from the dashboard to plot your progress over time.
                    </p>
                  </div>
                ) : (
                  <div className="mt-6 h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartData} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
                        <CartesianGrid stroke="#E5E4DF" strokeDasharray="3 3" />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: "#6B6B65", fontSize: 12 }}
                          axisLine={{ stroke: "#E5E4DF" }}
                        />
                        <YAxis
                          domain={[0, 10]}
                          tick={{ fill: "#6B6B65", fontSize: 12 }}
                          axisLine={{ stroke: "#E5E4DF" }}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "#FFFFFF",
                            borderColor: "#E5E4DF",
                            borderRadius: "12px",
                            fontSize: "12px",
                            color: "#1F1F1D",
                          }}
                          formatter={(value: number) => [`${value.toFixed(1)} / 10`, "Overall Score"]}
                          labelFormatter={(label, payload) => {
                            const repoName = payload?.[0]?.payload?.repo;
                            return repoName ? `${label} · ${repoName}` : String(label);
                          }}
                        />
                        <Line
                          type="monotone"
                          dataKey="score"
                          stroke="#1F1F1D"
                          strokeWidth={2.5}
                          dot={{ r: 4, fill: "#1F1F1D" }}
                          activeDot={{ r: 6, fill: "#4338CA" }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </section>

                <section className="rounded-2xl border border-[#E5E4DF] bg-white p-6 lg:col-span-4">
                  <h2 className="text-base font-bold text-[#1F1F1D]">
                    Cumulative Rubric Averages
                  </h2>
                  <p className="mt-1 text-xs text-[#6B6B65]">
                    Across all {data.interviews.length} completed interviews
                  </p>
                  {aggregateRubric ? (
                    <div className="mt-5">
                      <ScoreBars scores={aggregateRubric} />
                    </div>
                  ) : (
                    <p className="mt-6 text-sm text-[#6B6B65]">
                      Complete an interview to see your cumulative rubric breakdown.
                    </p>
                  )}
                </section>
              </div>

              {/* Past Interviews Table */}
              <section className="rounded-2xl border border-[#E5E4DF] bg-white p-6">
                <h2 className="text-base font-bold text-[#1F1F1D]">
                  Completed Interviews
                </h2>

                {data.interviews.length === 0 ? (
                  <p className="mt-4 text-sm text-[#6B6B65]">
                    Completed interviews will appear here with rubric averages.
                  </p>
                ) : (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[640px] text-left text-sm">
                      <thead>
                        <tr className="border-b border-[#E5E4DF] text-xs font-semibold uppercase tracking-wide text-[#787872]">
                          <th className="py-3 pr-4">Date</th>
                          <th className="py-3 pr-4">Repository</th>
                          <th className="py-3 pr-4">Overall</th>
                          <th className="py-3 pr-4">Correctness</th>
                          <th className="py-3 pr-4">Depth</th>
                          <th className="py-3 pr-4">Evidence</th>
                          <th className="py-3 pr-4">Clarity</th>
                          <th className="py-3 text-right">Report</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E4DF]">
                        {data.interviews.map((row) => (
                          <tr key={row.interview_id} className="hover:bg-[#FAF9F6]">
                            <td className="py-3 pr-4 text-xs text-[#6B6B65]">
                              {row.created_at
                                ? new Date(row.created_at).toLocaleDateString()
                                : "—"}
                            </td>
                            <td className="py-3 pr-4 font-semibold text-[#1F1F1D]">
                              {row.repo_name}
                            </td>
                            <td className="py-3 pr-4 font-bold tabular-nums text-[#1F1F1D]">
                              {Number(row.overall_score).toFixed(1)}/10
                            </td>
                            <td className="py-3 pr-4 tabular-nums text-[#5C5C57]">
                              {Number(row.rubric_averages.correctness).toFixed(1)}
                            </td>
                            <td className="py-3 pr-4 tabular-nums text-[#5C5C57]">
                              {Number(row.rubric_averages.depth).toFixed(1)}
                            </td>
                            <td className="py-3 pr-4 tabular-nums text-[#5C5C57]">
                              {Number(row.rubric_averages.code_evidence).toFixed(1)}
                            </td>
                            <td className="py-3 pr-4 tabular-nums text-[#5C5C57]">
                              {Number(row.rubric_averages.clarity).toFixed(1)}
                            </td>
                            <td className="py-3 text-right">
                              <Link
                                href={`/report/${row.interview_id}`}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] bg-white px-2.5 py-1 text-xs font-semibold text-[#1F1F1D] hover:bg-[#F2F1EC]"
                              >
                                <span>Report</span>
                                <ArrowRight className="h-3 w-3" />
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Weak Topics Aggregated Section */}
              <section id="weak" className="rounded-2xl border border-[#E5E4DF] bg-white p-6">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-[#B91C1C]" />
                  <h2 className="text-base font-bold text-[#1F1F1D]">
                    Weak Topics Across Interviews
                  </h2>
                </div>
                <p className="mt-1 text-xs text-[#6B6B65]">
                  Topics averaging below 6.0 / 10 across your completed sessions.
                </p>

                {data.weak_topics_summary.length === 0 ? (
                  <div className="mt-4 rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] p-5 text-sm text-[#6B6B65]">
                    {data.interviews.length === 0
                      ? "Complete an interview to see weak topics identified from your answers."
                      : "No weak topics right now — all topics are averaging 6.0 or higher."}
                  </div>
                ) : (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {data.weak_topics_summary.map((item) => (
                      <div
                        key={item.topic}
                        className="rounded-xl border border-[#FCA5A5]/60 bg-[#FEE2E2]/40 p-4"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded-full bg-[#FEE2E2] px-2.5 py-0.5 text-xs font-semibold text-[#B91C1C]">
                            {item.topic}
                          </span>
                          <span className="text-sm font-bold tabular-nums text-[#B91C1C]">
                            {Number(item.average_score).toFixed(1)} / 10
                          </span>
                        </div>
                        <p className="mt-2 text-xs text-[#6B6B65]">
                          Across {item.attempts} evaluated answer{item.attempts === 1 ? "" : "s"}
                        </p>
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
