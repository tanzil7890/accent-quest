"use client";

import { useState } from "react";
import { CalendarCheck, FileText, Stethoscope } from "lucide-react";
import type { AppState } from "@accent-quest/core/types";
import { AppPage } from "@/components/AppShell";
import {
  AreaTable,
  CheckHistory,
  CourseOrder,
  EventsList,
  FocusAreas,
  HardestSounds,
  HearingGrid,
  SectionTitle,
  SpeechMetricsCard,
} from "@/components/plan/PlanParts";
import { ButtonLink, Card } from "@/components/ui";
import { ENGLISH_GOALS, NATIVE_LANGUAGE_BY_ID } from "@accent-quest/core/bank";
import { focusTargets, TARGET_BY_ID } from "@accent-quest/core/targets";
import { packFor } from "@accent-quest/core/packs";
import { REVIEW_DAYS } from "@accent-quest/core/rules";

export default function PlanPage() {
  return <AppPage>{(state) => <PlanView state={state} />}</AppPage>;
}

function PlanView({ state }: { state: AppState }) {
  const [now] = useState(() => Date.now());
  const speech = state.speech;
  const focus = focusTargets(state);
  const language = state.profile?.nativeLanguage ? NATIVE_LANGUAGE_BY_ID[state.profile.nativeLanguage]?.name : null;
  const goal = ENGLISH_GOALS.find((g) => g.id === state.profile?.englishGoal)?.label;
  const latestSpeech = [...state.checks].reverse().find((c) => c.speech)?.speech ?? null;
  const pack = packFor(state.profile?.nativeLanguage);
  const reviewing = Object.entries(state.sounds)
    .filter(([id, m]) => TARGET_BY_ID[id] && m.reviewDue)
    .sort((a, b) => Date.parse(a[1].reviewDue!) - Date.parse(b[1].reviewDue!));

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 px-4 py-8">
      {speech ? (
        <section className="btn3d relative overflow-hidden rounded-[2rem] bg-violet-600 p-6 text-white [--shade:var(--color-violet-800)] sm:p-8">
          <div className="absolute -top-10 -right-10 size-48 rounded-full bg-white/10" />
          <p className="relative text-xs font-black uppercase tracking-widest text-white/80">Your speech profile</p>
          <h1 className="relative mt-1 text-3xl font-black">My plan</h1>
          <p className="relative mt-2 text-sm font-bold text-white/90">
            Check-up on{" "}
            {new Date(speech.profile.at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })} ·
            starting score {speech.profile.overall}
            {language ? ` · ${language} speaker` : ""}
            {goal ? ` · ${goal}` : ""}
          </p>
          <div className="relative mt-5 flex flex-wrap gap-3">
            <ButtonLink href="/checkup/weekly" variant="white" size="md">
              <CalendarCheck className="size-5" /> Weekly check-up
            </ButtonLink>
            <ButtonLink href="/checkup/full" variant="white" size="md">
              <Stethoscope className="size-5" /> Full check-up
            </ButtonLink>
            <ButtonLink href="/report" variant="white" size="md">
              <FileText className="size-5" /> Weekly report
            </ButtonLink>
          </div>
          <p className="relative mt-2 text-xs font-semibold text-white/80">
            Weekly: 3 minutes, adjusts your plan. Full: every 3–4 weeks, rebuilds it.
          </p>
        </section>
      ) : (
        <Card className="flex flex-col items-start gap-4 border-violet-200 bg-violet-50 p-6 sm:p-8">
          <span className="flex size-14 items-center justify-center rounded-2xl bg-violet-600 text-white">
            <Stethoscope className="size-7" />
          </span>
          <div>
            <h1 className="text-2xl font-black">Personalize your course</h1>
            <p className="mt-1 font-semibold text-ink-soft">
              A 6-minute check-up finds the sounds that matter most for you, skips what you already do well, and keeps
              your weak spots in every lesson until they&apos;re fixed.
            </p>
          </div>
          <ButtonLink href="/checkup" size="lg">
            Take the check-up
          </ButtonLink>
        </Card>
      )}

      {speech?.profile.summary && (
        <p className="rounded-3xl bg-violet-50 p-5 text-base font-semibold leading-relaxed text-violet-900">{speech.profile.summary}</p>
      )}

      {pack && (
        <section className="rounded-3xl border-2 border-sky-200 bg-sky-50 p-5">
          <h2 className="font-black text-sky-900">Tuned for {pack.name}</h2>
          <p className="mt-1 text-sm font-semibold text-sky-900/90">{pack.intro}</p>
          {focus.filter((t) => pack.notes[t.id]).length > 0 && (
            <ul className="mt-3 grid gap-2">
              {focus
                .filter((t) => pack.notes[t.id])
                .map((t) => (
                  <li key={t.id} className="rounded-2xl bg-white/70 px-4 py-3 text-sm font-semibold text-ink-soft">
                    <span className="font-black text-ink">{t.name}: </span>
                    {pack.notes[t.id]}
                  </li>
                ))}
            </ul>
          )}
        </section>
      )}

      <section>
        <SectionTitle sub="These come up in every lesson, with fresh words each time, until they reach 80. If one stops improving, we change how we teach it.">
          Your focus areas
        </SectionTitle>
        <FocusAreas state={state} targets={focus} />
      </section>

      {reviewing.length > 0 && (
        <section>
          <SectionTitle sub={`Sounds you've fixed get a quick check after ${REVIEW_DAYS.slice(0, 4).join(", ")} days, so they stay fixed.`}>
            Spaced review
          </SectionTitle>
          <ul className="grid gap-2">
            {reviewing.map(([id, m]) => {
              const days = Math.ceil((Date.parse(m.reviewDue!) - now) / 86_400_000);
              return (
                <li key={id} className="flex items-center gap-3 rounded-2xl bg-good-soft/60 px-4 py-3">
                  <span className="min-w-0 flex-1 text-sm font-black">{TARGET_BY_ID[id].name}</span>
                  <span className="text-xs font-bold text-good-dark">
                    {days <= 0 ? "Review due now" : `Next check in ${days} day${days === 1 ? "" : "s"}`}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {state.checks.length >= 2 && (
        <section>
          <SectionTitle sub="Overall score at each check-up (big dots: quick and full, small dots: weekly).">Check-ups over time</SectionTitle>
          <CheckHistory checks={state.checks} />
        </section>
      )}

      <section>
        <SectionTitle sub="Every change, with the reason.">Why your plan changed</SectionTitle>
        <EventsList events={state.events} />
      </section>

      <section>
        <SectionTitle sub="Updated after every lesson. The thin line marks your check-up score. Stages go New → Learning → Improving → Stable → In real speech → Mastered.">
          All sound areas
        </SectionTitle>
        <AreaTable state={state} />
      </section>

      {latestSpeech && (
        <section>
          <SectionTitle sub="From your latest conversation answers.">How you speak freely</SectionTitle>
          <SpeechMetricsCard metrics={latestSpeech} />
        </section>
      )}

      {speech?.profile.hearing && (
        <section>
          <SectionTitle sub="From your full check-up's hearing test.">Hearing vs. saying</SectionTitle>
          <HearingGrid profile={speech.profile} />
        </section>
      )}

      {speech && speech.profile.sounds.length > 0 && (
        <section>
          <SectionTitle sub="The individual sounds that scored lowest in your check-up.">Sounds to watch</SectionTitle>
          <HardestSounds sounds={speech.profile.sounds} />
        </section>
      )}

      <section>
        <SectionTitle sub={speech ? "Ordered for you, phase by phase." : "The standard order. Take the check-up to personalize it."}>
          Your course
        </SectionTitle>
        <CourseOrder state={state} />
      </section>
    </div>
  );
}
