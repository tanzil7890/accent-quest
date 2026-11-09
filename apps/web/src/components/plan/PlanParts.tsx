"use client";

import Link from "next/link";
import { ArrowRight, Compass, Crown, Crosshair, Flag, GraduationCap, Lightbulb, Lock, Mic, Volume2, Zap } from "lucide-react";
import type { AppState, PlanEvent, SpeechMetrics, SpeechProfile } from "@accent-quest/core/types";
import { checkSeries, METHOD_HELP, METHOD_LABEL, STAGE_HELP, STAGE_LABEL, STAGES, stageOf, trendPerWeek, type Stage } from "@accent-quest/core/rules";
import { LEVEL_BY_ID } from "@accent-quest/core/curriculum";
import { evaluateLevel, planOrder, stepNumber } from "@accent-quest/core/mastery";
import { isMeasured, soundStage, TARGETS, type StageTone, type Target } from "@accent-quest/core/targets";
import { soundInfo, soundName } from "@accent-quest/core/phonemes";
import { speak } from "@/lib/tts";
import { packFor } from "@accent-quest/core/packs";
import { cx } from "../ui";

const TONE: Record<StageTone, { bar: string; text: string; chip: string }> = {
  bad: { bar: "bg-bad", text: "text-bad-dark", chip: "bg-bad-soft text-bad-dark" },
  ok: { bar: "bg-gold", text: "text-gold-dark", chip: "bg-gold-soft text-gold-dark" },
  good: { bar: "bg-good", text: "text-good-dark", chip: "bg-good-soft text-good-dark" },
  none: { bar: "bg-line", text: "text-muted", chip: "bg-canvas text-muted" },
};

const toneFor = (score: number): StageTone => (score >= 85 ? "good" : score >= 70 ? "ok" : "bad");

export function SectionTitle({ children, sub }: { children: React.ReactNode; sub?: string }) {
  return (
    <div className="mb-3">
      <h2 className="text-lg font-black">{children}</h2>
      {sub && <p className="text-sm font-semibold text-muted">{sub}</p>}
    </div>
  );
}

/** One weak area: where it is now, where it started, and the one thing to do about it. */
export function FocusAreaCard({ state, target, rank }: { state: AppState; target: Target; rank: number }) {
  const m = state.sounds[target.id];
  const fs = state.focus[target.id];
  const pack = packFor(state.profile?.nativeLanguage);
  const start = state.speech?.profile.targets[target.id]?.score ?? (m ? Math.round(m.baseline) : null);
  const now = m ? Math.round(m.estimate) : start;
  const delta = start !== null && now !== null ? now - start : null;
  return (
    <li className="rounded-3xl border-2 border-line bg-white p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-flame/10 text-lg font-black text-flame">
          {rank}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-black">{target.name}</p>
          <p className="text-sm font-semibold text-muted">{target.example}</p>
        </div>
        {now !== null && (
          <div className="text-right">
            <p className={cx("text-2xl font-black leading-none", TONE[toneFor(now)].text)}>{now}</p>
            {delta !== null && delta !== 0 && (
              <p className={cx("text-xs font-black", delta > 0 ? "text-good-dark" : "text-bad-dark")}>
                {delta > 0 ? "+" : ""}
                {delta} since check-up
              </p>
            )}
          </div>
        )}
      </div>
      {fs && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-violet-50 px-2.5 py-1 text-[11px] font-black uppercase tracking-wide text-violet-700" title={METHOD_HELP[fs.method]}>
            {METHOD_LABEL[fs.method]}
          </span>
          {fs.dose > 1 && (
            <span className="rounded-full bg-flame/10 px-2.5 py-1 text-[11px] font-black uppercase tracking-wide text-flame">Extra practice</span>
          )}
          {fs.boosterDue && (
            <Link
              href={`/booster/${target.id}`}
              className="inline-flex items-center gap-1 rounded-full bg-flame px-2.5 py-1 text-[11px] font-black uppercase tracking-wide text-white"
            >
              <Zap className="size-3" /> Booster ready
            </Link>
          )}
          {fs.flagged && (
            <span className="inline-flex items-center gap-1 rounded-full bg-bad-soft px-2.5 py-1 text-[11px] font-black uppercase tracking-wide text-bad-dark">
              <Flag className="size-3" /> Stuck
            </span>
          )}
        </div>
      )}
      <p className="mt-3 flex items-start gap-2 rounded-2xl bg-canvas p-3 text-sm font-semibold text-ink-soft">
        <Lightbulb className="mt-0.5 size-4 shrink-0 text-gold-dark" />
        {fs?.tip ?? target.tip}
      </p>
      {pack?.notes[target.id] && (
        <p className="mt-2 rounded-2xl bg-sky-50 p-3 text-xs font-semibold text-sky-900">
          <b>For {pack.name}:</b> {pack.notes[target.id]}
        </p>
      )}
    </li>
  );
}

