import { and, asc, desc, eq, lte, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { SkillScores, TutorPlan } from "@accent-quest/core/tutor";
import { reviewPhrase, settingsOf } from "@accent-quest/core/tutor";
import type { CallStory, MemoryNote, StoredCall, StoredMemory, StoredPhrase, StoredTurn } from "@accent-quest/core/tutor-views";
import { emptyMemory } from "@accent-quest/core/tutor-views";
import { getDb, schema } from "./db";

/*
 * Saved tutor calls (text only), what the tutor remembers, and saved phrases.
 */

const { tutorCalls, tutorMemory, tutorPhrases } = schema;
type CallRow = typeof tutorCalls.$inferSelect;

/** A call still marked live this long after it started was cut off (server restart). */
const STALE_LIVE_MS = 30 * 60_000;

function toCall(r: CallRow): StoredCall {
  const stale = r.status === "live" && Date.now() - r.startedAt.getTime() > STALE_LIVE_MS;
  return {
    id: r.id,
    topic: r.topic,
    details: r.details,
    courseId: r.courseId,
    courseStep: r.courseStep,
    status: stale ? "failed" : (r.status as StoredCall["status"]),
    localDay: r.localDay,
    seconds: r.seconds,
    plan: r.plan as TutorPlan,
    turns: (r.turns ?? []) as StoredTurn[],
    skills: (r.skills ?? null) as SkillScores | null,
    overall: r.overall,
    areas: (r.areas ?? null) as Record<string, number> | null,
    report: (r.report ?? null) as CallStory | null,
    startedAt: r.startedAt.toISOString(),
  };
}

export async function createCall(
  userId: string,
  c: { topic: string; details: string | null; courseId: string | null; courseStep: number | null; localDay: string; plan: TutorPlan },
): Promise<string> {
  const id = randomUUID();
  await getDb()
    .insert(tutorCalls)
    .values({ id, userId, ...c, status: "live" });
  return id;
}

/** Save what's known when the call ends (the report follows). */
export async function endCall(id: string, c: { status: "processing" | "failed"; seconds: number; turns: StoredTurn[] }) {
  await getDb()
    .update(tutorCalls)
    .set({ status: c.status, seconds: c.seconds, turns: c.turns, endedAt: new Date() })
    .where(eq(tutorCalls.id, id));
}

export async function saveReport(
  id: string,
  r: { status: "ready" | "failed"; turns: StoredTurn[]; skills: SkillScores | null; overall: number | null; areas: Record<string, number> | null; report: CallStory | null; model: string | null },
) {
  await getDb().update(tutorCalls).set(r).where(eq(tutorCalls.id, id));
}

/** The learner's calls, newest first. */
export async function recentCalls(userId: string, limit = 20): Promise<StoredCall[]> {
  const rows = await getDb().select().from(tutorCalls).where(eq(tutorCalls.userId, userId)).orderBy(desc(tutorCalls.startedAt)).limit(limit);
  return rows.map(toCall);
}

export async function getCall(userId: string, id: string): Promise<StoredCall | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await getDb()
    .select()
    .from(tutorCalls)
    .where(and(eq(tutorCalls.id, id), eq(tutorCalls.userId, userId)));
  return row ? toCall(row) : null;
}

/** The scored call before this one (for "since last time"). */
export async function callBefore(userId: string, c: StoredCall): Promise<StoredCall | null> {
  const rows = await getDb()
    .select()
    .from(tutorCalls)
    .where(and(eq(tutorCalls.userId, userId), eq(tutorCalls.status, "ready"), sql`${tutorCalls.startedAt} < ${c.startedAt}`))
    .orderBy(desc(tutorCalls.startedAt))
    .limit(1);
  return rows[0] ? toCall(rows[0]) : null;
}

export async function deleteCall(userId: string, id: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
  const rows = await getDb()
    .delete(tutorCalls)
    .where(and(eq(tutorCalls.id, id), eq(tutorCalls.userId, userId)))
    .returning({ id: tutorCalls.id });
  return rows.length > 0;
}

/** Seconds of calls on the learner's day (the daily free time). */
export async function usedSeconds(userId: string, day: string): Promise<number> {
  const [row] = await getDb()
    .select({ s: sql<number>`coalesce(sum(${tutorCalls.seconds}), 0)::int` })
    .from(tutorCalls)
    .where(and(eq(tutorCalls.userId, userId), eq(tutorCalls.localDay, day)));
  return Number(row?.s ?? 0);
}

