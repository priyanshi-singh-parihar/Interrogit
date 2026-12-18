import type { Scores } from "@/lib/api";

interface ScoreBarsProps {
  scores: Scores;
}

const ROWS: { key: keyof Scores; label: string; colorClass: string }[] = [
  { key: "correctness", label: "Correctness", colorClass: "bg-[#1F1F1D]" },
  { key: "depth", label: "Depth", colorClass: "bg-[#4338CA]" },
  { key: "code_evidence", label: "Code Evidence", colorClass: "bg-[#1D4ED8]" },
  { key: "clarity", label: "Clarity", colorClass: "bg-[#15803D]" },
];

export default function ScoreBars({ scores }: ScoreBarsProps) {
  return (
    <div className="space-y-3.5">
      {ROWS.map((row) => {
        const value = Math.max(0, Math.min(10, Number(scores[row.key] ?? 0)));
        const percent = Math.round((value / 10) * 100);
        return (
          <div key={row.key}>
            <div className="mb-1.5 flex items-center justify-between text-sm">
              <span className="font-medium text-[#1F1F1D]">{row.label}</span>
              <span className="font-semibold tabular-nums text-[#1F1F1D]">
                {value.toFixed(1)} <span className="font-normal text-[#787872]">/ 10</span>
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F2F1EC]">
              <div
                className={`h-full rounded-full transition-all duration-500 ${row.colorClass}`}
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
