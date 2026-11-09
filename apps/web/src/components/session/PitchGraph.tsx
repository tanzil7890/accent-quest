import { MoveDownRight, MoveUpRight } from "lucide-react";
import type { ContourAnalysis } from "@accent-quest/core/pitch";
import { cx } from "../ui";

/** Draws the learner's pitch contour (semitones over time) next to the target direction. */
export function PitchGraph({
  analysis,
  expected,
}: {
  analysis: ContourAnalysis;
  expected: "rise" | "fall";
}) {
  const W = 560;
  const H = 110;
  const pad = 8;
  const pts = analysis.contour;
  const ok = analysis.pattern === expected;

  let path = "";
  if (pts.length > 1) {
    const t0 = pts[0].t;
    const t1 = pts[pts.length - 1].t || t0 + 1;
    const x = (t: number) => pad + ((t - t0) / (t1 - t0 || 1)) * (W - pad * 2);
    const y = (st: number) => H / 2 - Math.max(-7, Math.min(7, st)) * ((H / 2 - pad) / 7);
    path = pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.st).toFixed(1)}`).join(" ");
  }

  return (
    <div className="rounded-2xl border-2 border-line bg-canvas/60 p-3">
      <div className="mb-1 flex items-center justify-between text-xs font-extrabold uppercase tracking-wide text-muted">
        <span>Your melody</span>
        <span className="flex items-center gap-1">
          Target
          {expected === "rise" ? (
            <MoveUpRight className="size-4 text-brand" strokeWidth={3} />
          ) : (
            <MoveDownRight className="size-4 text-brand" strokeWidth={3} />
          )}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Pitch contour of your recording">
        <line x1={pad} x2={W - pad} y1={H / 2} y2={H / 2} stroke="var(--color-line)" strokeDasharray="4 5" strokeWidth={2} />
        {/* Shaded target zone for the last fifth of the utterance. */}
        <rect
          x={W * 0.78}
          width={W * 0.22 - pad}
          y={expected === "rise" ? pad : H / 2}
          height={H / 2 - pad}
          rx={8}
          fill="var(--color-brand)"
          opacity={0.08}
        />
        {path && (
          <path
            d={path}
            fill="none"
            stroke={ok ? "var(--color-good)" : "var(--color-bad)"}
            strokeWidth={4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>
      <p className={cx("text-xs font-bold", ok ? "text-good-dark" : "text-bad-dark")}>
        {analysis.pattern === "rise" && `Your voice rose ${Math.abs(analysis.delta)} semitones at the end.`}
        {analysis.pattern === "fall" && `Your voice fell ${Math.abs(analysis.delta)} semitones at the end.`}
        {analysis.pattern === "flat" && "Your melody stayed flat at the end."}
        {analysis.pattern === "unknown" && "Not enough voiced sound to draw a melody."}
      </p>
    </div>
  );
}
