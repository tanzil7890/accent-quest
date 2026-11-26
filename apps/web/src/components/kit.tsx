"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, AudioWaveform, BookA, ChevronRight, ListChecks, Target, Wind, type LucideIcon } from "lucide-react";
import type { SkillRow, TutorHomeView } from "@accent-quest/core/tutor-views";
import { Card, cx, ProgressBar } from "./ui";

/*
 * The building blocks every screen uses, matching the iPhone app's (Theme.swift and the shared
 * views), so the website and the app look like one product: the same cards, tabs, chips, score
 * colors, skill lines and suggestion cards.
 */

/** Score colors, as in the app: 85+ good, 70+ getting there, below that needs work. */
export function tone(score: number | null | undefined): { text: string; bg: string; bar: string; soft: string } {
  if (score === null || score === undefined) return { text: "text-muted", bg: "bg-line", bar: "bg-line", soft: "bg-canvas" };
  if (score >= 85) return { text: "text-good-dark", bg: "bg-good", bar: "bg-good", soft: "bg-good-soft" };
  if (score >= 70) return { text: "text-gold-dark", bg: "bg-gold", bar: "bg-gold", soft: "bg-gold-soft" };
  return { text: "text-bad", bg: "bg-bad", bar: "bg-bad", soft: "bg-bad-soft" };
}

/** A page's title row (with something on the right, like a settings button). */
export function PageHeader({ title, sub, right }: { title: string; sub?: string; right?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-3xl font-black tracking-tight">{title}</h1>
        {sub && <p className="mt-1 font-semibold text-muted">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

/** A titled group on a page. */
export function Section({ title, sub, children, right }: { title: string; sub?: string | null; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-black">{title}</h2>
          {sub && <p className="text-sm font-semibold text-muted">{sub}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

/** Segmented tabs (sections of a screen, a course picker): the chosen one is filled. */
export function PillTabs<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: { id: T; label: ReactNode; dot?: boolean }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={cx("flex gap-1 rounded-full border-2 border-line bg-white p-1", className)}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.id)}
            className={cx(
              "relative flex-1 whitespace-nowrap rounded-full px-3 py-2 text-sm font-black transition",
              on ? "bg-brand text-white shadow-sm" : "text-muted hover:text-ink",
            )}
          >
            {o.label}
            {o.dot && !on && <span className="absolute top-1.5 right-3 size-2 rounded-full bg-bad" />}
          </button>
        );
      })}
    </div>
  );
}

const CHIP_TONES = {
  good: "bg-good-soft text-good-dark",
  gold: "bg-gold-soft text-gold-dark",
  bad: "bg-bad-soft text-bad-dark",
  brand: "bg-brand-soft text-brand-dark",
  violet: "bg-violet-soft text-violet-dark",
  sky: "bg-sky-soft text-sky-dark",
  flame: "bg-flame-soft text-flame-dark",
  muted: "bg-canvas text-muted",
} as const;

export type ChipTone = keyof typeof CHIP_TONES;

export function Chip({ children, tone: t = "muted", className }: { children: ReactNode; tone?: ChipTone; className?: string }) {
  return <span className={cx("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-black", CHIP_TONES[t], className)}>{children}</span>;
}

/** A score in a colored circle. */
export function ScoreBadge({ score, size = 48 }: { score: number; size?: number }) {
  return (
    <span
      className={cx("flex shrink-0 items-center justify-center rounded-full font-black text-white", tone(score).bg)}
      style={{ width: size, height: size, fontSize: size * 0.36 }}
    >
      {Math.round(score)}
    </span>
  );
}

const SKILL_ICONS: Record<string, LucideIcon> = {
  pronunciation: AudioWaveform,
  fluency: Wind,
  grammar: ListChecks,
  vocabulary: BookA,
  confidence: Target,
};

/** One skill: icon, name, change since last time, score and a bar. */
export function SkillLine({ skill, detail }: { skill: Pick<SkillRow, "id" | "name" | "score" | "change">; detail?: string | null }) {
  const Icon = SKILL_ICONS[skill.id] ?? Target;
  const t = tone(skill.score);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <Icon className={cx("size-5 shrink-0", t.text)} strokeWidth={2.4} />
        <span className="flex-1 font-black">{skill.name}</span>
        {!!skill.change && (
          <span className={cx("flex items-center text-xs font-black", skill.change > 0 ? "text-good-dark" : "text-bad")}>
            {skill.change > 0 ? <ArrowUp className="size-3.5" /> : <ArrowDown className="size-3.5" />}
            {skill.change > 0 ? "+" : ""}
            {skill.change}
          </span>
        )}
        <span className="w-8 text-right text-lg font-black tabular-nums">{skill.score ?? "–"}</span>
      </div>
      <ProgressBar value={(skill.score ?? 0) / 100} className="h-2.5" barClassName={t.bar} />
      {detail && <p className="text-xs font-semibold text-muted">{detail}</p>}
    </div>
  );
}

