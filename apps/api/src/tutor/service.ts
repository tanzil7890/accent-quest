import { coachTargets, soundLevels } from "@accent-quest/core/accent-coach";
import { callAreas, callResults, levelOf, overallScore, skillScores, TOPIC_BY_ID, TUTOR, type TutorSettings } from "@accent-quest/core/tutor";
import { nextPlan } from "@accent-quest/core/tutor-views";
import { followUp } from "../server/followups";
import { hasDatabase } from "../server/http";
import { loadState, localDay, recordSession } from "../server/progress-repo";
import { REPORT_MODEL, writeStory, type CallContext } from "../server/tutor-ai";
import {
  addNotes,
  addPhrases,
  createCall,
  duePhrases,
  endCall,
  getCall,
  getMemory,
  recentCalls,
  saveMemory,
  saveReport,
  usedSeconds,
} from "../server/tutor-repo";
import type { FinishInput, Prepared } from "./call";
import type { TutorErrorCode } from "@accent-quest/core/contract";
import { addDays } from "@accent-quest/core/dates";

/*
 * Before a call: plan it from the learner's last calls, memory and saved phrases, and check
 * today's free time. After it: write the report, save new phrases and memory notes, move
 * their course on, and record the call as a session so it counts for the streak and feeds
 * the accent and Clear & Confident plans.
 */

/** Free call minutes per day (TUTOR_DAILY_MINUTES overrides the default). */
export function dailyMinutes(): number {
  const n = Number(process.env.TUTOR_DAILY_MINUTES);
  return Number.isFinite(n) && n > 0 ? Math.min(240, n) : TUTOR.dailyMinutes;
}

/** "B1 (intermediate)" from the latest scored call, for pitching the tutor's words. */
export function levelLabel(overall: number | null | undefined): string | null {
  if (overall === null || overall === undefined) return null;
  const l = levelOf(overall);
  return `${l.id} (${l.name.toLowerCase()})`;
}

export async function prepareCall(userId: string, topic: string, details: string | null): Promise<Prepared | { error: TutorErrorCode; message?: string }> {
  if (!hasDatabase()) return { error: "not-configured" };
  const loaded = await loadState(userId);
  if (!loaded?.state.profile) return { error: "no-profile" };
  const { state, user } = loaded;
  const today = localDay(user.timezone);
  const [calls, memory, due, used] = await Promise.all([recentCalls(userId, 12), getMemory(userId), duePhrases(userId, today, 10), usedSeconds(userId, today)]);
  const left = dailyMinutes() * 60 - used;
  if (left < 60) return { error: "limit" };
  if (TOPIC_BY_ID[topic]?.ask && !details?.trim()) return { error: "bad-request", message: "Tell me about the job first." };

  const plan = nextPlan(state, { calls, memory, duePhrases: due.map((p) => p.text), today });
  // Accent coaching: the sounds to start with (saved with the plan, so the report can compare).
  plan.sounds = coachTargets(state);
  // The learner picked something else: keep the focus, drop the course step unless it's that one.
  if (plan.topic !== topic) {
    plan.topic = topic;
    if (plan.course) plan.course = null;
  }
  const latest = calls.find((c) => c.status === "ready" && c.overall !== null);
  const maxSeconds = Math.min(TUTOR.maxCallSeconds, left);
  const ctx: CallContext = {
    learner: state.profile?.name ?? "",
    topic,
    details: details?.trim() || null,
    plan,
    notes: memory.notes,
    goal: memory.goal ? { text: memory.goal, date: memory.goalDate } : null,
    level: levelLabel(latest?.overall),
    minutes: Math.round(maxSeconds / 60),
    settings: memory.settings,
    soundLevels: soundLevels(state),
  };
  const callId = await createCall(userId, {
    topic,
    details: ctx.details,
    courseId: plan.course?.id ?? null,
    courseStep: plan.course?.step ?? null,
    localDay: today,
    plan,
  });
  return { callId, ctx, maxSeconds, focusArea: plan.focus.skill === "confidence" ? plan.focus.id : null };
}

/** A plain-text summary of what was measured, for the report writer. */
function measuredLine(turns: FinishInput["turns"]): string {
  const ms = turns.filter((t) => t.who === "you" && t.measure).map((t) => t.measure!);
  const words = ms.reduce((a, m) => a + m.words, 0);
  const seconds = ms.reduce((a, m) => a + m.seconds, 0);
  const fillers = ms.reduce((a, m) => a + m.fillers.length, 0);
  const hedges = ms.reduce((a, m) => a + m.hedges.length, 0);
  const acc = ms.filter((m) => m.accuracy !== null);
  const pron = acc.length ? Math.round(acc.reduce((a, m) => a + m.accuracy!, 0) / acc.length) : null;
  return `${ms.length} answers, ${words} words, ${seconds ? Math.round((words / seconds) * 60) : "?"} words a minute, ${fillers} filler words, ${hedges} softeners, pronunciation ${pron ?? "not measured"}.`;
}