/* ---------------- memory ---------------- */

export async function getMemory(userId: string): Promise<StoredMemory> {
  const [row] = await getDb().select().from(tutorMemory).where(eq(tutorMemory.userId, userId));
  if (!row) return emptyMemory();
  return {
    notes: (row.notes ?? []) as MemoryNote[],
    goal: row.goal,
    goalDate: row.goalDate,
    courseId: row.courseId,
    courses: (row.courses ?? {}) as Record<string, number>,
    settings: settingsOf(row.settings),
  };
}

export async function saveMemory(userId: string, m: StoredMemory) {
  const values = { notes: m.notes, goal: m.goal, goalDate: m.goalDate, courseId: m.courseId, courses: m.courses, settings: m.settings, updatedAt: new Date() };
  await getDb()
    .insert(tutorMemory)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: tutorMemory.userId, set: values });
}

/** Most notes kept: the oldest go first. */
export const MAX_NOTES = 30;

export function addNotes(m: StoredMemory, texts: string[], at: Date): StoredMemory {
  const known = new Set(m.notes.map((n) => n.text.toLowerCase()));
  const fresh = texts.filter((t) => t && !known.has(t.toLowerCase())).map((text) => ({ id: randomUUID().slice(0, 8), text, at: at.toISOString() }));
  return { ...m, notes: [...m.notes, ...fresh].slice(-MAX_NOTES) };
}

/* ---------------- phrases ---------------- */

type PhraseRow = typeof tutorPhrases.$inferSelect;
const toPhrase = (r: PhraseRow): StoredPhrase => ({
  id: r.id,
  callId: r.callId,
  text: r.text,
  said: r.said,
  note: r.note,
  box: r.box,
  dueDay: r.dueDay,
  lastScore: r.lastScore,
});

/** Most phrases kept per learner. */
export const MAX_PHRASES = 300;

export async function allPhrases(userId: string): Promise<StoredPhrase[]> {
  const rows = await getDb().select().from(tutorPhrases).where(eq(tutorPhrases.userId, userId)).orderBy(asc(tutorPhrases.dueDay)).limit(MAX_PHRASES);
  return rows.map(toPhrase);
}

export async function duePhrases(userId: string, today: string, limit = 20): Promise<StoredPhrase[]> {
  const rows = await getDb()
    .select()
    .from(tutorPhrases)
    .where(and(eq(tutorPhrases.userId, userId), lte(tutorPhrases.dueDay, today)))
    .orderBy(asc(tutorPhrases.dueDay))
    .limit(limit);
  return rows.map(toPhrase);
}

export async function countPhrases(userId: string): Promise<number> {
  const [row] = await getDb()
    .select({ n: sql<number>`count(*)::int` })
    .from(tutorPhrases)
    .where(eq(tutorPhrases.userId, userId));
  return Number(row?.n ?? 0);
}

/** Save new phrases (skipping ones already saved), due tomorrow. */
export async function addPhrases(userId: string, callId: string, phrases: { text: string; said: string | null; note: string }[], dueDay: string) {
  if (!phrases.length) return;
  const existing = new Set((await allPhrases(userId)).map((p) => p.text.toLowerCase()));
  const fresh = phrases.filter((p) => {
    const k = p.text.toLowerCase();
    if (!p.text || existing.has(k)) return false;
    existing.add(k);
    return true;
  });
  if (!fresh.length) return;
  await getDb()
    .insert(tutorPhrases)
    .values(fresh.map((p) => ({ userId, callId, text: p.text, said: p.said, note: p.note, box: 0, dueDay })));
}

export async function reviewPhraseRow(userId: string, id: string, score: number, today: string): Promise<StoredPhrase | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await getDb()
    .select()
    .from(tutorPhrases)
    .where(and(eq(tutorPhrases.id, id), eq(tutorPhrases.userId, userId)));
  if (!row) return null;
  const next = reviewPhrase(row.box, score, today);
  const [updated] = await getDb()
    .update(tutorPhrases)
    .set({ box: next.box, dueDay: next.due, lastScore: Math.round(score) })
    .where(eq(tutorPhrases.id, id))
    .returning();
  return toPhrase(updated);
}

export async function deletePhrase(userId: string, id: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
  const rows = await getDb()
    .delete(tutorPhrases)
    .where(and(eq(tutorPhrases.id, id), eq(tutorPhrases.userId, userId)))
    .returning({ id: tutorPhrases.id });
  return rows.length > 0;
}