const TINTS = {
  brand: { tile: "bg-brand", border: "border-brand/30", text: "text-brand" },
  violet: { tile: "bg-violet", border: "border-violet/30", text: "text-violet" },
  good: { tile: "bg-good", border: "border-good/30", text: "text-good-dark" },
  flame: { tile: "bg-flame", border: "border-flame/30", text: "text-flame" },
  sky: { tile: "bg-sky", border: "border-sky/30", text: "text-sky-dark" },
  gold: { tile: "bg-gold", border: "border-gold/40", text: "text-gold-dark" },
} as const;

export type Tint = keyof typeof TINTS;

/** A suggestion to tap: colored icon tile, title, one line, chevron. */
export function SuggestionCard({
  title,
  text,
  icon: Icon,
  tint = "brand",
  href,
  onClick,
}: {
  title: string;
  text: string;
  icon: LucideIcon;
  tint?: Tint;
  href?: string;
  onClick?: () => void;
}) {
  const t = TINTS[tint];
  const body = (
    <>
      <span className={cx("flex size-12 shrink-0 items-center justify-center rounded-2xl text-white", t.tile)}>
        <Icon className="size-6" strokeWidth={2.5} />
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block font-black text-ink">{title}</span>
        <span className="block text-sm font-semibold text-muted">{text}</span>
      </span>
      <ChevronRight className={cx("size-5 shrink-0", t.text)} />
    </>
  );
  const cls = cx("btn3d flex w-full items-center gap-3 rounded-3xl border-2 bg-white p-4 [--shade:var(--color-line)]", t.border);
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {body}
    </button>
  );
}

/** A row in a list of links: icon tile, title, detail, chevron. */
export function RowLink({ href, icon: Icon, tint = "brand", title, detail }: { href: string; icon: LucideIcon; tint?: Tint; title: string; detail: string }) {
  return (
    <Link href={href} className="flex items-center gap-3 p-3 transition hover:bg-canvas">
      <span className={cx("flex size-9 shrink-0 items-center justify-center rounded-xl text-white", TINTS[tint].tile)}>
        <Icon className="size-5" strokeWidth={2.4} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-black text-ink">{title}</span>
        <span className="block text-sm font-semibold text-muted">{detail}</span>
      </span>
      <ChevronRight className="size-4 text-muted" />
    </Link>
  );
}

type Level = NonNullable<TutorHomeView["level"]>;

/** The speaking level (from the last calls), how far to the next one, and the five skills. */
export function LevelCard({ level, skills }: { level: Level; skills: SkillRow[] }) {
  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex items-center gap-4">
        <span className="flex size-16 shrink-0 items-center justify-center rounded-full bg-brand text-2xl font-black text-white shadow-[0_3px_0_var(--color-brand-dark)]">
          {level.id}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xl font-black">{level.name}</p>
          <p className="text-sm font-bold text-muted">
            Speaking level · {level.overall}/100 · last {level.calls} call{level.calls === 1 ? "" : "s"}
          </p>
          {level.next && (
            <>
              <ProgressBar value={level.progress} className="mt-2 h-2.5" barClassName="bg-brand" />
              <p className="mt-1 text-xs font-bold text-muted">
                {level.weeks !== null ? `About ${level.weeks} week${level.weeks === 1 ? "" : "s"} to ${level.next.id} with 3 calls a week` : `Next: ${level.next.id} ${level.next.name}`}
              </p>
            </>
          )}
        </div>
      </div>
      <div className="flex flex-col gap-3">
        {skills.map((s) => (
          <SkillLine key={s.id} skill={s} />
        ))}
      </div>
      <p className="text-xs font-semibold text-muted">Skills from your latest call; arrows show the change since the call before.</p>
    </Card>
  );
}

/** A soft, centered message for an empty area. */
export function EmptyHint({ children }: { children: ReactNode }) {
  return <p className="rounded-2xl border-2 border-dashed border-line p-5 text-center text-sm font-semibold text-muted">{children}</p>;
}

/** A page's centered content column. */
export function Page({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return <div className={cx("mx-auto flex flex-col gap-6 px-4 py-6 sm:py-8", wide ? "max-w-5xl" : "max-w-3xl")}>{children}</div>;
}

/** "← Tutor": back to the page this one opened from. */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 self-start text-sm font-extrabold text-muted hover:text-ink">
      <ArrowLeft className="size-4" /> {children}
    </Link>
  );
}
