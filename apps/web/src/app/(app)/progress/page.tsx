"use client";

import {
  Award,
  Crown,
  Flame,
  GraduationCap,
  Medal,
  Megaphone,
  MessageCircle,
  Mic,
  Music,
  Rocket,
  Sparkles,
  Target,
  Zap,
} from "lucide-react";
import type { AppState, SessionRecord, Track } from "@accent-quest/core/types";
import { AppPage } from "@/components/AppShell";
import { ScoreChart } from "@/components/ScoreChart";
import { SkillBars, skillStats } from "@/components/SkillBars";
import { ButtonLink, Card, cx, ProgressBar } from "@/components/ui";
import { levelsOf, phasesOf } from "@accent-quest/core/curriculum";
import { currentLevel, enabledTracks, graduatedLevels } from "@accent-quest/core/mastery";
import { TRACK_NAME } from "@accent-quest/core/confident";
import { liveStreak } from "@/lib/store";
import { addDays, dayKey, parseDay } from "@accent-quest/core/dates";

export default function ProgressPage() {
  return (
    <AppPage>
      {(state) => {
        // Every course the learner takes, counted separately and together.
        const tracks = enabledTracks(state);
        const levels = tracks.flatMap(levelsOf);
        const all = Object.values(state.levels)
          .flatMap((lp) => lp.sessions)
          .concat(state.reviews)
          .sort((a, b) => a.at.localeCompare(b.at));
        const practice = all.filter((s) => s.mode !== "exam").slice(-30);
        const graduated = tracks.reduce((a, t) => a + graduatedLevels(state, t).length, 0);

        return (
          <div className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-8">
            <h1 className="text-3xl font-black">Your progress</h1>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat icon={<Flame className="size-5" />} color="text-flame" label="Day streak" value={liveStreak(state)} />
              <Stat icon={<Zap className="size-5" />} color="text-gold-dark" label="Total XP" value={state.xp} />
              <Stat icon={<Crown className="size-5" />} color="text-gold-dark" label="Levels graduated" value={`${graduated}/${levels.length}`} />
              <Stat icon={<Mic className="size-5" />} color="text-brand" label="Sessions" value={all.length} />
            </div>

            {tracks.length > 1 && (
              <div className="grid gap-3 sm:grid-cols-2">
                {tracks.map((t) => (
                  <CourseCard key={t} state={state} track={t} />
                ))}
              </div>
            )}

            {tracks.map((t) => (
              <Improvement key={t} state={state} track={t} named={tracks.length > 1} />
            ))}

            <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
              <Card className="p-5">
                <h2 className="mb-3 text-lg font-black">Recent scores</h2>
                <ScoreChart sessions={practice} />
              </Card>
              <Card className="p-5">
                <h2 className="mb-3 text-lg font-black">Activity</h2>
                <Heatmap state={state} />
              </Card>
            </div>

            <Card className="p-5">
              <h2 className="mb-1 text-lg font-black">Skills</h2>
              <p className="mb-4 text-sm font-semibold text-muted">Average of your last 10 attempts per skill, with trend.</p>
              <div className="flex flex-col gap-6">
                {tracks.map((t) => (
                  <div key={t}>
                    {tracks.length > 1 && <h3 className="mb-3 text-sm font-black uppercase tracking-wide text-muted">{TRACK_NAME[t]}</h3>}
                    <SkillBars stats={skillStats(state, levelsOf(t))} />
                  </div>
                ))}
              </div>
            </Card>

            <Card className="p-5">
              <h2 className="mb-4 text-lg font-black">Badges</h2>
              <Badges state={state} tracks={tracks} />
            </Card>
          </div>
        );
      }}
    </AppPage>
  );
}

/** One course: levels graduated, and the level to work on next. */
function CourseCard({ state, track }: { state: AppState; track: Track }) {
  const total = levelsOf(track).length;
  const done = graduatedLevels(state, track).length;
  const next = currentLevel(state, track);
  return (
    <Card className="p-5">
      <p className="text-sm font-black uppercase tracking-wide text-muted">{TRACK_NAME[track]}</p>
      <div className="mt-2 flex items-center gap-3">
        <ProgressBar value={done / total} className="h-3 flex-1" barClassName="bg-gold" />
        <span className="text-sm font-black">
          {done}/{total}
        </span>
      </div>
      {next && (
        <ButtonLink href={`/learn?track=${track}`} variant="ghost" size="sm" className="mt-3 -ml-2">
          Next: {next.title}
        </ButtonLink>
      )}
    </Card>
  );
}

