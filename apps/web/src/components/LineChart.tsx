import { cx } from "./ui";

/**
 * A small 0–100 line chart (the app's Swift Charts lines): one point per value, oldest first,
 * with gridlines at 50 and 100 and optional labels under the first and last points.
 */
export function LineChart({
  values,
  labels,
  color = "var(--color-brand)",
  height = 140,
  className,
  label,
}: {
  values: number[];
  labels?: [string, string];
  color?: string;
  height?: number;
  className?: string;
  /** What the chart shows, for screen readers. */
  label: string;
}) {
  const W = 560;
  const H = height;
  const pad = { l: 28, r: 12, t: 10, b: labels ? 24 : 10 };
  const n = values.length;
  const x = (i: number) => pad.l + (n <= 1 ? (W - pad.l - pad.r) / 2 : (i / (n - 1)) * (W - pad.l - pad.r));
  const y = (v: number) => pad.t + (1 - Math.max(0, Math.min(100, v)) / 100) * (H - pad.t - pad.b);
  const path = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={cx("h-auto w-full", className)} role="img" aria-label={label}>
      {[0, 50, 100].map((g) => (
        <g key={g}>
          <line x1={pad.l} x2={W - pad.r} y1={y(g)} y2={y(g)} stroke="var(--color-line)" strokeWidth={g === 0 ? 2 : 1} strokeDasharray={g === 0 ? undefined : "4 4"} />
          <text x={pad.l - 6} y={y(g) + 4} textAnchor="end" fontSize="11" fontWeight="700" fill="var(--color-muted)">
            {g}
          </text>
        </g>
      ))}
      <path d={path} fill="none" stroke={color} strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" />
      {values.map((v, i) => (
        <circle key={i} cx={x(i)} cy={y(v)} r={i === n - 1 ? 5.5 : 3.5} fill={i === n - 1 ? color : "white"} stroke={color} strokeWidth={2.5}>
          <title>{v}</title>
        </circle>
      ))}
      {labels && n > 0 && (
        <>
          <text x={x(0)} y={H - 6} textAnchor={n > 1 ? "start" : "middle"} fontSize="11" fontWeight="700" fill="var(--color-muted)">
            {labels[0]}
          </text>
          {n > 1 && (
            <text x={x(n - 1)} y={H - 6} textAnchor="end" fontSize="11" fontWeight="700" fill="var(--color-muted)">
              {labels[1]}
            </text>
          )}
        </>
      )}
    </svg>
  );
}
