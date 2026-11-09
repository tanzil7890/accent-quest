"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  CalendarClock,
  Flame,
  GraduationCap,
  Compass,
  Crosshair,
  Lightbulb,
  Lock,
  RotateCcw,
  Zap as Bolt,
  MicOff,
  Stethoscope,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
  X,
  Zap,
} from "lucide-react";
import type { AppState, Exercise, Level, SessionMode } from "@accent-quest/core/types";
import { LEVEL_BY_ID } from "@accent-quest/core/curriculum";
import {
  buildBoosterSession,
  buildLevelSession,
  buildReviewSession,
  buildRoleplaySession,
  buildStorySession,
  nextStoryChapter,
  type SessionItem,
} from "@accent-quest/core/session";
import { SCENARIO_BY_ID } from "@accent-quest/core/roleplay";
import { checkupDue } from "@accent-quest/core/report";
import { CHECKUP_MINUTES, speakingCheckDue } from "@accent-quest/core/checkups";
import { mergeSpeech } from "@accent-quest/core/plan";
import { SpeechMetricsCard } from "../plan/PlanParts";
import { evaluateLevel, MASTERY, reviewableLevels, stepNumber, type MasteryReport } from "@accent-quest/core/mastery";
import { getAppState, recordSession, type ItemResult, type SessionOutcome } from "@/lib/store";
import { TARGET_BY_ID, trackOfTarget } from "@accent-quest/core/targets";
import { METHOD_LABEL } from "@accent-quest/core/rules";
import type { PlanEvent } from "@accent-quest/core/types";
import { celebrate } from "@/lib/celebrate";
import { speechRecognitionSupported, useSpeechCapture } from "@/hooks/useSpeechCapture";
import { stopSpeaking } from "@/lib/tts";
import { useFeatures } from "@/lib/features";
import { CoachCard } from "./CoachCard";
import type { CoachRequest } from "@accent-quest/core/coach-types";
import { useRequireProfile } from "../AppShell";
import { MasteryChecklist } from "../MasteryChecklist";
import { Button, ButtonLink, Card, cx, ProgressBar, Skeleton } from "../ui";
import { ExerciseView, type ItemMeta } from "./exercises";

export function SessionPage({ mode, levelId, target }: { mode: SessionMode; levelId?: string; target?: string }) {
  // Next.js keeps visited routes alive (Activity). A lesson must start fresh on every
  // visit, so remount on each push/replace navigation; back/forward still restores it.
  const { bfcacheId } = useRouter();
  const state = useRequireProfile();
  const features = useFeatures();
  if (!state || !features) return <Skeleton />;
  return <SessionGate key={bfcacheId} state={state} mode={mode} levelId={levelId} target={target} canScore={features.scoring} />;
}

type Block =
  | { kind: "missing" }
  | { kind: "locked"; level: Level }
  | { kind: "exam-locked"; level: Level; report: MasteryReport }
  | { kind: "graduated"; level: Level }
  | { kind: "no-review" }
  | { kind: "no-booster" }
  | { kind: "no-story"; tomorrow: boolean }
  | { kind: "unsupported" }
  | null;

function findBlock(state: AppState, mode: SessionMode, level: Level | null, canScore: boolean, target?: string): Block {
  if (mode === "review") {
    if (!reviewableLevels(state).length) return { kind: "no-review" };
  } else if (mode === "booster") {
    if (!target || !TARGET_BY_ID[target]) return { kind: "no-booster" };
  } else if (mode === "story") {
    const next = nextStoryChapter(state);
    if (!next || next.id !== target) return { kind: "no-story", tomorrow: false };
    if (!next.available) return { kind: "no-story", tomorrow: true };
  } else if (mode === "roleplay") {
    if (!target || !SCENARIO_BY_ID[target]) return { kind: "no-booster" };
    if (!canScore) return { kind: "unsupported" };
  } else {
    if (!level) return { kind: "missing" };
    const report = evaluateLevel(state, level);
    if (report.status === "locked") return { kind: "locked", level };
    if (mode === "exam" && report.status === "graduated") return { kind: "graduated", level };
    if (mode === "exam" && !report.examUnlocked) return { kind: "exam-locked", level, report };
  }
  // Azure scoring works in any modern browser; the fallback needs built-in recognition.
  if (!canScore && !speechRecognitionSupported()) return { kind: "unsupported" };
  return null;
}