export function FocusAreas({ state, targets }: { state: AppState; targets: Target[] }) {
  if (!targets.length) {
    return (
      <p className="rounded-3xl bg-good-soft p-4 text-sm font-bold text-good-dark">
        No weak areas right now: everything we&apos;ve measured is 80 or above. Keep it that way with daily review.
      </p>
    );
  }
  return (
    <ul className="grid gap-3">
      {targets.map((t, i) => (
        <FocusAreaCard key={t.id} state={state} target={t} rank={i + 1} />
      ))}
    </ul>
  );
}

/** Every tracked area: check-up score next to today's estimate. */
export function AreaTable({ state }: { state: AppState }) {
  const profile = state.speech?.profile;
  return (
    <ul className="grid gap-2">
      {TARGETS.map((t) => {
        const m = state.sounds[t.id];
        const measured = isMeasured(m);
        const stage = soundStage(m);
        const ladder = stageOf(m, checkSeries(state.checks, t.id), m?.stableSince, new Date());
        const trend = trendPerWeek(checkSeries(state.checks, t.id), new Date());
        const now = measured ? Math.round(m.estimate) : null;
        const start = profile?.targets[t.id]?.score ?? null;
        return (
          <li key={t.id} className="rounded-2xl bg-canvas px-4 py-3">
            <div className="flex items-center gap-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-black">{t.name}</span>
                <span className="block truncate text-xs font-semibold text-muted">{t.example}</span>
              </span>
              <span
                className={cx("rounded-full px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wide", TONE[stage.tone].chip)}
                title={ladder ? STAGE_HELP[ladder] : undefined}
              >
                {ladder ? STAGE_LABEL[ladder] : stage.label}
              </span>
              <span className="w-10 text-right text-lg font-black">{now ?? "–"}</span>
            </div>
            <div className="relative mt-2 h-2 overflow-hidden rounded-full bg-line">
              {now !== null && (
                <div className={cx("h-full rounded-full", TONE[stage.tone].bar)} style={{ width: `${now}%` }} />
              )}
              {start !== null && (
                <span
                  className="absolute top-0 h-full w-0.5 bg-ink/60"
                  style={{ left: `${start}%` }}
                  title={`Check-up: ${start}`}
                />
              )}
            </div>
            {start !== null && now !== null && (
              <p className="mt-1 text-[11px] font-bold text-muted">
                Check-up {start} → now {now}
                {trend !== null && ` · ${trend >= 0 ? "+" : ""}${trend} a week`}
                {m?.contexts?.free && m.contexts.free.observations >= 2 && ` · free speech ${Math.round(m.contexts.free.estimate)}`}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The individual sounds that came out weakest in the check-up, in plain words. */
export function HardestSounds({ sounds }: { sounds: SpeechProfile["sounds"] }) {
  if (!sounds.length) return <p className="text-sm font-semibold text-muted">No single sound stood out. Nice work.</p>;
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {sounds.map((s) => {
        const info = soundInfo(s.phoneme);
        return (
          <li key={s.phoneme} className="flex items-center gap-3 rounded-2xl bg-canvas px-4 py-3">
            {info && (
              <button
                type="button"
                onClick={() => speak(info.example)}
                aria-label={`Hear “${info.example}”`}
                className="btn3d flex size-9 shrink-0 items-center justify-center rounded-xl bg-sky-500 text-white [--shade:var(--color-sky-700)]"
              >
                <Volume2 className="size-5" strokeWidth={2.4} />
              </button>
            )}
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-black">
                {soundName(s.phoneme)}
                {info && <span className="font-semibold text-muted"> as in “{info.example}”</span>}
              </span>
              <span className="ipa block text-xs text-muted">/{s.phoneme}/</span>
            </span>
            <span className={cx("text-lg font-black", TONE[toneFor(s.score)].text)}>{s.score}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** The learner's levels in their own order, with why each one is where it is. */
export function CourseOrder({ state, limit }: { state: AppState; limit?: number }) {
  const plan = state.speech?.plan;
  const focus = new Set(plan?.focus ?? []);
  const levels = planOrder(state).slice(0, limit);
  return (
    <ol className="grid gap-2">
      {levels.map((level) => {
        const report = evaluateLevel(state, level);
        const Icon =
          report.status === "graduated" ? Crown : report.status === "locked" ? Lock : report.testOut ? GraduationCap : Mic;
        return (
          <li key={level.id}>
            <Link
              href={`/level/${level.id}`}
              className="flex items-center gap-3 rounded-2xl border-2 border-line bg-white px-4 py-3 transition hover:bg-canvas"
            >
              <span
                className={cx(
                  "flex size-9 shrink-0 items-center justify-center rounded-xl",
                  report.status === "graduated"
                    ? "bg-gold text-white"
                    : report.status === "locked"
                      ? "bg-line text-muted"
                      : "bg-brand text-white",
                )}
              >
                <Icon className="size-5" strokeWidth={2.4} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="text-[11px] font-black uppercase tracking-wider text-muted">
                    Level {stepNumber(state, level)}
                  </span>
                  <span className="text-sm font-black">{LEVEL_BY_ID[level.id].title}</span>
                  {report.testOut && (
                    <span className="rounded-full bg-gold-soft px-2 py-0.5 text-[10px] font-black uppercase text-gold-dark">
                      Can test out
                    </span>
                  )}
                  {focus.has(level.id) && report.status !== "graduated" && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-flame/10 px-2 py-0.5 text-[10px] font-black uppercase text-flame">
                      <Crosshair className="size-3" /> Focus
                    </span>
                  )}
                </span>
                {plan?.reasons[level.id] && (
                  <span className="block text-xs font-semibold text-muted">{plan.reasons[level.id]}</span>
                )}
              </span>
              <ArrowRight className="size-4 shrink-0 text-muted" />
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

/* ---------------- Phase 2 widgets ---------------- */

/** The six-step ladder for one area, with the current step highlighted. */
export function StageLadder({ stage }: { stage: Stage | null }) {
  const at = stage ? STAGES.indexOf(stage) : -1;
  return (
    <ol className="grid grid-cols-6 gap-1" aria-label={stage ? `Stage: ${STAGE_LABEL[stage]}` : "Not measured yet"}>
      {STAGES.map((s, i) => (
        <li key={s} title={`${STAGE_LABEL[s]}: ${STAGE_HELP[s]}`} className="flex flex-col items-center gap-1">
          <span className={cx("h-2 w-full rounded-full", i <= at ? (at >= 3 ? "bg-good" : "bg-gold") : "bg-line")} />
          <span className={cx("hidden text-[10px] font-black uppercase tracking-wide sm:block", i === at ? "text-ink" : "text-muted")}>
            {STAGE_LABEL[s]}
          </span>
        </li>
      ))}
    </ol>
  );
}

const paceNote = (wpm: number) => (wpm < 100 ? "slow and careful" : wpm > 180 ? "fast" : "natural");
const pauseNote = (p: number) => (p <= 8 ? "smooth" : p <= 15 ? "some hesitation" : "many pauses");
const rhythmNote = (r: number) => (r >= 80 ? "English-like beat" : r >= 60 ? "getting there" : "every syllable the same length");
const rangeNote = (st: number) => (st < 4 ? "quite flat" : st > 9 ? "lively" : "natural");

/** How they speak freely: pace, pauses, clarity, rhythm and melody. */
export function SpeechMetricsCard({ metrics }: { metrics: SpeechMetrics }) {
  const rows: [string, string, string][] = [
    ["Pace", `${metrics.wpm} words/min`, paceNote(metrics.wpm)],
    ["Pauses", `${metrics.pausesPerMin} per min`, pauseNote(metrics.pausesPerMin)],
    ["Clear words", `${metrics.clarity}%`, metrics.clarity >= 85 ? "easy to follow" : "some words unclear"],
    ["Fluency", `${metrics.fluency}`, metrics.fluency >= 80 ? "flows well" : "a bit choppy"],
  ];
  if (metrics.rhythm !== null) rows.push(["Rhythm", `${metrics.rhythm}`, rhythmNote(metrics.rhythm)]);
  if (metrics.pitchRange !== null) rows.push(["Melody range", `${metrics.pitchRange} semitones`, rangeNote(metrics.pitchRange)]);
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {rows.map(([label, value, note]) => (
        <div key={label} className="rounded-2xl bg-canvas px-3 py-2.5">
          <p className="text-[11px] font-black uppercase tracking-wide text-muted">{label}</p>
          <p className="text-lg font-black leading-tight">{value}</p>
          <p className="text-xs font-semibold text-muted">{note}</p>
        </div>
      ))}
    </div>
  );
}

/** Hearing vs. saying for each sound area: decides whether we train the ear first. */
export function HearingGrid({ profile }: { profile: SpeechProfile }) {
  const hearing = profile.hearing ?? {};
  const areas = TARGETS.filter((t) => hearing[t.id]);
  if (!areas.length) return null;
  return (
    <ul className="grid gap-2">
      {areas.map((t) => {
        const hear = hearing[t.id].score;
        const say = profile.targets[t.id]?.score ?? null;
        const hearsIt = hear >= 75;
        const saysIt = say !== null && say >= 80;
        const verdict = hearsIt
          ? saysIt
            ? ["Strong", "good"]
            : ["Mouth training: you hear it, now train your mouth", "ok"]
          : saysIt
            ? ["Keep listening practice going", "ok"]
            : ["Ear first: learn to hear it, then say it", "bad"];
        return (
          <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl bg-canvas px-4 py-3">
            <span className="min-w-0 flex-1 text-sm font-black">{t.name}</span>
            <span className="text-xs font-bold text-muted">
              Hear <b className="text-ink">{hear}%</b>
            </span>
            <span className="text-xs font-bold text-muted">
              Say <b className="text-ink">{say ?? "–"}</b>
            </span>
            <span className={cx("w-full text-xs font-black", TONE[verdict[1] as StageTone].text)}>{verdict[0]}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Why the plan changed, newest first. */
export function EventsList({ events, limit = 8 }: { events: PlanEvent[]; limit?: number }) {
  if (!events.length) {
    return <p className="text-sm font-semibold text-muted">No changes yet. The plan adjusts after check-ups.</p>;
  }
  return (
    <ul className="grid gap-2">
      {events.slice(0, limit).map((e) => (
        <li key={e.id} className="flex items-start gap-3 rounded-2xl bg-canvas px-4 py-3">
          <Compass className="mt-0.5 size-4 shrink-0 text-violet-600" />
          <span className="min-w-0 flex-1 text-sm font-semibold text-ink-soft">{e.reason}</span>
          <span className="shrink-0 text-[11px] font-bold text-muted">
            {new Date(e.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Overall check-up score over time. */
export function CheckHistory({ checks }: { checks: SpeechProfile[] }) {
  if (checks.length < 2) return null;
  const pts = checks.slice(-10);
  const w = 280;
  const h = 70;
  const x = (i: number) => (pts.length === 1 ? w / 2 : 8 + (i * (w - 16)) / (pts.length - 1));
  const y = (v: number) => h - 8 - ((v - 40) / 60) * (h - 16);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-20 w-full" role="img" aria-label="Check-up scores over time">
      <polyline
        fill="none"
        stroke="var(--color-brand)"
        strokeWidth="3"
        strokeLinejoin="round"
        points={pts.map((c, i) => `${x(i)},${y(Math.max(40, c.overall))}`).join(" ")}
      />
      {pts.map((c, i) => (
        <circle key={c.id} cx={x(i)} cy={y(Math.max(40, c.overall))} r={c.kind === "weekly" ? 3 : 5} fill="var(--color-brand)">
          <title>{`${c.kind} check-up ${new Date(c.at).toLocaleDateString()}: ${c.overall}`}</title>
        </circle>
      ))}
    </svg>
  );
}