/** First 5 sessions vs. last 5 in one course (each course on its own scale). */
function Improvement({ state, track, named }: { state: AppState; track: Track; named: boolean }) {
  const sessions: SessionRecord[] = levelsOf(track)
    .flatMap((l) => state.levels[l.id]?.sessions ?? [])
    .sort((a, b) => a.at.localeCompare(b.at));
  if (sessions.length < 6) return null;
  const avg = (xs: SessionRecord[]) => Math.round(xs.reduce((a, s) => a + s.score, 0) / xs.length);
  const start = avg(sessions.slice(0, 5));
  const now = avg(sessions.slice(-5));
  return (
    <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
      <div>
        <p className="text-sm font-black uppercase tracking-wide text-muted">
          {named ? `${TRACK_NAME[track]}: improvement` : "Overall improvement"}
        </p>
        <p className="mt-1 text-lg font-black">
          First 5 sessions: {start}% → last 5: {now}%
        </p>
      </div>
      <span className={cx("rounded-2xl px-4 py-2 text-2xl font-black", now - start >= 0 ? "bg-good-soft text-good-dark" : "bg-bad-soft text-bad-dark")}>
        {now - start >= 0 ? "+" : ""}
        {now - start}
      </span>
    </Card>
  );
}

function Stat({ icon, color, label, value }: { icon: React.ReactNode; color: string; label: string; value: string | number }) {
  return (
    <Card className="p-4">
      <div className={cx("flex items-center gap-2", color)}>
        {icon}
        <span className="text-2xl font-black text-ink">{value}</span>
      </div>
      <p className="mt-1 text-xs font-black uppercase tracking-wide text-muted">{label}</p>
    </Card>
  );
}

function Heatmap({ state }: { state: AppState }) {
  const today = dayKey();
  const weeks = 13;
  const weekday = parseDay(today).getDay();
  const start = addDays(today, -((weeks - 1) * 7 + weekday));
  const cells = Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
  const goal = state.profile?.dailyGoal ?? 50;
  const activeDays = Object.values(state.days).filter((d) => d.sessions > 0).length;

  return (
    <div>
      <div className="grid w-fit grid-flow-col grid-rows-7 gap-1">
        {cells.map((d) => {
          const xp = state.days[d]?.xp ?? 0;
          const future = d > today;
          const level = xp === 0 ? 0 : xp < goal * 0.5 ? 1 : xp < goal ? 2 : 3;
          return (
            <span
              key={d}
              title={future ? undefined : `${d}: ${xp} XP`}
              className={cx(
                "size-4 rounded-[4px] sm:size-[18px]",
                future && "opacity-0",
                level === 0 && "bg-line/70",
                level === 1 && "bg-good/35",
                level === 2 && "bg-good/65",
                level === 3 && "bg-good",
                d === today && "ring-2 ring-ink/30",
              )}
            />
          );
        })}
      </div>
      <div className="mt-3 flex items-center justify-between text-xs font-bold text-muted">
        <span>{activeDays} active days</span>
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

function Badges({ state, tracks }: { state: AppState; tracks: Track[] }) {
  const sessions = Object.values(state.levels).flatMap((l) => l.sessions).concat(state.reviews);
  const levels = tracks.flatMap(levelsOf);
  const phaseDone = (id: string) => levels.filter((l) => l.phaseId === id).every((l) => state.levels[l.id]?.graduatedAt);
  const icons = {
    sounds: Mic,
    signature: Sparkles,
    rhythm: Music,
    conversation: MessageCircle,
    "cc-clarity": Target,
    "cc-voice": Megaphone,
    "cc-moments": Crown,
  } as Record<string, typeof Mic>;
  const phases = tracks.flatMap(phasesOf);

  const badges = [
    { icon: Rocket, name: "First words", desc: "Finish your first session", got: sessions.length > 0 },
    { icon: Flame, name: "On fire", desc: "3-day streak", got: state.streak.best >= 3 },
    { icon: Medal, name: "Week warrior", desc: "7-day streak", got: state.streak.best >= 7 },
    { icon: Award, name: "Unstoppable", desc: "30-day streak", got: state.streak.best >= 30 },
    { icon: Target, name: "Sharpshooter", desc: "Score 95%+ in a session", got: sessions.some((s) => s.score >= 95) },
    { icon: GraduationCap, name: "Graduate", desc: "Graduate your first level", got: tracks.some((t) => graduatedLevels(state, t).length > 0) },
    { icon: Zap, name: "XP 1,000", desc: "Earn 1,000 XP", got: state.xp >= 1000 },
    ...phases.map((p) => ({
      icon: icons[p.id] ?? Crown,
      name: p.title,
      desc: tracks.length > 1 ? `${TRACK_NAME[p.track ?? "accent"]}: complete phase ${p.number}` : `Complete phase ${p.number}`,
      got: phaseDone(p.id),
    })),
  ];

  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {badges.map((b) => (
        <li
          key={b.name}
          className={cx(
            "flex flex-col items-center gap-2 rounded-2xl border-2 p-4 text-center",
            b.got ? "border-gold bg-gold-soft" : "border-line bg-canvas opacity-60",
          )}
        >
          <span
            className={cx(
              "flex size-12 items-center justify-center rounded-2xl",
              b.got ? "bg-gold text-ink" : "bg-line text-muted",
            )}
          >
            <b.icon className="size-6" strokeWidth={2.4} />
          </span>
          <span className="text-sm font-black leading-tight">{b.name}</span>
          <span className="text-xs font-bold text-muted">{b.desc}</span>
        </li>
      ))}
    </ul>
  );
}