function SessionGate({
  state,
  mode,
  levelId,
  target,
  canScore,
}: {
  state: AppState;
  mode: SessionMode;
  levelId?: string;
  target?: string;
  canScore: boolean;
}) {
  const level = levelId ? (LEVEL_BY_ID[levelId] ?? null) : null;
  // Decide once, on entry — the result screen must not be swapped out when progress changes.
  const [block] = useState(() => findBlock(state, mode, level, canScore, target));
  const [run, setRun] = useState(0);
  const backHref = level
    ? `/level/${level.id}`
    : mode === "booster" || mode === "story"
      ? "/learn"
      : mode === "roleplay"
        ? "/roleplay"
        : "/review";

  if (block) return <BlockedScreen block={block} backHref={backHref} />;
  return (
    <SessionRunner
      key={run}
      state={state}
      mode={mode}
      level={level}
      target={target}
      backHref={backHref}
      onRestart={() => setRun((r) => r + 1)}
    />
  );
}

function BlockedScreen({ block, backHref }: { block: NonNullable<Block>; backHref: string }) {
  const content = (() => {
    switch (block.kind) {
      case "missing":
        return { icon: <X className="size-10" />, title: "Level not found", body: "That level doesn't exist." };
      case "locked":
        return {
          icon: <Lock className="size-10" />,
          title: "This level is locked",
          body: `Graduate the previous level to unlock “${block.level.title}”.`,
        };
      case "graduated":
        return {
          icon: <GraduationCap className="size-10" />,
          title: "Already graduated",
          body: "You've already passed this exam. Keep it fresh with daily review!",
        };
      case "exam-locked":
        return {
          icon: <Lock className="size-10" />,
          title: "Exam not unlocked yet",
          body: block.report.needsPracticeBeforeRetake
            ? "Complete another practice session before retaking the exam."
            : "We only graduate you when we see real improvement. Complete these first:",
          extra: <MasteryChecklist checks={block.report.checks} compact />,
        };
      case "no-booster":
        return { icon: <X className="size-10" />, title: "Not found", body: "That session doesn't exist." };
      case "no-story":
        return block.tomorrow
          ? { icon: <CalendarClock className="size-10" />, title: "Next chapter tomorrow", body: "Stories go one chapter a day. Come back tomorrow to find out what happens!" }
          : { icon: <X className="size-10" />, title: "No story yet", body: "Stories are written for your focus sounds after a few lessons." };
      case "no-review":
        return {
          icon: <Lock className="size-10" />,
          title: "Nothing to review yet",
          body: "Graduate your first level to unlock daily review.",
        };
      case "unsupported":
        return {
          icon: <MicOff className="size-10" />,
          title: "Speech scoring isn't available here",
          body: "Accent Quest listens to you speak using your browser's speech recognition. Please open it in Chrome, Edge or Safari on desktop or Android.",
        };
    }
  })();
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 px-4 text-center">
      <div className="flex size-20 items-center justify-center rounded-3xl bg-line text-muted">{content.icon}</div>
      <h1 className="text-2xl font-black">{content.title}</h1>
      <p className="font-semibold text-muted">{content.body}</p>
      {"extra" in content && <div className="w-full text-left">{content.extra}</div>}
      <ButtonLink href={backHref} variant="primary" size="lg" block>
        Go back
      </ButtonLink>
    </div>
  );
}

interface Finished {
  outcome: SessionOutcome;
  results: ItemResult[];
  before: MasteryReport | null;
  after: MasteryReport | null;
  prevPracticeScore: number | null;
  areas: AreaChange[];
}

/** How a sound area's estimate moved in one session. */
export interface AreaChange {
  target: string;
  before: number | null;
  after: number;
}

/** Sound areas this session measured, largest move first. */
export function areaChanges(before: AppState, after: AppState, max = 3): AreaChange[] {
  return Object.entries(after.sounds)
    .filter(([id, m]) => TARGET_BY_ID[id] && m.lastSeen !== before.sounds[id]?.lastSeen)
    .map(([id, m]) => ({ target: id, before: before.sounds[id] ? Math.round(before.sounds[id].estimate) : null, after: Math.round(m.estimate) }))
    .sort((a, b) => Math.abs(b.after - (b.before ?? b.after)) - Math.abs(a.after - (a.before ?? a.after)))
    .slice(0, max);
}

