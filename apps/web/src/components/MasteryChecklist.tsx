import { Check, CalendarDays, Target, TrendingUp, Dumbbell } from "lucide-react";
import type { MasteryCheck } from "@accent-quest/core/mastery";
import { cx } from "./ui";

const ICONS = {
  sessions: Dumbbell,
  days: CalendarDays,
  accuracy: Target,
  improvement: TrendingUp,
} as const;

export function MasteryChecklist({ checks, compact }: { checks: MasteryCheck[]; compact?: boolean }) {
  return (
    <ul className={cx("grid", compact ? "gap-2" : "gap-3")}>
      {checks.map((c) => {
        const Icon = ICONS[c.id];
        return (
          <li
            key={c.id}
            className={cx(
              "flex items-center gap-3 rounded-2xl border-2 px-3 py-2.5",
              c.met ? "border-good/30 bg-good-soft" : "border-line bg-white",
            )}
          >
            <span
              className={cx(
                "flex size-9 shrink-0 items-center justify-center rounded-xl",
                c.met ? "bg-good text-white" : "bg-canvas text-muted",
              )}
            >
              {c.met ? <Check className="size-5" strokeWidth={3.5} /> : <Icon className="size-5" strokeWidth={2.4} />}
            </span>
            <div className="min-w-0 flex-1">
              <p className={cx("text-sm font-extrabold leading-tight", c.met ? "text-good-dark" : "text-ink")}>{c.label}</p>
              <p className="text-xs font-bold text-muted">{c.detail}</p>
            </div>
            {!c.met && !compact && (
              <div className="hidden h-2 w-16 overflow-hidden rounded-full bg-line sm:block">
                <div className="h-full rounded-full bg-brand" style={{ width: `${c.progress * 100}%` }} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
