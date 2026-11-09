import { Check, Flame, GraduationCap, Mic, Repeat2, Zap } from "lucide-react";
import type { AppState, Track } from "@accent-quest/core/types";
import { currentLevel, evaluateLevel, reviewableLevels } from "@accent-quest/core/mastery";
import { liveStreak, xpToday } from "@/lib/store";
import { dayKey, lastNDays, parseDay } from "@accent-quest/core/dates";
import { ButtonLink, Card, cx, ProgressBar } from "./ui";

/** Today's quests: the daily loop that keeps learners coming back. */
export function DailyQuests({ state, track = "accent" }: { state: AppState; track?: Track }) {
  const today = dayKey();
  const level = currentLevel(state, track);
  const report = level ? evaluateLevel(state, level) : null;
  const goal = state.profile?.dailyGoal ?? 50;
  const xp = xpToday(state, today);
  const practicedLevelToday = level
    ? (state.levels[level.id]?.sessions ?? []).some((s) => s.day === today && s.mode !== "review")
    : false;
  const hasReview = reviewableLevels(state).length > 0;
  const reviewedToday = state.reviews.some((r) => r.day === today);

  const quests = [
    level && {
      icon: Mic,
      label: `Practice “${level.title}”`,
      done: practicedLevelToday,
      progress: practicedLevelToday ? 1 : 0,
    },
    { icon: Zap, label: `Earn ${goal} XP`, done: xp >= goal, progress: xp / goal, meta: `${Math.min(xp, goal)}/${goal}` },
    hasReview && {
      icon: Repeat2,
      label: "Daily review of past levels",
      done: reviewedToday,
      progress: reviewedToday ? 1 : 0,
    },
  ].filter(Boolean) as { icon: typeof Mic; label: string; done: boolean; progress: number; meta?: string }[];

  const cta = !level
    ? { href: "/review/session", label: "Daily review", variant: "primary" as const }
    : report?.examUnlocked
      ? { href: `/level/${level.id}/exam`, label: "Take graduation exam", variant: "gold" as const }
      : !practicedLevelToday
        ? { href: `/level/${level.id}/practice`, label: "Start today's lesson", variant: "primary" as const }
        : hasReview && !reviewedToday
          ? { href: "/review/session", label: "Do daily review", variant: "primary" as const }
          : { href: `/level/${level.id}/practice`, label: "Practice more", variant: "good" as const };

  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-black">Daily quests</h2>
        <span className="text-xs font-black uppercase tracking-wide text-muted">
          {quests.filter((q) => q.done).length}/{quests.length} done
        </span>
      </div>
      <ul className="grid gap-4">
        {quests.map((q) => (
          <li key={q.label} className="flex items-center gap-3">
            <span
              className={cx(
                "flex size-10 shrink-0 items-center justify-center rounded-xl",
                q.done ? "bg-good text-white" : "bg-canvas text-ink-soft",
              )}
            >
              {q.done ? <Check className="size-5" strokeWidth={3.5} /> : <q.icon className="size-5" strokeWidth={2.4} />}
            </span>
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex justify-between gap-2">
                <p className={cx("truncate text-sm font-extrabold", q.done && "text-muted line-through")}>{q.label}</p>
                {q.meta && <span className="shrink-0 text-xs font-black text-muted">{q.meta}</span>}
              </div>
              <ProgressBar value={q.progress} className="h-2.5" barClassName={q.done ? "bg-good" : "bg-gold"} />
            </div>
          </li>
        ))}
      </ul>
      <ButtonLink href={cta.href} variant={cta.variant} size="lg" block className="mt-5">
        {cta.variant === "gold" && <GraduationCap className="size-5" />}
        {cta.label}
      </ButtonLink>
    </Card>
  );
}

export function StreakCard({ state }: { state: AppState }) {
  const today = dayKey();
  const streak = liveStreak(state, today);
  const days = lastNDays(7, today);
  const practicedToday = state.streak.lastDay === today;
  return (
    <Card className="p-5">
      <div className="flex items-center gap-4">
        <div
          className={cx(
            "flex size-14 items-center justify-center rounded-2xl",
            practicedToday ? "bg-flame text-white" : "bg-canvas text-muted",
          )}
        >
          <Flame className="size-8" strokeWidth={2.5} />
        </div>
        <div>
          <p className="text-2xl font-black leading-none">
            {streak} day{streak === 1 ? "" : "s"}
          </p>
          <p className="mt-1 text-sm font-bold text-muted">
            {practicedToday
              ? "Streak secured for today!"
              : streak > 0
                ? "Practice today to keep your streak alive."
                : "Complete a lesson to start a streak."}
          </p>
        </div>
      </div>
      <div className="mt-5 grid grid-cols-7 gap-1.5">
        {days.map((d) => {
          const active = (state.days[d]?.sessions ?? 0) > 0;
          const isToday = d === today;
          return (
            <div key={d} className="flex flex-col items-center gap-1.5">
              <span className={cx("text-[11px] font-black uppercase", isToday ? "text-ink" : "text-muted")}>
                {parseDay(d).toLocaleDateString("en-US", { weekday: "narrow" })}
              </span>
              <span
                className={cx(
                  "flex size-8 items-center justify-center rounded-full",
                  active ? "bg-flame text-white" : "bg-canvas",
                  isToday && !active && "ring-2 ring-flame/40",
                )}
              >
                {active && <Flame className="size-4" strokeWidth={3} />}
              </span>
            </div>
          );
        })}
      </div>
      <p className="mt-4 text-xs font-bold text-muted">Best streak: {state.streak.best} days</p>
    </Card>
  );
}