function transcriptText(turns: FinishInput["turns"]): string {
  return turns
    .map((t) => {
      if (t.who === "tutor") return `Tutor: ${t.text}`;
      if (t.practice?.sound)
        return `Learner (sound drill for ${t.practice.sound.name}: ${t.practice.sound.words.map((w) => `${w.word} ${w.ok ? "clear" : w.heard ? `missed, sounded like ${w.heard}` : "missed"}`).join(", ")})`;
      if (t.practice) return `Learner (practising the better version “${t.practice.target}”): ${t.text} [${t.practice.matched}/${t.practice.total} words]`;
      const fixes = t.feedback?.fixes.map((f) => `“${f.wrong}” → “${f.right}” (${f.kind})`).join("; ");
      return `Learner: ${t.text}${fixes ? `\n  [corrections: ${fixes}]` : ""}${t.feedback?.better ? `\n  [better: ${t.feedback.better}]` : ""}`;
    })
    .join("\n");
}

export async function finishCall(input: FinishInput): Promise<void> {
  const { userId, callId, turns, seconds } = input;
  const answered = turns.filter((t) => t.who === "you" && t.measure);
  if (!answered.length) {
    await endCall(callId, { status: "failed", seconds, turns });
    return;
  }
  const full = seconds >= TUTOR.minReportSeconds;
  await endCall(callId, { status: "processing", seconds, turns });

  const measures = answered.map((t) => t.measure!);
  const memory = await getMemory(userId);
  const story = full
    ? await writeStory({
        learner: input.ctx.learner,
        topic: input.ctx.topic,
        focus: input.ctx.plan.focus.label,
        measured: measuredLine(turns),
        knownNotes: memory.notes.map((n) => n.text),
        transcript: transcriptText(turns),
      }).catch((err) => {
        console.warn("[tutor] report failed:", (err as Error).message);
        return null;
      })
    : null;

  const learnerText = answered.map((t) => t.text).join(" ");
  const skills = full ? skillScores(measures, story?.vocabulary.label ?? null, learnerText) : null;
  const overall = skills ? overallScore(skills) : null;
  const areas = callAreas(measures);
  await saveReport(callId, { status: "ready", turns, skills, overall, areas, report: story, model: story ? REPORT_MODEL : null });

  const call = await getCall(userId, callId);
  const loaded = await loadState(userId);
  const today = localDay(loaded?.user.timezone ?? "UTC");

  // Phrases worth learning: the report's picks, and the most important corrections.
  if (story) {
    const fromFixes = story.mistakes.flatMap((m) => m.examples.slice(0, 1).map((e) => ({ text: e.right, said: e.wrong, note: m.rule })));
    await addPhrases(
      userId,
      callId,
      [...story.phrases.map((p) => ({ text: p.text, said: null, note: p.note })), ...fromFixes.slice(0, 2)],
      addDays(today, 1),
    ).catch((err) => console.warn("[tutor] saving phrases failed:", (err as Error).message));
  }

  // Memory: new notes, and the course step done.
  let next = story ? addNotes(memory, story.notes, new Date()) : memory;
  if (call?.courseId && call.courseStep !== null && full && (next.courses[call.courseId] ?? 0) === call.courseStep) {
    next = { ...next, courses: { ...next.courses, [call.courseId]: call.courseStep + 1 } };
  }
  if (next !== memory) await saveMemory(userId, next).catch((err) => console.warn("[tutor] saving memory failed:", (err as Error).message));

  // Count it as a session: XP, streak, and real-speech measurements for the plans.
  const results = callResults(input.assessments, areas);
  if (results.length && loaded?.state.profile) {
    try {
      const { state, effects } = await recordSession(userId, { mode: "call", levelId: null, results, target: input.ctx.topic }, null);
      void followUp(userId, state, effects).catch((err) => console.warn("[follow-up]", err));
    } catch (err) {
      console.warn("[tutor] recording the session failed:", (err as Error).message);
    }
  }
}

/** Remember call settings changed during a call. */
export async function saveCallSettings(userId: string, settings: TutorSettings): Promise<void> {
  const memory = await getMemory(userId);
  await saveMemory(userId, { ...memory, settings });
}
