"use client";

import { Award, Crown, Flame, GraduationCap, Medal, Megaphone, MessageCircle, Mic, Music, Rocket, Sparkles, Target, Zap, type LucideIcon } from "lucide-react";
import type { Badge, Heatmap } from "@accent-quest/core/views";
import { cx } from "./ui";

/** Every day of the last 13 weeks, colored by XP (goal reached = full green). */
export function ActivityHeatmap({ heatmap, today }: { heatmap: Heatmap; today: string }) {
  return (
    <div>
      <div className="overflow-x-auto">
        <div className="grid w-fit grid-flow-col grid-rows-7 gap-1">
          {heatmap.days.map(({ day, xp, future, level }) => (
            <span
              key={day}
              title={future ? undefined : `${day}: ${xp} XP`}
              className={cx(
                "size-4 rounded-[4px] sm:size-[18px]",
                future && "opacity-0",
                level === 0 && "bg-line/70",
                level === 1 && "bg-good/35",
                level === 2 && "bg-good/65",
                level === 3 && "bg-good",
                day === today && "ring-2 ring-ink/30",
              )}
            />
          ))}
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between text-xs font-bold text-muted">
        <span>{heatmap.activeDays} active days</span>
        <span className="flex items-center gap-1">
          Less
          <span className="size-3 rounded-[3px] bg-line/70" />
          <span className="size-3 rounded-[3px] bg-good/35" />
          <span className="size-3 rounded-[3px] bg-good/65" />
          <span className="size-3 rounded-[3px] bg-good" />
          Goal
        </span>
      </div>
    </div>
  );
}

const BADGE_ICONS: Record<string, LucideIcon> = {
  "first-words": Rocket,
  "on-fire": Flame,
  "week-warrior": Medal,
  unstoppable: Award,
  sharpshooter: Target,
  graduate: GraduationCap,
  "xp-1000": Zap,
  "phase-sounds": Mic,
  "phase-signature": Sparkles,
  "phase-rhythm": Music,
  "phase-conversation": MessageCircle,
  "phase-cc-clarity": Target,
  "phase-cc-voice": Megaphone,
  "phase-cc-moments": Crown,
};

/** Achievements: earned ones in gold, the rest greyed out (the same list as the app's). */
export function BadgeGrid({ badges }: { badges: Badge[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {badges.map((b) => {
        const Icon = BADGE_ICONS[b.id] ?? Crown;
        return (
          <li key={b.id} className={cx("flex flex-col items-center gap-2 rounded-2xl border-2 p-4 text-center", b.got ? "border-gold bg-gold-soft" : "border-line bg-canvas opacity-60")}>
            <span className={cx("flex size-12 items-center justify-center rounded-2xl", b.got ? "bg-gold text-ink" : "bg-line text-muted")}>
              <Icon className="size-6" strokeWidth={2.4} />
            </span>
            <span className="text-sm font-black leading-tight">{b.name}</span>
            <span className="text-xs font-bold text-muted">{b.desc}</span>
          </li>
        );
      })}
    </ul>
  );
}
