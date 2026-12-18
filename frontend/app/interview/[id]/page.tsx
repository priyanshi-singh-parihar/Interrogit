"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Flag,
  Loader2,
  Send,
} from "lucide-react";
import Sidebar from "@/components/Sidebar";
import TopBar from "@/components/TopBar";
import EvidencePanel from "@/components/EvidencePanel";
import RubricModal from "@/components/RubricModal";
import { useRequireAuth } from "@/lib/supabase";
import {
  ApiError,
  finishInterviewEarly,
  getInterview,
  submitAnswer,
  type AnswerSubmitResponse,
  type InterviewDetail,
  type Question,
} from "@/lib/api";

export default function InterviewPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { session, checking } = useRequireAuth();
  const interviewId = params?.id;

  const [interview, setInterview] = useState<InterviewDetail | null>(null);
  const [currentQuestion, setCurrentQuestion] = useState<Question | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [answerText, setAnswerText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [finishingEarly, setFinishingEarly] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [evaluation, setEvaluation] = useState<AnswerSubmitResponse | null>(null);

  const [rubricOpen, setRubricOpen] = useState(false);

  const loadInterview = useCallback(async () => {
    if (!interviewId) return;
    try {
      const data = await getInterview(interviewId);
      setInterview(data);
      setCurrentQuestion(data.current_question);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Could not load interview.");
    } finally {
      setLoading(false);
    }
  }, [interviewId]);

  useEffect(() => {
    if (!checking && session) {
      loadInterview();
    }
  }, [checking, session, loadInterview]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!interviewId || !currentQuestion) return;

    const trimmed = answerText.trim();
    if (!trimmed) {
      setSubmitError("Please write an answer before submitting.");
      return;
    }
    if (trimmed.length > 4000) {
      setSubmitError("Answer must be 4000 characters or fewer.");
      return;
    }

    setSubmitError(null);
    setSubmitting(true);
    try {
      const result = await submitAnswer(interviewId, currentQuestion.id, trimmed);
      setEvaluation(result);
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : "Failed to evaluate answer.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleContinue = () => {
    if (!evaluation || !interviewId) return;

    if (evaluation.next.type === "finished") {
      router.push(`/report/${interviewId}`);
      return;
    }

    const answeredText = answerText.trim();
    const prevQ = currentQuestion;

    if (evaluation.next.question_id && evaluation.next.question_text && evaluation.next.order_no) {
      const nextQ: Question = {
        id: evaluation.next.question_id,
        order_no: evaluation.next.order_no,
        topic: evaluation.next.topic ?? null,
        question_text: evaluation.next.question_text,
        parent_question_id:
          evaluation.next.type === "follow_up" ? prevQ?.id ?? "follow-up" : null,
      };
      setCurrentQuestion(nextQ);

      if (prevQ) {
        setInterview((prev) => {
          if (!prev) return prev;
          const updatedQuestions = prev.questions.map((q) =>
            q.id === prevQ.id
              ? {
                  ...q,
                  answer: {
                    id: `local-${prevQ.id}`,
                    question_id: prevQ.id,
                    answer_text: answeredText,
                    scores: evaluation.scores,
                    feedback: evaluation.feedback,
                    evidence: evaluation.evidence,
                    created_at: new Date().toISOString(),
                  },
                }
              : q
          );
          if (!updatedQuestions.some((q) => q.id === nextQ.id)) {
            updatedQuestions.push({ ...nextQ, answer: null });
          }
          return {
            ...prev,
            answered_count: prev.answered_count + 1,
            questions: updatedQuestions,
            current_question: nextQ,
          };
        });
      }
    }

    setAnswerText("");
    setEvaluation(null);
    setSubmitError(null);
  };

  const handleFinishEarly = async () => {
    if (!interviewId) return;
    if (!window.confirm("Finish this interview now and generate your scored report?")) return;
    setFinishingEarly(true);
    setSubmitError(null);
    try {
      await finishInterviewEarly(interviewId);
      router.push(`/report/${interviewId}`);
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : "Could not finish interview.");
      setFinishingEarly(false);
    }
  };

  if (checking || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF9F6]">
        <Loader2 className="h-6 w-6 animate-spin text-[#1F1F1D]" />
      </div>
    );
  }

  const activeOrderNo = currentQuestion?.order_no ?? 1;
  const mainQuestions = interview?.questions.filter((q) => !q.parent_question_id) ?? [];
  const answeredQuestions = interview?.questions.filter((q) => q.answer !== null) ?? [];
  const targetCount = Math.max(
    interview?.target_questions ?? 8,
    mainQuestions.length,
    activeOrderNo
  );
  const progressSlots = Array.from({ length: targetCount }, (_, i) => i + 1);

  return (
    <div className="min-h-screen bg-[#FAF9F6]">
      <Sidebar onOpenRubric={() => setRubricOpen(true)} />
      <div className="lg:pl-64">
        <TopBar breadcrumb={interview ? `Interview · ${interview.repo_name}` : "Interview"} />

        <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5C5C57] hover:text-[#1F1F1D]"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Back to Dashboard</span>
              </Link>

              {interview?.status === "in_progress" &&
                (answeredQuestions.length > 0 || evaluation !== null) && (
                  <button
                    type="button"
                    disabled={finishingEarly}
                    onClick={handleFinishEarly}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E4DF] bg-white px-3 py-1.5 text-xs font-semibold text-[#1F1F1D] hover:bg-[#F2F1EC] disabled:opacity-50"
                  >
                    {finishingEarly ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Flag className="h-3.5 w-3.5" />
                    )}
                    <span>Finish & View Report</span>
                  </button>
                )}
            </div>

            {/* Dynamic Adaptive Progress Pills */}
            <div className="flex flex-wrap items-center gap-1.5" aria-label="Interview progress">
              {progressSlots.map((num) => {
                const matchingMain = mainQuestions.find((q) => q.order_no === num);
                const isActive =
                  interview?.status === "in_progress" && activeOrderNo === num;
                const isDone =
                  interview?.status === "completed" ||
                  (matchingMain?.answer !== null &&
                    matchingMain?.answer !== undefined &&
                    !isActive);

                return (
                  <span
                    key={num}
                    className={`inline-flex h-7 min-w-[2.25rem] items-center justify-center rounded-full px-2 text-xs font-bold transition ${
                      isActive
                        ? "bg-[#1F1F1D] text-white"
                        : isDone
                        ? "bg-[#DCFCE7] text-[#15803D]"
                        : "border border-[#E5E4DF] bg-white text-[#787872]"
                    }`}
                  >
                    Q{num}
                  </span>
                );
              })}
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center rounded-2xl border border-[#E5E4DF] bg-white p-14 text-sm text-[#6B6B65]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading interview...
            </div>
          ) : loadError || !interview ? (
            <div className="rounded-2xl border border-[#FCA5A5] bg-[#FEE2E2] p-6 text-sm text-[#B91C1C]">
              {loadError || "Interview not found."}
            </div>
          ) : interview.status === "completed" && !evaluation ? (
            <div className="rounded-2xl border border-[#E5E4DF] bg-white p-10 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-[#15803D]" />
              <h1 className="mt-4 text-2xl font-bold text-[#1F1F1D]">
                Interview Completed
              </h1>
              <p className="mt-2 text-sm text-[#5C5C57]">
                All questions for <strong>{interview.repo_name}</strong> have been answered and scored.
              </p>
              <div className="mt-6">
                <Link
                  href={`/report/${interview.id}`}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#1F1F1D] px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90"
                >
                  <span>View Full Report</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          ) : !currentQuestion ? (
            <div className="rounded-2xl border border-[#E5E4DF] bg-white p-8 text-center text-sm text-[#6B6B65]">
              No active question found for this interview.
            </div>
          ) : (
            <div className="grid gap-6 lg:grid-cols-12">
              {/* Left Column: Question + Answer Form */}
              <div className="space-y-4 lg:col-span-6">
                <div className="rounded-2xl border border-[#E5E4DF] bg-white p-6">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded-full bg-[#DBEAFE] px-3 py-1 text-xs font-semibold text-[#1D4ED8]">
                      {currentQuestion.topic || "Architecture"}
                    </span>
                    {currentQuestion.parent_question_id && (
                      <span className="inline-flex items-center rounded-full bg-[#FEF3C7] px-3 py-1 text-xs font-semibold text-[#B45309]">
                        Follow-up
                      </span>
                    )}
                    <span className="ml-auto text-xs font-medium text-[#787872]">
                      Question {currentQuestion.order_no} of {targetCount}
                    </span>
                  </div>

                  <h1 className="mt-4 text-lg font-bold leading-snug text-[#1F1F1D]">
                    {currentQuestion.question_text}
                  </h1>
                </div>

                <form
                  onSubmit={handleSubmit}
                  className="rounded-2xl border border-[#E5E4DF] bg-white p-6"
                >
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="answer-textarea"
                      className="text-xs font-semibold uppercase tracking-wide text-[#5C5C57]"
                    >
                      Your Answer
                    </label>
                    <span className="text-xs tabular-nums text-[#787872]">
                      {answerText.length} / 4000
                    </span>
                  </div>

                  <textarea
                    id="answer-textarea"
                    rows={9}
                    maxLength={4000}
                    disabled={submitting || evaluation !== null}
                    value={answerText}
                    onChange={(e) => setAnswerText(e.target.value)}
                    placeholder="Explain how your code works, naming specific files, functions, edge cases, and design choices..."
                    className="mt-2.5 w-full resize-y rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] p-4 text-sm leading-relaxed text-[#1F1F1D] placeholder:text-[#9A9A94] focus:border-[#1F1F1D] focus:bg-white focus:outline-none disabled:opacity-70"
                  />

                  {submitError && (
                    <div className="mt-3 rounded-xl border border-[#FCA5A5] bg-[#FEE2E2] p-3 text-xs font-medium text-[#B91C1C]">
                      {submitError}
                    </div>
                  )}

                  <div className="mt-4 flex items-center justify-end">
                    <button
                      type="submit"
                      disabled={submitting || evaluation !== null}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#1F1F1D] px-5 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {submitting ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                      <span>{submitting ? "Evaluating answer..." : "Submit Answer"}</span>
                    </button>
                  </div>
                </form>
              </div>

              {/* Right Column: Evidence Panel */}
              <div className="lg:col-span-6">
                <EvidencePanel evaluation={evaluation} onContinue={handleContinue} />
              </div>
            </div>
          )}

          {answeredQuestions.length > 0 && interview?.status === "in_progress" && (
            <section className="rounded-2xl border border-[#E5E4DF] bg-white p-6">
              <div className="flex items-center justify-between border-b border-[#E5E4DF] pb-3">
                <h2 className="text-sm font-bold text-[#1F1F1D]">
                  Answered Turns ({answeredQuestions.length})
                </h2>
                <span className="text-xs text-[#6B6B65]">Session history</span>
              </div>
              <div className="mt-3 space-y-2.5">
                {answeredQuestions.map((q) => {
                  const s = q.answer!.scores;
                  const avg =
                    (s.correctness + s.depth + s.code_evidence + s.clarity) / 4;
                  return (
                    <div
                      key={q.id}
                      className="rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-[#1F1F1D] px-2 py-0.5 text-[11px] font-bold text-white">
                            Q{q.order_no}
                            {q.parent_question_id ? " Follow-up" : ""}
                          </span>
                          <span className="rounded-full bg-[#DBEAFE] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D4ED8]">
                            {q.topic || "General"}
                          </span>
                        </div>
                        <span className="text-xs font-bold tabular-nums text-[#1F1F1D]">
                          {avg.toFixed(1)} / 10
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs font-semibold text-[#1F1F1D]">
                        {q.question_text}
                      </p>
                      <p className="mt-1 line-clamp-2 text-xs text-[#5C5C57]">
                        {q.answer!.feedback}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </main>
      </div>

      <RubricModal open={rubricOpen} onClose={() => setRubricOpen(false)} />
    </div>
  );
}
