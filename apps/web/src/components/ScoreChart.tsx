import type { SessionRecord } from "@accent-quest/core/types";

/**
 * Session scores over time with the learner's baseline and the level's bar,
 * so "am I improving?" is answered at a glance.
 */
export function ScoreChart({
  sessions,
  passScore,
  baseline,
  height = 180,
}: {
  sessions: SessionRecord[];
  passScore?: number;
  baseline?: number | null;
  height?: number;
}) {
  const W = 560;
  const H = height;
  const padL = 34;
  const padR = 14;
  const padT = 14;
  const padB = 26;
  const yMin = 0;
  const yMax = 100;
  const n = sessions.length;
  const x = (i: number) => padL + (n <= 1 ? (W - padL - padR) / 2 : (i / (n - 1)) * (W - padL - padR));
  const y = (v: number) => padT + (1 - (v - yMin) / (yMax - yMin)) * (H - padT - padB);

  if (n === 0) {
    return (
      <div className="flex items-center justify-center rounded-2xl border-2 border-dashed border-line text-sm font-bold text-muted" style={{ height }}>
        Your scores will appear here after your first session.
      </div>
    );
  }

  const line = sessions.map((s, i) => `${i ? "L" : "M"}${x(i)},${y(s.score)}`).join(" ");
  const area = `${line} L${x(n - 1)},${y(0)} L${x(0)},${y(0)} Z`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Score history chart">
      <defs>
        <linearGradient id="scoreFill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="var(--color-brand)" stopOpacity="0.22" />
          <stop offset="100%" stopColor="var(--color-brand)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0, 25, 50, 75, 100].map((v) => (
        <g key={v}>
          <line x1={padL} x2={W - padR} y1={y(v)} y2={y(v)} stroke="var(--color-line)" strokeWidth={1.5} />
          <text x={padL - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fontWeight={700} fill="var(--color-muted)">
            {v}
          </text>
        </g>
      ))}
      {passScore !== undefined && (
        <g>
          <line x1={padL} x2={W - padR} y1={y(passScore)} y2={y(passScore)} stroke="var(--color-good)" strokeWidth={2} strokeDasharray="6 5" />
          <text x={W - padR} y={y(passScore) - 6} textAnchor="end" fontSize="11" fontWeight={800} fill="var(--color-good-dark)">
            Goal {passScore}%
          </text>
        </g>
      )}
      {baseline !== undefined && baseline !== null && (
        <g>
          <line x1={padL} x2={W - padR} y1={y(baseline)} y2={y(baseline)} stroke="var(--color-muted)" strokeWidth={1.5} strokeDasharray="2 4" />
          <text x={padL + 4} y={y(baseline) + 14} fontSize="11" fontWeight={800} fill="var(--color-muted)">
            Baseline {baseline}%
          </text>
        </g>
      )}
      {n > 1 && <path d={area} fill="url(#scoreFill)" />}
      {n > 1 && <path d={line} fill="none" stroke="var(--color-brand)" strokeWidth={3.5} strokeLinejoin="round" strokeLinecap="round" />}
      {sessions.map((s, i) => (
        <circle
          key={s.id}
          cx={x(i)}
          cy={y(s.score)}
          r={s.mode === "exam" ? 7 : 5}
          fill={s.mode === "exam" ? (s.passed ? "var(--color-gold)" : "var(--color-bad)") : "white"}
          stroke={s.mode === "exam" ? "white" : "var(--color-brand)"}
          strokeWidth={3}
        >
          <title>{`${s.mode === "exam" ? "Exam" : "Practice"} · ${s.day} · ${s.score}%`}</title>
        </circle>
      ))}
    </svg>
  );
}
