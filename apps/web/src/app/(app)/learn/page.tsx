"use client";

import { AppPage } from "@/components/AppShell";
import { DailyQuests, StreakCard } from "@/components/DailyPanel";
import { LevelPath } from "@/components/LevelPath";
import { levelsOf } from "@accent-quest/core/curriculum";
import { graduatedLevels } from "@accent-quest/core/mastery";
import { ButtonLink, cx, ProgressBar } from "@/components/ui";
import { ArrowRight, MessagesSquare, Stethoscope } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { nextSteps } from "@accent-quest/core/report";
import { useOrganization } from "@clerk/nextjs";
import { SharingCard } from "@/components/team/SharingCard";
import { SpeakingProfile } from "@/components/confident/SpeakingResult";
import { TRACKS } from "@accent-quest/core/confident";
import type { AppState, Track } from "@accent-quest/core/types";

/** Asks once whether to share progress with the learner's company workspace. */
function CompanyPrompt({ state }: { state: AppState }) {
  const { organization } = useOrganization();
  if (!organization || state.profile?.orgSharing) return null;
  return <SharingCard orgName={organization.name} sharing={null} />;
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export default function LearnPage() {
  return <AppPage>{(state) => <LearnView state={state} />}</AppPage>;
}

/** Which course to show: ?track=… (links from results), else the learner's main course. */
function initialTrack(state: AppState): Track {
  const tracks = state.profile?.tracks ?? ["accent"];
  const asked = (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("track")) as Track | null;
  if (asked && tracks.includes(asked)) return asked;
  return state.profile?.mainTrack ?? tracks[0];
}

function TrackTabs({ tracks, track, onChange }: { tracks: Track[]; track: Track; onChange: (t: Track) => void }) {
  if (tracks.length < 2) return null;
  return (
    <div role="tablist" aria-label="Course" className="grid grid-cols-2 gap-1 rounded-2xl bg-canvas p-1">
      {TRACKS.filter((t) => tracks.includes(t.id)).map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={track === t.id}
          onClick={() => onChange(t.id)}
          className={cx(
            "rounded-xl px-3 py-2 text-sm font-black transition",
            track === t.id ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink",
          )}
        >
          {t.emoji} {t.name}
        </button>
      ))}
    </div>
  );
}

function LearnView({ state }: { state: AppState }) {
  const tracks = state.profile?.tracks ?? ["accent"];
  const [track, setTrack] = useState<Track>(() => initialTrack(state));
  const choose = (t: Track) => {
    setTrack(t);
    window.history.replaceState(null, "", `/learn?track=${t}`);
  };
  const levels = levelsOf(track);
  const done = graduatedLevels(state, track).length;
  const confident = track === "confident";
  const measured = state.checks.some((c) => c.kind === "speaking");
  return (
    <div className="mx-auto grid max-w-5xl gap-8 px-4 py-8 lg:grid-cols-[1fr_340px]">
      <div className="order-2 lg:order-1">
        <LevelPath state={state} track={track} />
      </div>
      <aside className="order-1 flex flex-col gap-5 lg:sticky lg:top-24 lg:order-2 lg:self-start">
        <TrackTabs tracks={tracks} track={track} onChange={choose} />
        <div>
          <p className="text-sm font-extrabold text-muted">
            {greeting()}
            {state.profile?.name ? `, ${state.profile.name}` : ""} 👋
          </p>
          <h1 className="text-2xl font-black">{confident ? "Clear & Confident" : "American English"}</h1>
          <div className="mt-3 flex items-center gap-3">
            <ProgressBar value={done / levels.length} className="h-3 flex-1" barClassName="bg-gold" />
            <span className="text-xs font-black text-muted">
              {done}/{levels.length} levels
            </span>
          </div>
        </div>
        {!confident && !state.speech && (
          <div className="rounded-3xl border-2 border-violet-200 bg-violet-50 p-4">
            <p className="flex items-center gap-2 font-black text-violet-800">
              <Stethoscope className="size-5" /> Personalize your course
            </p>
            <p className="mt-1 text-sm font-semibold text-ink-soft">
              A 6-minute check-up orders your levels around what you need, lets you skip what you already do well,
              and keeps your weak sounds in every lesson.
            </p>
            <ButtonLink href="/checkup" size="sm" className="mt-3">
              Take the check-up
            </ButtonLink>
          </div>
        )}
        <CompanyPrompt state={state} />
        {nextSteps(state, new Date(), track).map((step) => (
          <Link
            key={step.href}
            href={step.href}
            className={cx(
              "flex items-start gap-3 rounded-3xl border-2 p-4 transition hover:brightness-[0.98]",
              step.tone === "flame" && "border-flame/30 bg-flame/5",
              step.tone === "violet" && "border-violet-200 bg-violet-50",
              step.tone === "brand" && "border-brand/20 bg-brand-soft",
            )}
          >
            <span className="min-w-0 flex-1">
              <span className="block font-black">{step.title}</span>
              <span className="block text-sm font-semibold text-ink-soft">{step.body}</span>
            </span>
            <ArrowRight className="mt-1 size-5 shrink-0 text-muted" />
          </Link>
        ))}
        {confident && measured && (
          <section className="rounded-3xl border-2 border-line p-4">
            <h2 className="mb-3 text-sm font-black uppercase tracking-wide text-muted">Your speaking</h2>
            <SpeakingProfile state={state} compact />
          </section>
        )}
        {confident && (
          <Link
            href="/roleplay?track=confident"
            className="flex items-start gap-3 rounded-3xl border-2 border-brand/20 bg-brand-soft p-4 transition hover:brightness-[0.98]"
          >
            <MessagesSquare className="mt-0.5 size-5 shrink-0 text-brand" />
            <span className="min-w-0 flex-1">
              <span className="block font-black">Leadership role-plays</span>
              <span className="block text-sm font-semibold text-ink-soft">Pitch an investor, give bad news, defend your price — out loud.</span>
            </span>
            <ArrowRight className="mt-1 size-5 shrink-0 text-muted" />
          </Link>
        )}
        <DailyQuests state={state} track={track} />
        <StreakCard state={state} />
      </aside>
    </div>
  );
}
