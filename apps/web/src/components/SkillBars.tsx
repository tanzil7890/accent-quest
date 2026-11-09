import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import type { AppState, Level } from "@accent-quest/core/types";
import { cx } from "./ui";

export interface SkillStat {
  level: Level;
  avg: number;
  /** Change between the older and newer halves of recent history, or null with too little data. */
  trend: number | null;
  samples: number;
}

const mean = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) / (xs.length || 1));

export function skillStats(state: AppState, levels: Level[]): SkillStat[] {
  return levels
    .map((level) => {
      const hist = state.skills[level.id] ?? [];
      if (!hist.length) return null;
      const recent = hist.slice(-10);
      const half = Math.floor(hist.length / 2);
      const trend = hist.length >= 6 ? mean(hist.slice(half)) - mean(hist.slice(0, half)) : null;
      return { level, avg: mean(recent), trend, samples: hist.length };
    })
    .filter((s): s is SkillStat => s !== null);
}

export function SkillBars({ stats }: { stats: SkillStat[] }) {
  if (!stats.length) {
    return <p className="text-sm font-bold text-muted">Complete a lesson to see your skill breakdown.</p>;
  }
  return (
    <ul className="grid gap-3">
      {stats.map(({ level, avg, trend }) => (
        <li key={level.id} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1">
          <span className="truncate text-sm font-extrabold">{level.skill}</span>
          <span className="flex items-center gap-1 text-sm font-black">
            {trend !== null &&
              (trend > 2 ? (
                <span className="flex items-center gap-0.5 text-xs text-good-dark" title="Improving">
                  <TrendingUp className="size-4" /> +{trend}
                </span>
              ) : trend < -2 ? (
                <span className="flex items-center gap-0.5 text-xs text-bad-dark" title="Slipping">
                  <TrendingDown className="size-4" /> {trend}
                </span>
              ) : (
                <Minus className="size-4 text-muted" />
              ))}
            <span className="w-10 text-right">{avg}%</span>
          </span>
          <div className="col-span-2 h-3 overflow-hidden rounded-full bg-line">
            <div
              className={cx("h-full rounded-full", avg >= 85 ? "bg-good" : avg >= 65 ? "bg-gold" : "bg-bad")}
              style={{ width: `${avg}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
