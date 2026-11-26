"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AudioWaveform, BookOpen, ChevronRight, Drama, Lock, MessageSquareQuote, Phone, Repeat2, Sparkles, Stethoscope, Zap, type LucideIcon } from "lucide-react";
import type { AppState, Track } from "@accent-quest/core/types";
import type { PracticeItem, PracticeView } from "@accent-quest/core/views";
import { AppPage } from "@/components/AppShell";
import { Chip, PageHeader, Page, PillTabs, Section, tone } from "@/components/kit";
import { PipSays } from "@/components/Pip";
import { cx, Skeleton } from "@/components/ui";
import { hrefFor, useScreen } from "@/lib/screens";

/*
 * Practice: everything to practise besides the level trail (GET /v1/practice, the same screen as
 * the iPhone app's Practice tab): what's due now, every day (daily review and the phrases saved
 * from calls), mistakes from calls, then each course's boosters, check-ups, stories and
 * role-plays (each also a live call with Pip).
 */

export default function PracticePage() {
  return <AppPage>{(state) => <PracticeScreen state={state} />}</AppPage>;
}

function PracticeScreen({ state }: { state: AppState }) {
  const { data: practice } = useScreen<PracticeView>("/practice");
  const main = state.profile?.mainTrack ?? "accent";
  const [track, setTrack] = useState<Track>(main);
  if (!practice) return <Skeleton />;
  const course = practice.courses.find((c) => c.track === track) ?? practice.courses[0];
  const several = practice.courses.length > 1;

  return (
    <Page>
      <PageHeader title="Practice" sub="Everything to practise, most important first." />

      {practice.recommended.length ? (
        <Section title="Recommended for you" sub="Due now, most important first.">
          {practice.recommended.map((item) => (
            <Row key={item.id} item={item} prominent showCourse={several} />
          ))}
        </Section>
      ) : (
        <PipSays text="You're all caught up! Pick anything below for extra practice." mood="excited" />
      )}

      <Section title="Every day">
        {practice.everyday.map((item) => (
          <Row key={item.id} item={item} />
        ))}
      </Section>

      {practice.fromCalls && (
        <Section title={practice.fromCalls.title} sub={practice.fromCalls.sub}>
          {practice.fromCalls.items.map((item) => (
            <Row key={item.id} item={item} />
          ))}
        </Section>
      )}

      {several && (
        <PillTabs
          label="Course"
          value={course.track}
          onChange={setTrack}
          options={practice.courses.map((c) => ({ id: c.track, label: `${c.emoji} ${c.name}` }))}
        />
      )}
      {course?.sections.map((section) => (
        <Section key={section.id} title={section.title} sub={section.sub}>
          {section.items.map((item) => (
            <Row key={item.id} item={item} />
          ))}
        </Section>
      ))}
    </Page>
  );
}

const ICONS: Record<PracticeItem["icon"], { icon: LucideIcon; tile: string; border: string }> = {
  review: { icon: Repeat2, tile: "bg-good", border: "border-good/40" },
  booster: { icon: Zap, tile: "bg-flame", border: "border-flame/40" },
  story: { icon: BookOpen, tile: "bg-sky", border: "border-sky/40" },
  roleplay: { icon: Drama, tile: "bg-flame", border: "border-flame/40" },
  checkup: { icon: Stethoscope, tile: "bg-violet", border: "border-violet/40" },
  speaking: { icon: AudioWaveform, tile: "bg-violet", border: "border-violet/40" },
  phrases: { icon: MessageSquareQuote, tile: "bg-good", border: "border-good/40" },
  call: { icon: Phone, tile: "bg-violet", border: "border-violet/40" },
};

/** Where an item leads (a call about a mistake is today's call with Pip). */
function hrefOf(item: PracticeItem): string {
  return hrefFor(item.action);
}

/**
 * One way to practise: icon, title, detail; "Due" when recommended, a lock when it can't start
 * yet. A role-play that's also a live call offers both.
 */
function Row({ item, prominent, showCourse }: { item: PracticeItem; prominent?: boolean; showCourse?: boolean }) {
  const router = useRouter();
  const style = ICONS[item.icon] ?? { icon: Sparkles, tile: "bg-brand", border: "border-brand/40" };
  const Icon = style.icon;
  const locked = item.locked !== null;
  const body = (
    <>
      <span className={cx("flex size-11 shrink-0 items-center justify-center rounded-xl text-white shadow-[0_3px_0_rgba(0,0,0,0.12)]", locked ? "bg-muted/60" : style.tile)}>
        <Icon className="size-5" strokeWidth={2.5} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className={cx("font-black", locked ? "text-muted" : "text-ink")}>{item.title}</span>
          {showCourse && item.track && <Chip tone={item.track === "confident" ? "flame" : "brand"}>{item.track === "confident" ? "C&C" : "Accent"}</Chip>}
        </span>
        <span className="block text-sm font-semibold text-muted">{item.locked ?? item.detail}</span>
        {item.quote && !prominent && <span className="mt-0.5 block truncate text-xs italic text-muted">“{item.quote}”</span>}
      </span>
      {item.score !== null && <span className={cx("text-lg font-black tabular-nums", tone(item.score).text)}>{item.score}</span>}
      {locked ? (
        <Lock className="size-4 shrink-0 text-muted" />
      ) : item.due ? (
        <span className="shrink-0 rounded-full bg-flame px-2.5 py-1 text-[11px] font-black text-white">DUE</span>
      ) : (
        !item.call && <ChevronRight className="size-4 shrink-0 text-muted" />
      )}
    </>
  );
  const cls = cx(
    "btn3d flex w-full items-center gap-3 rounded-3xl border-2 p-3.5 text-left [--shade:var(--color-line)]",
    prominent ? cx("bg-white", style.border) : "border-line bg-white",
    locked && "opacity-80",
  );

  if (locked) {
    return (
      <div className={cls} title={item.locked ?? undefined}>
        {body}
      </div>
    );
  }
  if (item.call) {
    // The same situation two ways: a live call with Pip, or five quick scripted turns.
    return (
      <div className={cx(cls, "flex-col items-stretch sm:flex-row sm:items-center")}>
        <span className="flex min-w-0 flex-1 items-center gap-3">{body}</span>
        <span className="flex shrink-0 gap-2">
          <button
            onClick={() => router.push(`/tutor/call?topic=${encodeURIComponent(item.call!)}&title=${encodeURIComponent(item.title)}`)}
            className="btn3d flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-violet px-3 py-2 text-xs font-black uppercase tracking-wide text-white [--shade:var(--color-violet-dark)]"
          >
            <Phone className="size-4" /> Live call
          </button>
          <Link
            href={hrefOf(item)}
            className="btn3d flex flex-1 items-center justify-center gap-1.5 rounded-xl border-2 border-line bg-white px-3 py-2 text-xs font-black uppercase tracking-wide text-ink-soft [--shade:var(--color-line)]"
          >
            5 turns
          </Link>
        </span>
      </div>
    );
  }
  return (
    <Link href={hrefOf(item)} className={cls}>
      {body}
    </Link>
  );
}
