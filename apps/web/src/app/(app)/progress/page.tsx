"use client";

import { useState } from "react";
import Link from "next/link";
import { FileText, Flag, Map as MapIcon, Phone } from "lucide-react";
import type { AppState } from "@accent-quest/core/types";
import type { ProgressView } from "@accent-quest/core/views";
import { AppPage } from "@/components/AppShell";
import { LevelCard, Page, PageHeader, RowLink, Section, SuggestionCard, tone } from "@/components/kit";
import { LineChart } from "@/components/LineChart";
import { Card, cx, ProgressBar, Skeleton } from "@/components/ui";
import { useScreen } from "@/lib/screens";
import { callHref } from "@/components/tutor/parts";

/*
 * Progress: am I improving? (GET /v1/progress, the same screen as the iPhone app's Progress tab.)
 * The speaking level and skills from calls with Pip, every sound and speaking area measured from
 * all practice (lessons, check-ups, boosters and calls), each course's levels and lesson scores,
 * then the weekly report, the plan and every call. Totals and badges are in Profile.
 */

export default function ProgressPage() {
  return <AppPage>{(state) => <Progress state={state} />}</AppPage>;
}

const dayLabel = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

function Progress({ state }: { state: AppState }) {
  const { data: p, error } = useScreen<ProgressView>("/progress");
  const hasAccent = (state.profile?.tracks ?? ["accent"]).includes("accent");
  if (!p) return error ? <Page><p className="rounded-2xl bg-bad-soft p-3 text-sm font-bold text-bad">{error}</p></Page> : <Skeleton />;
  const speaking = p.speaking;

  return (
    <Page wide>
      <PageHeader title="Progress" sub="Am I improving? Everything you practise, in one place." />
      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <div className="flex flex-col gap-6">
          {speaking &&
            (speaking.level ? (
              <Section title="Speaking level" sub={`From your calls with ${speaking.tutor}.`}>
                <LevelCard level={speaking.level} skills={speaking.skills} />
                {speaking.history.length > 1 && (
                  <Card className="p-5">
                    <p className="font-black">Your level over time</p>
                    <p className="mb-3 text-xs font-semibold text-muted">After each of your last {speaking.history.length} calls.</p>
                    <LineChart
                      values={speaking.history.map((h) => h.overall)}
                      labels={[dayLabel(speaking.history[0].day), dayLabel(speaking.history.at(-1)!.day)]}
                      color="var(--color-violet)"
                      label="Speaking level after each call"
                    />
                  </Card>
                )}
              </Section>
            ) : (
              <SuggestionCard
                title="Get your speaking level"
                text={`A 5-minute call with ${speaking.tutor} gives you a level and scores five skills: pronunciation, fluency, grammar, vocabulary and confidence.`}
                icon={Phone}
                tint="violet"
                href={callHref("daily", `Chat with ${speaking.tutor}`)}
              />
            ))}
          <Sounds sounds={p.sounds} hasPlan={hasAccent} />
        </div>

        <div className="flex flex-col gap-6">
          <Section title="Your courses">
            {p.courses.map((c) => (
              <CourseSummary key={c.track} course={c} />
            ))}
          </Section>
          <Section title="More">
            <div className="divide-y-2 divide-line overflow-hidden rounded-3xl border-2 border-line bg-white">
              <RowLink href="/report" icon={FileText} tint="brand" title="Weekly report" detail="Your wins, this week vs. last, and what's next" />
              {hasAccent && <RowLink href="/plan" icon={MapIcon} tint="violet" title="My plan" detail="Focus sounds, every sound area, and why your course is in this order" />}
              {speaking && <RowLink href="/tutor/calls" icon={Phone} tint="good" title={`Calls with ${speaking.tutor}`} detail="Every call and its report" />}
            </div>
          </Section>
        </div>
      </div>
    </Page>
  );
}