function SessionRunner({
  state,
  mode,
  level,
  target,
  backHref,
  onRestart,
}: {
  state: AppState;
  mode: SessionMode;
  level: Level | null;
  target?: string;
  backHref: string;
  onRestart: () => void;
}) {
  const [items] = useState<SessionItem[]>(() =>
    mode === "booster"
      ? buildBoosterSession(state, target!)
      : mode === "story"
        ? buildStorySession(state, nextStoryChapter(state)!)
        : mode === "roleplay"
          ? buildRoleplaySession(target!)
          : mode === "review" || !level
        ? buildReviewSession(state, reviewableLevels(state))
        : buildLevelSession(level, mode === "exam" ? "exam" : "practice", state),
  );
  const [finished, setFinished] = useState<Finished | null>(null);
  // Results waiting to be saved; kept on failure so a finished lesson is never lost.
  const [saving, setSaving] = useState<{ results: ItemResult[]; error?: string } | null>(null);

  const finish = async (results: ItemResult[]) => {
    setSaving({ results });
    try {
      const current = getAppState();
      const before = level ? evaluateLevel(current, level) : null;
      const practice = level ? (current.levels[level.id]?.sessions ?? []).filter((s) => s.mode === "practice") : [];
      const outcome = await recordSession({
        mode,
        levelId: level?.id ?? null,
        results,
        target: mode === "booster" || mode === "story" || mode === "roleplay" ? target : undefined,
      });
      const updated = getAppState();
      const after = level ? evaluateLevel(updated, level) : null;
      setFinished({
        outcome,
        results,
        before,
        after,
        prevPracticeScore: practice.length ? practice[practice.length - 1].score : null,
        areas: areaChanges(current, updated),
      });
      setSaving(null);
    } catch (err) {
      setSaving({ results, error: (err as Error).message });
    }
  };

  if (finished) {
    return <SessionResult mode={mode} level={level} target={target} items={items} finished={finished} backHref={backHref} onRestart={onRestart} />;
  }
  if (saving) return <SavingScreen error={saving.error} onRetry={() => void finish(saving.results)} />;
  return <SessionPlayer mode={mode} level={level} items={items} backHref={backHref} onFinish={(r) => void finish(r)} />;
}

/** Shown while a finished session saves; keeps the answers if saving fails. */
export function SavingScreen({ error, onRetry }: { error?: string; onRetry: () => void }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 px-4 text-center">
      {error ? (
        <>
          <div className="flex size-20 items-center justify-center rounded-3xl bg-bad-soft text-bad">
            <X className="size-10" />
          </div>
          <h1 className="text-2xl font-black">Couldn&apos;t save your answers</h1>
          <p className="font-semibold text-muted">{error} Your answers are still here, so nothing is lost.</p>
          <Button size="lg" block onClick={onRetry}>
            Try again
          </Button>
        </>
      ) : (
        <>
          <div className="size-14 animate-spin rounded-full border-4 border-line border-t-brand" />
          <p className="text-lg font-black">Saving your progress…</p>
        </>
      )}
    </div>
  );
}

/* ---------------- player ---------------- */

/** Small label above an exercise saying why it's in this lesson. */
function ItemLabel({ item }: { item: SessionItem }) {
  const area = item.area ? TARGET_BY_ID[item.area] : undefined;
  if (item.section) {
    return (
      <p className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-violet-50 px-3 py-1 text-xs font-black uppercase tracking-wide text-violet-700">
        <Stethoscope className="size-3.5" /> {item.section}
      </p>
    );
  }
  if (item.role === "review" && area) {
    return (
      <p
        className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-good-soft px-3 py-1 text-xs font-black uppercase tracking-wide text-good-dark"
        title="A sound you've fixed, checked again so it stays fixed."
      >
        <RotateCcw className="size-3.5" /> Spaced review: {area.name}
      </p>
    );
  }
  if (item.returning) {
    return (
      <p
        className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-violet-50 px-3 py-1 text-xs font-black uppercase tracking-wide text-violet-700"
        title="A word you missed earlier, back in a new sentence."
      >
        <RotateCcw className="size-3.5" /> Back again: “{item.returning}”
      </p>
    );
  }
  if (item.role === "focus" && area) {
    return (
      <div className="mb-3 flex flex-col items-start gap-2">
        <p className="inline-flex items-center gap-1.5 rounded-full bg-flame/10 px-3 py-1 text-xs font-black uppercase tracking-wide text-flame">
          <Crosshair className="size-3.5" /> Your focus: {area.name}
          {item.method ? ` · ${METHOD_LABEL[item.method]}` : item.shadow ? " · slow-motion copy" : item.ex.kind === "listen" ? " · listening first" : ""}
        </p>
        {item.tip && (
          <p className="flex items-start gap-2 rounded-2xl bg-gold-soft px-3 py-2 text-sm font-bold text-ink-soft">
            <Lightbulb className="mt-0.5 size-4 shrink-0 text-gold-dark" /> {item.tip}
          </p>
        )}
        {item.packNote && !item.tip && (
          <details className="rounded-2xl bg-sky-50 px-3 py-2 text-sm font-semibold text-sky-900">
            <summary className="cursor-pointer font-black">Why this is hard — and what to do</summary>
            <p className="mt-1">{item.packNote}</p>
          </details>
        )}
      </div>
    );
  }
  if (item.role === "check" && area) {
    return (
      <p
        className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1 text-xs font-black uppercase tracking-wide text-sky-700"
        title="New words you haven't practised: shows whether the sound is sticking."
      >
        <Stethoscope className="size-3.5" /> Quick check: {area.name}
      </p>
    );
  }
  return null;
}

