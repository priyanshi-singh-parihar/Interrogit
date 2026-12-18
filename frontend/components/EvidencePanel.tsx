"use client";

import { Fragment, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  Code2,
  Copy,
  FileCode2,
  Maximize2,
  Minimize2,
  LocateFixed,
  Sparkles,
  AlertCircle,
} from "lucide-react";
import type { AnswerSubmitResponse, Evidence } from "@/lib/api";

const KEYWORDS = new Set([
  "async", "await", "break", "case", "catch", "class", "const", "continue",
  "def", "default", "delete", "elif", "else", "export", "extends", "false",
  "finally", "for", "from", "function", "if", "import", "in", "interface",
  "is", "let", "new", "none", "null", "pass", "raise", "return", "select",
  "self", "switch", "throw", "true", "try", "type", "typeof", "undefined",
  "var", "void", "where", "while", "with", "yield", "from", "as", "not", "and", "or",
]);

function highlightLine(line: string) {
  const tokenRe = /(#.*$|\/\/.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/gm;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > lastIndex) {
      parts.push(
        <Fragment key={`t-${keyIdx++}`}>
          {line.slice(lastIndex, match.index)}
        </Fragment>
      );
    }

    const token = match[0];
    let cls = "text-[#FAF9F6]";
    if (token.startsWith("#") || token.startsWith("//")) {
      cls = "text-[#8A8A84] italic";
    } else if (token.startsWith('"') || token.startsWith("'") || token.startsWith("`")) {
      cls = "text-[#FDE68A]";
    } else if (/^\d/.test(token)) {
      cls = "text-[#93C5FD]";
    } else if (KEYWORDS.has(token.toLowerCase())) {
      cls = "text-[#FCA5A5] font-medium";
    }

    parts.push(
      <span key={`k-${keyIdx++}`} className={cls}>
        {token}
      </span>
    );
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < line.length) {
    parts.push(<Fragment key={`e-${keyIdx++}`}>{line.slice(lastIndex)}</Fragment>);
  }

  return parts.length > 0 ? parts : " ";
}

export function CodeEvidenceBlock({
  evidence,
  defaultExpanded = false,
}: {
  evidence: Evidence;
  defaultExpanded?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [showFullChunk, setShowFullChunk] = useState(defaultExpanded);
  const [expandedHeight, setExpandedHeight] = useState(defaultExpanded);
  const preRef = useRef<HTMLPreElement>(null);

  const hasFullChunk =
    Boolean(evidence.full_content) &&
    evidence.full_content!.trim() !== (evidence.snippet || "").trim();

  const displayedCode =
    showFullChunk && evidence.full_content
      ? evidence.full_content
      : evidence.snippet || evidence.full_content || "";

  const lines = useMemo(
    () => (displayedCode ? displayedCode.split(/\r?\n/) : []),
    [displayedCode]
  );
  const highlightedLines = useMemo(
    () => lines.map((line) => highlightLine(line)),
    [lines]
  );
  const baseLineNo = evidence.start_line ?? 1;

  const handleCopy = async () => {
    if (!displayedCode) return;
    try {
      await navigator.clipboard.writeText(displayedCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard permissions
    }
  };

  const handleJumpTop = () => {
    preRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const lineRange =
    evidence.start_line && evidence.end_line
      ? `Lines ${evidence.start_line}–${evidence.end_line}`
      : null;

  const similarityPct =
    typeof evidence.similarity === "number"
      ? `${Math.max(0, Math.min(100, Math.round(evidence.similarity * 100)))}% match`
      : null;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#DBEAFE] text-[#1D4ED8]">
            <FileCode2 className="h-3.5 w-3.5" />
          </div>
          <span className="font-mono text-xs font-semibold text-[#1F1F1D]">
            {evidence.file || "Repository chunk"}
          </span>
          {lineRange && (
            <span className="rounded-full border border-[#E5E4DF] bg-[#FAF9F6] px-2 py-0.5 font-mono text-[11px] text-[#5C5C57]">
              {lineRange}
            </span>
          )}
          {similarityPct && (
            <span className="rounded-full bg-[#DCFCE7] px-2 py-0.5 text-[11px] font-semibold text-[#15803D]">
              {similarityPct}
            </span>
          )}
          {evidence.fallback_used && (
            <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-semibold text-[#B45309]">
              Fallback chunk
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {hasFullChunk && (
            <button
              type="button"
              onClick={() => setShowFullChunk((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] bg-white px-2 py-1 text-[11px] font-medium text-[#4A4A46] hover:bg-[#FAF9F6]"
            >
              <span>{showFullChunk ? "Show snippet" : "Full chunk"}</span>
            </button>
          )}
          {lines.length > 0 && (
            <button
              type="button"
              onClick={handleJumpTop}
              title="Jump to start of snippet"
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] bg-white px-2 py-1 text-[11px] font-medium text-[#4A4A46] hover:bg-[#FAF9F6]"
            >
              <LocateFixed className="h-3 w-3" />
              <span>Line {baseLineNo}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpandedHeight((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] bg-white px-2 py-1 text-[11px] font-medium text-[#4A4A46] hover:bg-[#FAF9F6]"
          >
            {expandedHeight ? (
              <Minimize2 className="h-3 w-3" />
            ) : (
              <Maximize2 className="h-3 w-3" />
            )}
            <span>{expandedHeight ? "Collapse" : "Expand"}</span>
          </button>
          <button
            type="button"
            onClick={handleCopy}
            disabled={!displayedCode}
            className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] bg-white px-2 py-1 text-[11px] font-medium text-[#4A4A46] hover:bg-[#FAF9F6] disabled:opacity-40"
          >
            {copied ? (
              <Check className="h-3 w-3 text-[#15803D]" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
        </div>
      </div>

      {lines.length === 0 ? (
        <div className="flex items-center gap-2 rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] p-4 text-xs text-[#6B6B65]">
          <AlertCircle className="h-4 w-4 shrink-0 text-[#B45309]" />
          <span>No code snippet was matched for this response.</span>
        </div>
      ) : (
        <pre
          ref={preRef}
          className={`${
            expandedHeight ? "max-h-[420px]" : "max-h-60"
          } overflow-auto rounded-xl border border-[#E5E4DF] bg-[#1F1F1D] p-3 font-mono text-xs leading-relaxed text-[#FAF9F6]`}
        >
          <code>
            {highlightedLines.map((renderedLine, idx) => (
              <div key={idx} className="flex gap-3 hover:bg-white/5 px-1 rounded">
                <span className="w-8 shrink-0 select-none text-right text-[#6B6B65]">
                  {baseLineNo + idx}
                </span>
                <span className="whitespace-pre">{renderedLine}</span>
              </div>
            ))}
          </code>
        </pre>
      )}
    </div>
  );
}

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
      <div className="border-b border-[#E5E4DF] pb-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#6B6B65]">
          Verified Code Evidence
        </p>
      </div>

      <div className="mt-4">
        <CodeEvidenceBlock evidence={evidence} />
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