/** Every sound and speaking area measured so far: focus first, then weakest first. */
function Sounds({ sounds, hasPlan }: { sounds: ProgressView["sounds"]; hasPlan: boolean }) {
  const [all, setAll] = useState(false);
  const measured = sounds.filter((s) => s.score !== null);
  const waiting = sounds.length - measured.length;
  const shown = all ? measured : measured.slice(0, 6);
  return (
    <Section title="Your sounds and speaking" sub="From everything you do: lessons, check-ups, boosters and calls.">
      <Card className="flex flex-col gap-4 p-5">
        {!measured.length && <p className="text-sm font-semibold text-muted">Your sounds show up after a check-up, a few lessons or a couple of calls.</p>}
        {shown.map((s) => (
          <div key={s.id} className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <span className="font-black">{s.name}</span>
              {s.focus && <span className="rounded-full bg-violet-soft px-2 py-0.5 text-[10px] font-black tracking-wide text-violet">FOCUS</span>}
              {s.track === "confident" && <span className="rounded-full bg-flame-soft px-2 py-0.5 text-[10px] font-black tracking-wide text-flame-dark">C&amp;C</span>}
              <span className="flex-1" />
              <span className="text-xs font-bold text-muted">{s.status.label}</span>
              <span className={cx("w-8 text-right font-black tabular-nums", tone(s.score).text)}>{s.score}</span>
            </div>
            <ProgressBar value={(s.score ?? 0) / 100} className="h-2" barClassName={tone(s.score).bar} />
            <p className="text-xs font-semibold text-muted">like {s.example}</p>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-3 text-sm font-black">
          {measured.length > 6 && (
            <button type="button" onClick={() => setAll(!all)} className="text-brand">
              {all ? "Show fewer" : `Show all ${measured.length}`}
            </button>
          )}
          <span className="flex-1" />
          {hasPlan && (
            <Link href="/plan" className="text-violet">
              Why these? See my plan
            </Link>
          )}
        </div>
        {waiting > 0 && <p className="text-xs font-semibold text-muted">{waiting} more not measured yet.</p>}
      </Card>
    </Section>
  );
}

/** One course: levels graduated, what's next, first lessons vs. the latest, and recent scores. */
function CourseSummary({ course }: { course: ProgressView["courses"][number] }) {
  const accent = course.track === "accent";
  const color = accent ? "var(--color-brand)" : "var(--color-flame)";
  const share = course.total ? course.graduated / course.total : 0;
  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex items-center gap-4">
        <div
          className="relative flex size-20 shrink-0 items-center justify-center rounded-full"
          style={{ background: `conic-gradient(${share >= 1 ? "var(--color-gold)" : color} ${share * 360}deg, var(--color-line) 0)` }}
        >
          <div className="flex size-[66px] flex-col items-center justify-center rounded-full bg-white">
            <span className="text-2xl font-black leading-none">{course.graduated}</span>
            <span className="text-[10px] font-black text-muted">of {course.total}</span>
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-lg font-black">{course.name}</p>
          <p className="text-xs font-bold text-muted">levels graduated</p>
          {course.next && (
            <Link href={`/level/${course.next.id}`} className={cx("mt-1 flex items-center gap-1 text-sm font-bold hover:underline", accent ? "text-brand" : "text-flame-dark")}>
              <Flag className="size-3.5" /> Next: {course.next.title}
            </Link>
          )}
        </div>
      </div>
      {course.improvement && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-canvas px-4 py-3">
          <p className="text-sm font-semibold">
            First 5 lessons {course.improvement.first}% → last 5 {course.improvement.last}%
          </p>
          <span className={cx("text-lg font-black", course.improvement.change >= 0 ? "text-good-dark" : "text-bad")}>
            {course.improvement.change >= 0 ? "+" : ""}
            {course.improvement.change}
          </span>
        </div>
      )}
      {course.recent.length > 1 ? (
        <div>
          <LineChart values={course.recent} color={color} height={120} label={`${course.name}: your last ${course.recent.length} lesson scores`} />
          <p className="text-xs font-semibold text-muted">Your last {course.recent.length} lesson scores.</p>
        </div>
      ) : (
        course.graduated === 0 && !course.recent.length && <p className="text-xs font-semibold text-muted">Your lesson scores appear here after your first lesson.</p>
      )}
    </Card>
  );
}
