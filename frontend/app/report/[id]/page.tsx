"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  FileCode2,
  Loader2,
  AlertTriangle,
  ListChecks,
} from "lucide-react";
import Sidebar from "@/components/Sidebar";
import TopBar from "@/components/TopBar";
import ScoreBars from "@/components/ScoreBars";
import RubricModal from "@/components/RubricModal";
import { useRequireAuth } from "@/lib/supabase";
import { ApiError, getInterviewReport, type InterviewReport } from "@/lib/api";

export default function ReportPage() {
  const params = useParams<{ id: string }>();
  const { session, checking } = useRequireAuth();
  const interviewId = params?.id;

  const [report, setReport] = useState<InterviewReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [rubricOpen, setRubricOpen] = useState(false);

  const loadReport = useCallback(async () => {
    if (!interviewId) return;
    try {
      const data = await getInterviewReport(interviewId);
      setReport(data);
      if (data.answers.length > 0) {
        setExpandedIds({ [data.answers[0].question_id]: true });
      }
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load interview report.");
    } finally {
      setLoading(false);
    }
  }, [interviewId]);

  useEffect(() => {
    if (!checking && session) {
      loadReport();
    }
  }, [checking, session, loadReport]);

  const toggleItem = (qid: string) => {
    setExpandedIds((prev) => ({ ...prev, [qid]: !prev[qid] }));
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
        <TopBar breadcrumb={report ? `Report · ${report.repo_name}` : "Interview Report"} />

        <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5C5C57] hover:text-[#1F1F1D]"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back to Dashboard</span>
            </Link>

            <Link
              href="/progress"
              className="rounded-xl border border-[#E5E4DF] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1F1F1D] hover:bg-[#F2F1EC]"
            >
              View Progress Over Time
            </Link>
          </div>

          {loading ? (
            <div className="flex items-center justify-center rounded-2xl border border-[#E5E4DF] bg-white p-14 text-sm text-[#6B6B65]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Generating report...
            </div>
          ) : error || !report ? (
            <div className="rounded-2xl border border-[#FCA5A5] bg-[#FEE2E2] p-6 text-sm text-[#B91C1C]">
              {error || "Report not found."}
            </div>
          ) : (
            <>
              {/* Overall Score Hero Card */}
              <section className="grid gap-6 md:grid-cols-12">
                <div className="flex flex-col justify-between rounded-2xl border border-[#E5E4DF] bg-white p-7 md:col-span-5">
                  <div>
                    <span className="inline-flex items-center rounded-full bg-[#DCFCE7] px-3 py-1 text-xs font-semibold text-[#15803D]">
                      Interview Report
                    </span>
                    <h1 className="mt-3 text-xl font-bold text-[#1F1F1D]">
                      {report.repo_name}
                    </h1>
                    <p className="mt-1 text-xs text-[#6B6B65]">
                      {report.created_at
                        ? new Date(report.created_at).toLocaleString()
                        : "Completed"}
                    </p>
                  </div>

                  <div className="mt-6 rounded-xl border border-[#E5E4DF] bg-[#FEFCE8] p-5">
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#6B6B65]">
                      Overall Score
                    </p>
                    <p className="mt-1 text-4xl font-bold tabular-nums text-[#1F1F1D]">
                      {Number(report.overall_score).toFixed(1)}
                      <span className="text-lg font-medium text-[#787872]"> / 10</span>
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl border border-[#E5E4DF] bg-white p-7 md:col-span-7">
                  <h2 className="text-base font-bold text-[#1F1F1D]">Rubric Breakdown</h2>
                  <p className="mt-1 text-xs text-[#6B6B65]">
                    Average scores across {report.answers.length} evaluated responses
                  </p>
                  <div className="mt-5">
                    <ScoreBars scores={report.rubric_averages} />
                  </div>
                </div>
              </section>

              {/* Weak Topics + Next Steps */}
              <section className="grid gap-6 md:grid-cols-2">
                <div className="rounded-2xl border border-[#E5E4DF] bg-white p-6">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-[#B91C1C]" />
                    <h2 className="text-base font-bold text-[#1F1F1D]">Weak Topics</h2>
                  </div>

                  {report.weak_topics.length === 0 ? (
                    <div className="mt-4 flex items-center gap-2 rounded-xl border border-[#E5E4DF] bg-[#DCFCE7]/50 p-4 text-sm text-[#15803D]">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>No weak topics — every topic averaged 6.0 or above.</span>
                    </div>
                  ) : (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {report.weak_topics.map((topic) => (
                        <span
                          key={topic}
                          className="inline-flex items-center rounded-full bg-[#FEE2E2] px-3 py-1 text-xs font-semibold text-[#B91C1C]"
                        >
                          {topic}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-[#E5E4DF] bg-white p-6">
                  <div className="flex items-center gap-2">
                    <ListChecks className="h-4 w-4 text-[#4338CA]" />
                    <h2 className="text-base font-bold text-[#1F1F1D]">Next Steps</h2>
                  </div>
                  <ul className="mt-4 space-y-2.5">
                    {report.next_steps.map((step, idx) => (
                      <li
                        key={idx}
                        className="rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] px-3.5 py-2.5 text-sm leading-relaxed text-[#1F1F1D]"
                      >
                        {step}
                      </li>
                    ))}
                  </ul>
                </div>
              </section>

              {/* Expandable Evidence Review List */}
              <section className="rounded-2xl border border-[#E5E4DF] bg-white p-6">
                <h2 className="text-base font-bold text-[#1F1F1D]">
                  Answer & Evidence Review
                </h2>

                {report.answers.length === 0 ? (
                  <p className="mt-4 text-sm text-[#6B6B65]">
                    No submitted answers recorded for this interview.
                  </p>
                ) : (
                  <div className="mt-4 space-y-3">
                    {report.answers.map((item) => {
                      const isExpanded = Boolean(expandedIds[item.question_id]);
                      const avgScore =
                        (item.scores.correctness +
                          item.scores.depth +
                          item.scores.code_evidence +
                          item.scores.clarity) /
                        4;

                      return (
                        <div
                          key={item.question_id}
                          className="overflow-hidden rounded-xl border border-[#E5E4DF] bg-[#FAF9F6]"
                        >
                          <button
                            type="button"
                            onClick={() => toggleItem(item.question_id)}
                            className="flex w-full items-start justify-between gap-4 p-4 text-left transition hover:bg-[#F2F1EC]/60"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded-md bg-[#1F1F1D] px-2 py-0.5 text-[11px] font-bold text-white">
                                  Q{item.order_no}
                                  {item.is_follow_up ? " Follow-up" : ""}
                                </span>
                                <span className="rounded-full bg-[#DBEAFE] px-2.5 py-0.5 text-xs font-semibold text-[#1D4ED8]">
                                  {item.topic || "General"}
                                </span>
                                <span className="text-xs font-semibold tabular-nums text-[#5C5C57]">
                                  Avg {avgScore.toFixed(1)} / 10
                                </span>
                              </div>
                              <p className="mt-2 text-sm font-semibold text-[#1F1F1D]">
                                {item.question_text}
                              </p>
                            </div>
                            <span className="mt-1 shrink-0 text-[#5C5C57]">
                              {isExpanded ? (
                                <ChevronUp className="h-4 w-4" />
                              ) : (
                                <ChevronDown className="h-4 w-4" />
                              )}
                            </span>
                          </button>

                          {isExpanded && (
                            <div className="space-y-4 border-t border-[#E5E4DF] bg-white p-5">
                              <div>
                                <p className="text-xs font-semibold uppercase tracking-wide text-[#6B6B65]">
                                  Your Answer
                                </p>
                                <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[#1F1F1D]">
                                  {item.answer_text}
                                </p>
                              </div>

                              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                {[
                                  { label: "Correctness", val: item.scores.correctness },
                                  { label: "Depth", val: item.scores.depth },
                                  { label: "Evidence", val: item.scores.code_evidence },
                                  { label: "Clarity", val: item.scores.clarity },
                                ].map((s) => (
                                  <div
                                    key={s.label}
                                    className="rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-2 text-center"
                                  >
                                    <div className="text-[11px] text-[#6B6B65]">{s.label}</div>
                                    <div className="text-sm font-bold tabular-nums text-[#1F1F1D]">
                                      {Number(s.val).toFixed(1)}/10
                                    </div>
                                  </div>
                                ))}
                              </div>

                              <div className="rounded-xl border border-[#E5E4DF] bg-[#FEFCE8] p-4">
                                <p className="text-xs font-semibold uppercase tracking-wide text-[#B45309]">
                                  Feedback
                                </p>
                                <p className="mt-1 text-sm leading-relaxed text-[#1F1F1D]">
                                  {item.feedback}
                                </p>
                              </div>

                              <div>
                                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#5C5C57]">
                                  <FileCode2 className="h-3.5 w-3.5" />
                                  <span className="font-mono">
                                    {item.evidence.file || "Code Evidence"}
                                  </span>
                                </div>
                                <pre className="mt-2 max-h-56 overflow-auto rounded-xl border border-[#E5E4DF] bg-[#1F1F1D] p-4 font-mono text-xs leading-relaxed text-[#FAF9F6]">
                                  <code>{item.evidence.snippet}</code>
                                </pre>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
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
