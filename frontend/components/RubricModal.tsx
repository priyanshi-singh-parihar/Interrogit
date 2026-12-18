"use client";

import { useEffect } from "react";
import { X, CheckCircle2, Layers, FileCode2, MessageSquareText } from "lucide-react";

interface RubricModalProps {
  open: boolean;
  onClose: () => void;
}

const CRITERIA = [
  {
    name: "Correctness",
    badge: "0–10",
    icon: CheckCircle2,
    description:
      "Does your explanation match what the code actually does? We verify claims directly against your indexed source files.",
  },
  {
    name: "Depth",
    badge: "0–10",
    icon: Layers,
    description:
      "Do you explain trade-offs, edge cases, failure handling, and why the implementation was designed this way?",
  },
  {
    name: "Code Evidence",
    badge: "0–10",
    icon: FileCode2,
    description:
      "Do you reference real functions, routes, schemas, data flow, or specific behaviors present in your repository?",
  },
  {
    name: "Clarity",
    badge: "0–10",
    icon: MessageSquareText,
    description:
      "Is your answer structured, direct, and easy for a senior engineer or reviewer to follow?",
  },
];

export default function RubricModal({ open, onClose }: RubricModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1F1D]/40 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rubric-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl border border-[#E5E4DF] bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#E5E4DF] pb-4">
          <div>
            <span className="inline-flex items-center rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-semibold text-[#B45309]">
              04 Rubric Guide
            </span>
            <h2 id="rubric-modal-title" className="mt-2 text-xl font-bold text-[#1F1F1D]">
              How Interrogit Scores Your Defence
            </h2>
            <p className="mt-1 text-sm text-[#5C5C57]">
              Every answer is grounded against retrieved chunks from your repository and scored from 0 to 10 on four criteria.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#E5E4DF] p-1.5 text-[#5C5C57] hover:bg-[#FAF9F6] hover:text-[#1F1F1D]"
            aria-label="Close rubric guide"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {CRITERIA.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.name}
                className="rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] p-4"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-semibold text-[#1F1F1D]">
                    <Icon className="h-4 w-4 text-[#1F1F1D]" />
                    <span>{item.name}</span>
                  </div>
                  <span className="rounded-md bg-white px-2 py-0.5 text-xs font-semibold text-[#5C5C57] border border-[#E5E4DF]">
                    {item.badge}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#5C5C57]">
                  {item.description}
                </p>
              </div>
            );
          })}
        </div>

        <div className="mt-5 rounded-xl border border-[#E5E4DF] bg-[#FEFCE8] p-4 text-xs leading-relaxed text-[#5C5C57]">
          <strong className="font-semibold text-[#1F1F1D]">Adaptive follow-ups & weak topics:</strong>{" "}
          If an answer is vague or contradicts the retrieved code, Interrogit asks up to one follow-up question for that topic. Any topic averaging below{" "}
          <span className="font-semibold text-[#B91C1C]">6.0 / 10</span> is flagged as a weak topic in your report and progress tracker.
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#1F1F1D] px-4 py-2 text-sm font-medium text-white hover:opacity-90"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