export function SessionPlayer({
  mode,
  level,
  items: initialItems,
  backHref,
  onFinish,
  adapt,
}: {
  mode: SessionMode;
  level: Level | null;
  items: SessionItem[];
  backHref: string;
  onFinish: (results: ItemResult[]) => void;
  /** After an item marked adaptAfter: more items chosen from the answers so far. */
  adapt?: (results: ItemResult[]) => SessionItem[];
}) {
  const router = useRouter();
  const capture = useSpeechCapture();
  const [items, setItems] = useState(initialItems);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<ItemResult[]>([]);
  const [confirmExit, setConfirmExit] = useState(false);
  const item = items[index];

  // Talk answers so far (text only, kept in the browser) for the AI interviewer.
  const [history, setHistory] = useState<{ question: string; answer: string }[]>([]);

  const done = (score: number, meta?: ItemMeta) => {
    stopSpeaking();
    const { transcript, question, ...kept } = meta ?? {};
    if (item.ex.kind === "talk" && question) setHistory((h) => [...h, { question, answer: transcript ?? "" }]);
    // A quick check on new material counts more toward the sound estimates.
    const check = item.role === "check" && mode !== "checkup" ? { check: true } : {};
    const next = [...results, { exerciseId: item.ex.id, score, ...kept, ...check }];
    setResults(next);
    let list = items;
    if (item.adaptAfter && adapt) {
      const extra = adapt(next);
      if (extra.length) {
        list = [...items.slice(0, index + 1), ...extra, ...items.slice(index + 1)];
        setItems(list);
      }
    }
    if (index + 1 >= list.length) onFinish(next);
    else setIndex(index + 1);
  };

  return (
    <div className="min-h-dvh bg-white">
      <header className="mx-auto flex max-w-3xl items-center gap-4 px-4 pt-5 pb-2">
        <button
          type="button"
          onClick={() => (index === 0 && results.length === 0 ? router.push(backHref) : setConfirmExit(true))}
          className="rounded-xl p-1.5 text-muted transition hover:bg-canvas hover:text-ink"
          aria-label="Quit session"
        >
          <X className="size-7" strokeWidth={2.6} />
        </button>
        <ProgressBar value={index / items.length} className="flex-1" />
        {mode === "exam" ? (
          <span className="flex items-center gap-1 rounded-full bg-gold-soft px-3 py-1 text-xs font-black uppercase tracking-wide text-gold-dark">
            <GraduationCap className="size-4" /> Exam
          </span>
        ) : mode === "review" ? (
          <span className="rounded-full bg-violet-50 px-3 py-1 text-xs font-black uppercase tracking-wide text-violet-700">Review</span>
        ) : mode === "checkup" ? (
          <span className="rounded-full bg-violet-50 px-3 py-1 text-xs font-black uppercase tracking-wide text-violet-700">Check-up</span>
        ) : mode === "booster" ? (
          <span className="flex items-center gap-1 rounded-full bg-flame/10 px-3 py-1 text-xs font-black uppercase tracking-wide text-flame">
            <Bolt className="size-3.5" /> Booster
          </span>
        ) : (
          <span className="hidden rounded-full bg-brand-soft px-3 py-1 text-xs font-black uppercase tracking-wide text-brand sm:inline">
            {level?.title}
          </span>
        )}
      </header>

      <main key={item.key} className="mx-auto max-w-2xl px-4 pt-6 pb-56 animate-rise">
        <ItemLabel item={item} />
        <ExerciseView item={item} mode={mode} capture={capture} onDone={done} history={history} />
      </main>

      {confirmExit && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-4 sm:items-center" role="dialog" aria-modal="true">
          <Card className="w-full max-w-sm p-6 text-center animate-rise">
            <p className="text-xl font-black">Quit this session?</p>
            <p className="mt-2 font-semibold text-muted">
              {mode === "exam"
                ? "Your exam attempt won't be saved."
                : mode === "checkup"
                  ? "Your check-up answers won't be saved. You can take it again any time."
                  : "Your progress in this session won't be saved. Just a few more!"}
            </p>
            <div className="mt-6 grid gap-3">
              <Button size="lg" onClick={() => setConfirmExit(false)} autoFocus>
                Keep going
              </Button>
              <Button variant="ghost" size="md" className="text-bad" onClick={() => router.push(backHref)}>
                End session
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

/* ---------------- results ---------------- */

/** Clear & Confident material: its lessons, drills and speaking-check items. */
const isConfidentExercise = (ex: Exercise) => ex.id.startsWith("cc-") || ex.kind === "answer" || ex.kind === "deliver" || ex.kind === "reframe";

function itemLabel(ex: Exercise): string {
  switch (ex.kind) {
    case "listen":
      return `${ex.pair[0]} / ${ex.pair[1]}`;
    case "word":
      return ex.word;
    case "phrase":
    case "intonation":
      return ex.text;
    case "stress":
      return `${ex.word} (stress)`;
    case "choice":
      return ex.question;
    case "talk":
      return "Free talk";
    case "odd":
      return `Odd one out: ${ex.words.join(" / ")}`;
    case "answer":
      return ex.prompt;
    case "deliver":
      return ex.text;
    case "reframe":
      return `Reframe: ${ex.weak}`;
  }
}

/** Summarise the session for the AI coach: text, scores and measured issues — never audio. */
function buildCoachRequest(
  mode: "practice" | "exam" | "review",
  level: Level | null,
  items: SessionItem[],
  results: ItemResult[],
  score: number,
  sessionId: string,
): CoachRequest {
  const { skills } = getAppState();
  // The pronunciation coach only sees accent items (a review can mix both courses).
  const pairs = items.map((it, i) => ({ it, r: results[i] })).filter(({ it }) => !isConfidentExercise(it.ex));
  const weakSkills = Object.entries(skills)
    .map(([id, hist]) => ({ id, avg: hist.reduce((a, b) => a + b, 0) / (hist.length || 1) }))
    .filter((s) => s.avg < 80 && LEVEL_BY_ID[s.id])
    .sort((a, b) => a.avg - b.avg)
    .slice(0, 3)
    .map((s) => LEVEL_BY_ID[s.id].skill);
  return {
    level: level ? { title: level.title, skill: level.skill } : null,
    mode,
    score,
    items: pairs.slice(0, 14).map(({ it, r }) => ({
      text: itemLabel(it.ex).slice(0, 200),
      score: r?.score ?? 0,
      issues: (r?.notes ?? []).slice(0, 6).map((n) => n.slice(0, 160)),
    })),
    weakSkills,
    sessionId,
  };
}

function burst() {
  const colors = ["#4f5bff", "#ffbe1a", "#21c45d", "#f43f5e", "#0ea5e9"];
  celebrate({ particleCount: 110, spread: 75, origin: { y: 0.35 }, colors });
  window.setTimeout(
    () => celebrate({ particleCount: 70, spread: 110, origin: { y: 0.3 }, colors }),
    250,
  );
}

function SessionResult({
  mode,
  level,
  target,
  items,
  finished,
  backHref,
  onRestart,
}: {
  mode: SessionMode;
  level: Level | null;
  target?: string;
  items: SessionItem[];
  finished: Finished;
  backHref: string;
  onRestart: () => void;
}) {
  const { outcome, results, before, after, prevPracticeScore, areas } = finished;
  // Clear & Confident sessions: feedback came item by item, and the pronunciation coach doesn't apply.
  const confident =
    level?.track === "confident" ||
    (mode === "roleplay" && !!target && SCENARIO_BY_ID[target]?.track === "confident") ||
    (mode === "booster" && !!target && trackOfTarget(target) === "confident") ||
    (mode === "review" && items.every((it) => isConfidentExercise(it.ex)));
  const [coachRequest] = useState(() =>
    buildCoachRequest(
      mode === "exam" || mode === "review" ? mode : "practice",
      level,
      items,
      results,
      outcome.record.score,
      outcome.record.id,
    ),
  );
  const score = outcome.record.score;
  const passedExam = mode === "exam" && !!outcome.record.passed;
  const failedExam = mode === "exam" && !outcome.record.passed;
  const examJustUnlocked = mode === "practice" && !!after?.examUnlocked && !before?.examUnlocked;
  const streakUp = outcome.streakAfter > outcome.streakBefore;

  useEffect(() => {
    if (passedExam || examJustUnlocked || outcome.goalJustReached || score >= 90) burst();
  }, [passedExam, examJustUnlocked, outcome.goalJustReached, score]);

  const delta =
    mode === "practice" && prevPracticeScore !== null ? score - prevPracticeScore : null;

  const title = passedExam
    ? "Level graduated!"
    : failedExam
      ? "Not quite yet"
      : mode === "review"
        ? "Review complete!"
        : mode === "booster"
          ? `${target ? TARGET_BY_ID[target]?.name : "Booster"}: boosted!`
          : mode === "story"
            ? "Chapter done!"
            : mode === "roleplay"
              ? "Great conversation!"
        : score >= 85
          ? "Great session!"
          : score >= 65
            ? "Lesson complete!"
            : "Good effort — keep going!";

  const daysCheck = after?.checks.find((c) => c.id === "days");
  const comeBackTomorrow = mode === "practice" && !after?.examUnlocked && daysCheck && !daysCheck.met && (after?.practiceCount ?? 0) >= 1;

  return (
    <div className="min-h-dvh bg-white">
      <div className="mx-auto flex max-w-xl flex-col gap-6 px-4 pt-10 pb-40">
        <div className="flex flex-col items-center text-center animate-rise">
          <div
            className={cx(
              "mb-4 flex size-24 items-center justify-center rounded-[2rem] text-white animate-pop",
              passedExam ? "bg-gold" : failedExam ? "bg-bad" : "bg-brand",
            )}
          >
            {passedExam ? (
              <Trophy className="size-12" strokeWidth={2.4} />
            ) : failedExam ? (
              <Target className="size-12" strokeWidth={2.4} />
            ) : (
              <GraduationCap className="size-12" strokeWidth={2.4} />
            )}
          </div>
          <h1 className="text-3xl font-black sm:text-4xl">{title}</h1>
          {passedExam && level && (
            <p className="mt-2 font-bold text-muted">
              You graduated <b className="text-ink">Level {stepNumber(getAppState(), level)}: {level.title}</b>.
              {before?.testOut ? " You tested out — no practice needed!" : " The next level is unlocked."}
            </p>
          )}
          {failedExam && before && (
            <p className="mt-2 font-bold text-muted">
              You needed {before.examPassScore}% and scored {score}%. Practice once more, then retake the exam.
            </p>
          )}
        </div>

        <div className="grid grid-cols-3 gap-3">
          <StatTile
            label="Score"
            value={`${score}%`}
            tone="brand"
            sub={
              delta === null
                ? mode === "practice" && prevPracticeScore === null
                  ? "Baseline set"
                  : undefined
                : `${delta >= 0 ? "+" : ""}${delta} vs last`
            }
            icon={<Target className="size-4" />}
          />
          <StatTile label="XP" value={`+${outcome.xpGained}`} tone="gold" icon={<Zap className="size-4" />} sub={outcome.goalJustReached ? "Daily goal hit!" : undefined} />
          <StatTile
            label="Streak"
            value={`${outcome.streakAfter}`}
            tone="flame"
            icon={<Flame className="size-4" />}
            sub={streakUp ? "Streak extended!" : "days"}
          />
        </div>

        {!confident && <CoachCard request={coachRequest} />}

        {areas.length > 0 && <AreaChanges areas={areas} confident={confident} />}

        {finished.outcome.events.length > 0 && <PlanChanges events={finished.outcome.events} />}

        {mode === "roleplay" && <RoleplayWrapUp results={results} />}
        {mode === "story" && (
          <p className="rounded-3xl bg-violet-50 p-4 text-sm font-bold text-violet-800">
            The next chapter unlocks tomorrow. Stories keep your focus sounds in fresh sentences all week.
          </p>
        )}
        {confident ? <SpeakingCheckReminder /> : <CheckupReminder />}

        {examJustUnlocked && level && (
          <div className="rounded-3xl border-2 border-gold bg-gold-soft p-5 text-center animate-rise">
            <p className="text-lg font-black text-gold-dark">Graduation exam unlocked!</p>
            <p className="mt-1 text-sm font-bold text-ink-soft">
              You&apos;ve shown real improvement. Score {after?.examPassScore}%+ on the exam to graduate.
            </p>
            <ButtonLink href={`/level/${level.id}/exam`} variant="gold" size="lg" className="mt-4">
              <GraduationCap className="size-5" /> Take the exam
            </ButtonLink>
          </div>
        )}

        {comeBackTomorrow && (
          <div className="flex items-start gap-3 rounded-3xl bg-sky-50 p-4 text-sky-800">
            <CalendarClock className="mt-0.5 size-6 shrink-0" />
            <p className="text-sm font-bold">
              Real progress takes sleep. Graduation needs practice on {MASTERY.MIN_DAYS} different days — come back
              tomorrow to keep building your streak.
            </p>
          </div>
        )}

        {mode === "practice" && after && !after.examUnlocked && (
          <section>
            <h2 className="mb-3 text-sm font-black uppercase tracking-wide text-muted">Road to graduation</h2>
            <MasteryChecklist checks={after.checks} />
          </section>
        )}

        <section>
          <h2 className="mb-3 text-sm font-black uppercase tracking-wide text-muted">This session</h2>
          <ul className="grid gap-2">
            {items.map((it, i) => {
              const r = results[i]?.score ?? 0;
              return (
                <li key={it.key} className="flex items-center gap-3 rounded-2xl bg-canvas px-4 py-2.5">
                  <span className="min-w-0 flex-1 truncate text-sm font-bold">{itemLabel(it.ex)}</span>
                  <div className="h-2 w-20 overflow-hidden rounded-full bg-line">
                    <div
                      className={cx("h-full rounded-full", r >= 85 ? "bg-good" : r >= 60 ? "bg-gold" : "bg-bad")}
                      style={{ width: `${r}%` }}
                    />
                  </div>
                  <span className="w-9 text-right text-sm font-black text-ink-soft">{r}</span>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      <div className="fixed inset-x-0 bottom-0 border-t-2 border-line bg-white">
        <div className="mx-auto flex max-w-xl gap-3 px-4 py-4 [&>*]:flex-1">
          {mode !== "exam" && (
            <Button variant="outline" size="lg" onClick={onRestart}>
              Again
            </Button>
          )}
          <ButtonLink href={passedExam ? "/learn" : backHref} size="lg" variant={passedExam ? "gold" : "primary"}>
            {passedExam ? "Next level" : "Continue"}
          </ButtonLink>
        </div>
      </div>
    </div>
  );
}

/** How the learner spoke across a role-play. */
function RoleplayWrapUp({ results }: { results: ItemResult[] }) {
  const metrics = mergeSpeech(results);
  if (!metrics) return null;
  return (
    <section>
      <h2 className="mb-3 text-sm font-black uppercase tracking-wide text-muted">How you spoke</h2>
      <SpeechMetricsCard metrics={metrics} />
    </section>
  );
}

/** Weekly check-ups are optional, so nudge clearly when one is due. */
function CheckupReminder() {
  const due = checkupDue(getAppState(), new Date());
  if (!due) return null;
  return (
    <div className="flex items-start gap-3 rounded-3xl border-2 border-violet-200 bg-violet-50 p-4">
      <CalendarClock className="mt-0.5 size-6 shrink-0 text-violet-700" />
      <div className="flex-1">
        <p className="font-black text-violet-900">
          {due.kind === "full" ? "Time for your full check-up (12 min)" : "Your weekly check-up is due (3 min)"}
        </p>
        <p className="text-sm font-semibold text-ink-soft">{due.reason}</p>
      </div>
      <ButtonLink href={due.kind === "full" ? "/checkup/full" : "/checkup/weekly"} size="sm">
        Start
      </ButtonLink>
    </div>
  );
}

/** The Clear & Confident speaking check is optional too: nudge when it's due. */
function SpeakingCheckReminder() {
  const due = speakingCheckDue(getAppState());
  if (!due) return null;
  return (
    <div className="flex items-start gap-3 rounded-3xl border-2 border-violet-200 bg-violet-50 p-4">
      <CalendarClock className="mt-0.5 size-6 shrink-0 text-violet-700" />
      <div className="flex-1">
        <p className="font-black text-violet-900">
          {due === "first" ? `Take your speaking check (${CHECKUP_MINUTES.speaking} min)` : `Your weekly speaking check is due (${CHECKUP_MINUTES.speaking} min)`}
        </p>
        <p className="text-sm font-semibold text-ink-soft">
          {due === "first" ? "It measures all seven areas, so your weakest one gets extra practice." : "New questions, so you see real progress — not memory."}
        </p>
      </div>
      <ButtonLink href="/speaking-check" size="sm">
        Start
      </ButtonLink>
    </div>
  );
}

/** Plan changes a session caused, with the reason for each. */
export function PlanChanges({ events }: { events: PlanEvent[] }) {
  return (
    <section className="rounded-3xl border-2 border-violet-200 bg-violet-50 p-4">
      <h2 className="mb-2 flex items-center gap-2 text-sm font-black uppercase tracking-wide text-violet-700">
        <Compass className="size-4" /> Your plan changed
      </h2>
      <ul className="grid gap-2">
        {events.map((e) => (
          <li key={e.id} className="text-sm font-semibold text-ink-soft">
            {e.reason}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "Your sounds": how this session moved the learner's sound-area estimates. */
export function AreaChanges({ areas, confident = false }: { areas: AreaChange[]; confident?: boolean }) {
  return (
    <section>
      <h2 className="mb-3 text-sm font-black uppercase tracking-wide text-muted">{confident ? "Your speaking" : "Your sounds"}</h2>
      <ul className="grid gap-2">
        {areas.map((a) => {
          const t = TARGET_BY_ID[a.target];
          const delta = a.before === null ? null : a.after - a.before;
          return (
            <li key={a.target} className="flex items-center gap-3 rounded-2xl bg-canvas px-4 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-black">{t.name}</span>
                <span className="block truncate text-xs font-semibold text-muted">{t.example}</span>
              </span>
              <span className="text-sm font-black text-ink-soft">
                {a.before === null ? "First measure: " : `${a.before} → `}
                {a.after}
              </span>
              {delta !== null && delta !== 0 && (
                <span className={cx("flex items-center gap-0.5 text-xs font-black", delta > 0 ? "text-good-dark" : "text-bad-dark")}>
                  {delta > 0 ? <TrendingUp className="size-4" /> : <TrendingDown className="size-4" />}
                  {delta > 0 ? "+" : ""}
                  {delta}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs font-semibold text-muted">
        {confident
          ? "Every answer updates these. Speaking checks on new questions count the most."
          : "Every word you say updates these. Quick checks on new words count the most."}
      </p>
    </section>
  );
}

function StatTile({
  label,
  value,
  sub,
  tone,
  icon,
}: {
  label: string;
  value: string;
  sub?: string;
  tone: "brand" | "gold" | "flame";
  icon: React.ReactNode;
}) {
  const head = { brand: "bg-brand", gold: "bg-gold", flame: "bg-flame" }[tone];
  const text = { brand: "text-brand", gold: "text-gold-dark", flame: "text-flame" }[tone];
  const border = { brand: "border-brand", gold: "border-gold", flame: "border-flame" }[tone];
  return (
    <div className={cx("overflow-hidden rounded-2xl border-2 animate-pop", border)}>
      <div className={cx("flex items-center justify-center gap-1 py-1 text-[11px] font-black uppercase tracking-wider text-white", head)}>
        {icon}
        {label}
      </div>
      <div className="flex flex-col items-center px-2 py-3">
        <span className={cx("text-2xl font-black", text)}>{value}</span>
        {sub && <span className="mt-0.5 text-center text-[11px] font-extrabold text-muted">{sub}</span>}
      </div>
    </div>
  );
}

export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 text-sm font-extrabold text-muted hover:text-ink">
      <ArrowLeft className="size-4" /> {children}
    </Link>
  );
}
