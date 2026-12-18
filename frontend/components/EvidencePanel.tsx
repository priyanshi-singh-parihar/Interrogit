"use client";

import { ArrowRight, Code2, FileCode2, Sparkles } from "lucide-react";
import type { AnswerSubmitResponse } from "@/lib/api";

interface EvidencePanelProps {
  evaluation: AnswerSubmitResponse | null;
  onContinue: () => void;
}

export default function EvidencePanel({ evaluation, onContinue }: EvidencePanelProps) {
  if (!evaluation) {
    return (
      <div className="flex h-full min-h-[380px] flex-col items-center justify-center rounded-2xl border border-[#E5E4DF] bg-white p-8 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] text-[#5C5C57]">
          <Code2 className="h-5 w-5" />
        </div>
        <h3 className="mt-4 text-base font-semibold text-[#1F1F1D]">Code Evidence</h3>
        <p className="mt-1.5 max-w-xs text-sm text-[#6B6B65]">
          Submit your answer to see the code evidence
        </p>
      </div>
    );
  }

  const { evidence, scores, feedback, next } = evaluation;
  const lineRange =
    evidence.start_line && evidence.end_line
      ? `Lines ${evidence.start_line}–${evidence.end_line}`
      : null;

  const scorePills = [
    { label: "Correctness", value: scores.correctness },
    { label: "Depth", value: scores.depth },
    { label: "Evidence", value: scores.code_evidence },
    { label: "Clarity", value: scores.clarity },
  ];

  const buttonLabel =
    next.type === "finished"
      ? "View report"
      : next.type === "follow_up"
      ? "Answer follow-up"
      : "Next question";

  return (
    <div className="flex flex-col rounded-2xl border border-[#E5E4DF] bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E4DF] pb-4">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#DBEAFE] text-[#1D4ED8]">
            <FileCode2 className="h-4 w-4" />
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-[#6B6B65]">
              Code Evidence
            </p>
            <p className="font-mono text-xs font-semibold text-[#1F1F1D]">
              {evidence.file || "Repository chunk"}
            </p>
          </div>
        </div>
        {lineRange && (
          <span className="rounded-full border border-[#E5E4DF] bg-[#FAF9F6] px-2.5 py-1 font-mono text-xs text-[#5C5C57]">
            {lineRange}
          </span>
        )}
      </div>

      <div className="mt-4">
        <pre className="max-h-60 overflow-auto rounded-xl border border-[#E5E4DF] bg-[#1F1F1D] p-4 font-mono text-xs leading-relaxed text-[#FAF9F6]">
          <code>{evidence.snippet || "No snippet available."}</code>
        </pre>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {scorePills.map((pill) => (
          <div
            key={pill.label}
            className="rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-2 text-center"
          >
            <div className="text-[11px] font-medium text-[#6B6B65]">{pill.label}</div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-[#1F1F1D]">
              {Number(pill.value).toFixed(1)}
              <span className="text-xs font-normal text-[#787872]">/10</span>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4 rounded-xl border border-[#E5E4DF] bg-[#FEFCE8] p-4">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#B45309]">
          <Sparkles className="h-3.5 w-3.5" />
          <span>Evaluator Feedback</span>
        </div>
        <p className="mt-1.5 text-sm leading-relaxed text-[#1F1F1D]">{feedback}</p>
      </div>

      <div className="mt-5 flex justify-end">
        <button
          type="button"
          onClick={onContinue}
          className="inline-flex items-center gap-2 rounded-xl bg-[#1F1F1D] px-5 py-2.5 text-sm font-medium text-white transition hover:opacity-90"
        >
          <span>{buttonLabel}</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
