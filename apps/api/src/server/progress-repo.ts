import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import type {
  AppState,
  CheckupKind,
  FocusState,
  LearningPlan,
  LevelProgress,
  PlanEvent,
  SessionRecord,
  SoundContext,
  SpeechProfile,
  TeachingMethod,
  Track,
} from "@accent-quest/core/types";
import type { CoachNotes } from "@accent-quest/core/coach-types";
import { exerciseText, resolveExercise } from "@accent-quest/core/catalog";
import {
  applySession,
  emptyState,
  ProgressError,
  SKILL_HISTORY,
  type SessionEffects,
  type SessionInput,
  type SessionOutcome,
} from "@accent-quest/core/progress";
import { TARGETS } from "@accent-quest/core/targets";
import { getDb, schema } from "./db";

const {
  users,
  sessions,
  attempts,
  soundIssues,
  phonemeScores,
  soundMastery,
  speechProfiles,
  learningPlans,
  focusState,
  planEvents,
  contentItems,
  levelProgress,
  dailyActivity,
  coachNotes,
} = schema;
type UserRow = typeof users.$inferSelect;
type ProfileRow = typeof speechProfiles.$inferSelect;

/* ---------- time zones ---------- */

export function validTimezone(tz: string | null | undefined): string | null {
  if (!tz) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
}

/** The learner's calendar day (YYYY-MM-DD) in their own time zone. */
export function localDay(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: validTimezone(timezone) ?? "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/* ---------- reads ---------- */

/** Stored as an attempt's level for check-up items that aren't about one area (the passage). */
const CHECKUP_LEVEL = "checkup";

const areaOfPhoneme = (p: string | null) =>
  p ? (TARGETS.find((t) => "phonemes" in t.measure && t.measure.phonemes.includes(p))?.id ?? null) : null;

function toProfile(row: ProfileRow): SpeechProfile {
  return {
    id: row.id,
    at: row.createdAt.toISOString(),
    kind: row.kind as CheckupKind,
    overall: row.overall,
    targets: row.targets as SpeechProfile["targets"],
    sounds: row.sounds as SpeechProfile["sounds"],
    hearing: (row.hearing as SpeechProfile["hearing"]) ?? undefined,
    speech: (row.speech as SpeechProfile["speech"]) ?? null,
    imitation: row.imitation,
    dropped: row.dropped,
    summary: row.summary,
  };
}

/** Everything the app needs for one learner, in the same shape the UI already uses. */
export async function loadState(userId: string): Promise<{ state: AppState; user: UserRow } | null> {
  const db = getDb();
  const since = new Date(Date.now() - 21 * 24 * 60 * 60 * 1000);
  const [userRows, sessionRows, progressRows, dayRows, attemptRows, soundRows, profileRows, planRows, focusRows, eventRows, issueRows] =
    await db.batch([
      db.select().from(users).where(eq(users.id, userId)),
      db.select().from(sessions).where(eq(sessions.userId, userId)).orderBy(asc(sessions.completedAt)),
      db.select().from(levelProgress).where(eq(levelProgress.userId, userId)),
      db.select().from(dailyActivity).where(eq(dailyActivity.userId, userId)),
      db
        .select({ levelId: attempts.levelId, score: attempts.score, exerciseId: attempts.exerciseId, createdAt: attempts.createdAt })
        .from(attempts)
        .where(eq(attempts.userId, userId))
        .orderBy(desc(attempts.createdAt))
        .limit(1500),
      db.select().from(soundMastery).where(eq(soundMastery.userId, userId)),
      db.select().from(speechProfiles).where(eq(speechProfiles.userId, userId)).orderBy(desc(speechProfiles.createdAt)).limit(24),
      db.select().from(learningPlans).where(eq(learningPlans.userId, userId)).orderBy(desc(learningPlans.createdAt)).limit(1),
      db.select().from(focusState).where(eq(focusState.userId, userId)),
      db.select().from(planEvents).where(eq(planEvents.userId, userId)).orderBy(desc(planEvents.createdAt)).limit(50),
      db
        .select({ word: soundIssues.word, expected: soundIssues.expected, createdAt: soundIssues.createdAt })
        .from(soundIssues)
        .where(and(eq(soundIssues.userId, userId), eq(soundIssues.kind, "sound"), gte(soundIssues.createdAt, since)))
        .orderBy(desc(soundIssues.createdAt))
        .limit(80),
    ]);
  const user = userRows[0];
  if (!user) return null;

  const state = emptyState();
  state.profile = user.onboardedAt
    ? {
        name: user.name,
        language: "en",
        accent: "en-US",
        dailyGoal: user.dailyGoal,
        createdAt: user.createdAt.toISOString(),
        nativeLanguage: user.nativeLanguage,
        englishGoal: user.englishGoal,
        field: user.field,
        orgSharing: user.orgSharing === "shared" || user.orgSharing === "private" ? user.orgSharing : null,
        ...parseTracks(user.tracks, user.mainTrack),
        role: user.role,
      }
    : null;
  state.xp = user.xpTotal;
  state.streak = { current: user.streakCurrent, best: user.streakBest, lastDay: user.streakLastDay };

  for (const d of dayRows) state.days[d.day] = { xp: d.xp, sessions: d.sessions };

  const levels: Record<string, LevelProgress> = {};
  for (const s of sessionRows) {
    const record: SessionRecord = {
      id: s.id,
      at: s.completedAt.toISOString(),
      day: s.localDay,
      mode: s.mode,
      levelId: s.levelId,
      score: s.score,
      xp: s.xp,
      items: s.itemCount,
      passed: s.passed ?? undefined,
      kind: (s.checkupKind as CheckupKind | null) ?? undefined,
      target: s.focusTarget ?? undefined,
    };
    if (s.mode === "review") state.reviews.push(record);
    else if (s.mode === "booster") state.boosters.push(record);
    else if (s.levelId) (levels[s.levelId] ??= { sessions: [], graduatedAt: null }).sessions.push(record);
  }
  for (const p of progressRows) {
    (levels[p.levelId] ??= { sessions: [], graduatedAt: null }).graduatedAt = p.graduatedAt?.toISOString() ?? null;
  }
  state.levels = levels;

  // Most recent item scores per skill, oldest first; and when each exercise was last seen.
  for (const a of attemptRows) {
    state.seen[a.exerciseId] ??= a.createdAt.toISOString();
    if (a.levelId === CHECKUP_LEVEL) continue;
    const list = (state.skills[a.levelId] ??= []);
    if (list.length < SKILL_HISTORY) list.push(a.score);
  }
  for (const id of Object.keys(state.skills)) state.skills[id].reverse();

  for (const m of soundRows.filter((r) => r.context === "all")) {
    state.sounds[m.targetId] = {
      estimate: m.estimate,
      baseline: m.baseline,
      observations: m.observations,
      checks: m.checks,
      lastSeen: m.lastSeen.toISOString(),
      stage: m.stage,
      stableSince: m.stableSince?.toISOString() ?? null,
      reviewBox: m.reviewBox,
      reviewDue: m.reviewDue?.toISOString() ?? null,
      contexts: {},
    };
  }
  for (const m of soundRows.filter((r) => r.context !== "all")) {
    const all = state.sounds[m.targetId];
    if (all) all.contexts![m.context as SoundContext] = { estimate: m.estimate, observations: m.observations };
  }

  // Every check-up (oldest first) for trends; the latest quick or full one is the profile.
  state.checks = profileRows.map(toProfile).reverse();
  const latestProfile = [...state.checks].reverse().find((c) => c.kind === "quick" || c.kind === "full");
  const plan = planRows[0];
  if (latestProfile && plan) {
    state.speech = {
      profile: latestProfile,
      plan: {
        id: plan.id,
        at: plan.createdAt.toISOString(),
        order: plan.levelOrder as LearningPlan["order"],
        testOut: plan.testOut as LearningPlan["testOut"],
        focus: plan.focus as LearningPlan["focus"],
        reasons: plan.reasons as LearningPlan["reasons"],
      },
    };
  }

  for (const f of focusRows) {
    state.focus[f.targetId] = {
      method: f.method as TeachingMethod,
      methodSince: f.methodSince?.toISOString() ?? null,
      methodChanges: f.methodChanges,
      dose: f.dose,
      boosterDue: f.boosterDue,
      flagged: f.flagged,
      tip: f.tip,
      checkedAt: f.checkedAt?.toISOString() ?? null,
    };
  }
  state.events = eventRows.map((e) => ({
    id: e.id,
    at: e.createdAt.toISOString(),
    target: e.targetId,
    kind: e.kind as PlanEvent["kind"],
    reason: e.reason,
  }));

  const seenWords = new Set<string>();
  for (const i of issueRows) {
    const word = i.word.toLowerCase().replace(/[^a-z']/g, "");
    if (!word || seenWords.has(word)) continue;
    seenWords.add(word);
    state.trouble.push({ word, target: areaOfPhoneme(i.expected), at: i.createdAt.toISOString() });
    if (state.trouble.length >= 30) break;
  }

  // Practice sentences written for this learner's field (and the general pool).
  const fields = [...new Set([user.field ?? "general", "general"])];
  const content = await db
    .select()
    .from(contentItems)
    .where(inArray(contentItems.field, fields))
    .orderBy(desc(contentItems.createdAt))
    .limit(400);
  state.content = content.map((c) => ({
    id: c.id,
    field: c.field,
    target: c.targetId,
    kind: c.kind === "intonation" ? "intonation" : c.kind === "story" ? "story" : "phrase",
    text: c.text,
    pattern: c.pattern === "rise" || c.pattern === "fall" ? c.pattern : undefined,
    story:
      c.kind === "story" && c.storyId
        ? { id: c.storyId, title: c.title ?? "A short story", chapter: c.chapter ?? 1, line: c.line ?? 1 }
        : undefined,
  }));

  return { state, user };
}

/* ---------- writes ---------- */

export async function ensureUser(userId: string, info: { email: string | null; name: string }): Promise<void> {
  await getDb()
    .insert(users)
    .values({ id: userId, email: info.email, name: info.name })
    .onConflictDoNothing({ target: users.id });
}

export interface LearnerInfo {
  nativeLanguage?: string | null;
  englishGoal?: string | null;
  field?: string | null;
  orgSharing?: "shared" | "private" | null;
  tracks?: Track[];
  mainTrack?: Track;
  role?: string | null;
}

const TRACK_IDS: readonly Track[] = ["accent", "confident"];

/** Stored as "accent,confident"; always at least one course, and the main one is among them. */
export function parseTracks(raw: string | null | undefined, main: string | null | undefined): { tracks: Track[]; mainTrack: Track } {
  const tracks = TRACK_IDS.filter((t) => (raw ?? "").split(",").includes(t));
  const list = tracks.length ? tracks : (["accent"] as Track[]);
  const mainTrack = list.includes(main as Track) ? (main as Track) : list[0];
  return { tracks: list, mainTrack };
}

function trackColumns(info: LearnerInfo) {
  if (info.tracks === undefined && info.mainTrack === undefined) return {};
  const { tracks, mainTrack } = parseTracks((info.tracks ?? TRACK_IDS).join(","), info.mainTrack);
  return { tracks: tracks.join(","), mainTrack };
}

const learnerColumns = (info: LearnerInfo) => ({
  ...(info.nativeLanguage !== undefined ? { nativeLanguage: info.nativeLanguage } : {}),
  ...(info.englishGoal !== undefined ? { englishGoal: info.englishGoal } : {}),
  ...(info.field !== undefined ? { field: info.field } : {}),
  ...(info.orgSharing !== undefined ? { orgSharing: info.orgSharing } : {}),
  ...(info.role !== undefined ? { role: info.role } : {}),
  ...trackColumns(info),
});

export async function completeOnboarding(
  userId: string,
  input: { name: string; dailyGoal: number; timezone: string | null } & LearnerInfo,
): Promise<void> {
  const now = new Date();
  await getDb()
    .update(users)
    .set({
      ...(input.name.trim() ? { name: input.name.trim() } : {}),
      dailyGoal: input.dailyGoal,
      ...learnerColumns(input),
      ...(input.timezone ? { timezone: input.timezone } : {}),
      onboardedAt: sql`coalesce(${users.onboardedAt}, ${now.toISOString()}::timestamptz)`,
      updatedAt: now,
    })
    .where(eq(users.id, userId));
}

export async function updateProfile(
  userId: string,
  patch: { name?: string; dailyGoal?: number; timezone?: string | null } & LearnerInfo,
): Promise<void> {
  await getDb()
    .update(users)
    .set({
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.dailyGoal !== undefined ? { dailyGoal: patch.dailyGoal } : {}),
      ...learnerColumns(patch),
      ...(patch.timezone ? { timezone: patch.timezone } : {}),
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId));
}

/** Clears all progress but keeps the learner's profile and settings. */
export async function resetProgress(userId: string): Promise<void> {
  const db = getDb();
  await db.batch([
    // Cascades to attempts, sound issues, sound scores, coach notes, check-up profiles and their plans.
    db.delete(sessions).where(eq(sessions.userId, userId)),
    db.delete(learningPlans).where(eq(learningPlans.userId, userId)),
    db.delete(soundMastery).where(eq(soundMastery.userId, userId)),
    db.delete(focusState).where(eq(focusState.userId, userId)),
    db.delete(planEvents).where(eq(planEvents.userId, userId)),
    db.delete(levelProgress).where(eq(levelProgress.userId, userId)),
    db.delete(dailyActivity).where(eq(dailyActivity.userId, userId)),
    db
      .update(users)
      .set({ xpTotal: 0, streakCurrent: 0, streakBest: 0, streakLastDay: null, updatedAt: new Date() })
      .where(eq(users.id, userId)),
  ]);
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));
const sub = (v: number | null | undefined) => (typeof v === "number" ? clamp(v, 0, 100) : null);

const focusRow = (userId: string, target: string, fs: FocusState, now: Date) => ({
  userId,
  targetId: target,
  method: fs.method,
  methodSince: fs.methodSince ? new Date(fs.methodSince) : null,
  methodChanges: fs.methodChanges,
  dose: fs.dose,
  boosterDue: fs.boosterDue,
  flagged: fs.flagged,
  tip: fs.tip,
  checkedAt: fs.checkedAt ? new Date(fs.checkedAt) : null,
  updatedAt: now,
});

/**
 * Record a finished session. XP, streak, graduation, sound estimates and plan changes are
 * computed here from the stored history, and every row is written in one atomic batch.
 */
export async function recordSession(
  userId: string,
  input: SessionInput,
  timezone: string | null,
): Promise<{ state: AppState; outcome: SessionOutcome; effects: SessionEffects }> {
  const loaded = await loadState(userId);
  if (!loaded?.state.profile) throw new ProgressError("Finish setting up your profile first.");

  const tz = timezone ?? loaded.user.timezone;
  const now = new Date();
  const today = localDay(tz, now);
  const id = randomUUID();
  // Also checks every exercise is real and allowed in this kind of session.
  const { state, outcome, effects } = applySession(loaded.state, input, { now, today, id, newId: randomUUID });
  const rec = outcome.record;

  const engines = new Set(input.results.map((r) => r.engine ?? "none"));
  const engine = engines.has("azure") ? "azure" : engines.has("browser") ? "browser" : "none";

  const attemptRows: (typeof attempts.$inferInsert)[] = [];
  const issueRows: (typeof soundIssues.$inferInsert)[] = [];
  const phonemeRows: (typeof phonemeScores.$inferInsert)[] = [];
  for (const r of input.results) {
    const { ex, levelId, target } = resolveExercise(r.exerciseId, loaded.state.content)!;
    const attemptLevel = levelId ?? target ?? CHECKUP_LEVEL;
    const attemptId = randomUUID();
    attemptRows.push({
      id: attemptId,
      sessionId: id,
      userId,
      levelId: attemptLevel,
      exerciseId: ex.id,
      kind: ex.kind,
      target: exerciseText(ex).slice(0, 300),
      score: clamp(r.score, 0, 100),
      tries: clamp(r.tries ?? 1, 0, 10),
      accuracy: sub(r.subscores?.accuracy),
      fluency: sub(r.subscores?.fluency),
      completeness: sub(r.subscores?.completeness),
      prosody: sub(r.subscores?.prosody),
      engine: r.engine ?? "none",
      quality: r.quality ?? null,
      createdAt: now,
    });
    for (const issue of (r.issues ?? []).slice(0, 10)) {
      issueRows.push({
        attemptId,
        userId,
        levelId: attemptLevel,
        word: issue.word.slice(0, 80),
        kind: issue.kind,
        expected: issue.expected?.slice(0, 8) ?? null,
        heard: issue.heard?.slice(0, 8) ?? null,
        createdAt: now,
      });
    }
    for (const ph of r.phonemes ?? []) {
      phonemeRows.push({
        attemptId,
        userId,
        phoneme: ph.p,
        position: ph.pos,
        score: clamp(ph.s, 0, 100),
        count: clamp(ph.n, 1, 100),
        createdAt: now,
      });
    }
  }

  const db = getDb();
  // Sound estimates move by new = A·stored + C, so a concurrent save can't be lost.
  const soundWrites = effects.sounds.map((u) =>
    db
      .insert(soundMastery)
      .values({
        userId,
        targetId: u.target,
        context: u.context,
        estimate: u.fresh.estimate,
        baseline: u.fresh.baseline,
        observations: u.fresh.observations,
        checks: u.fresh.checks,
        lastSeen: now,
        stage: u.stage ?? null,
        stableSince: u.stableSince ? new Date(u.stableSince) : null,
        reviewBox: u.reviewBox ?? null,
        reviewDue: u.reviewDue ? new Date(u.reviewDue) : null,
      })
      .onConflictDoUpdate({
        target: [soundMastery.userId, soundMastery.targetId, soundMastery.context],
        set: {
          estimate: sql`${u.A}::real * ${soundMastery.estimate} + ${u.C}::real`,
          observations: sql`${soundMastery.observations} + ${u.steps}`,
          checks: sql`${soundMastery.checks} + ${u.checks}`,
          lastSeen: sql`excluded.last_seen`,
          ...(u.context === "all"
            ? {
                stage: sql`excluded.stage`,
                stableSince: sql`excluded.stable_since`,
                reviewBox: sql`excluded.review_box`,
                reviewDue: sql`excluded.review_due`,
              }
            : {}),
        },
      }),
  );

  const focusWrites = [
    ...Object.entries(effects.focus.upsert).map(([target, fs]) => {
      const row = focusRow(userId, target, fs, now);
      const set = {
        method: row.method,
        methodSince: row.methodSince,
        methodChanges: row.methodChanges,
        dose: row.dose,
        boosterDue: row.boosterDue,
        flagged: row.flagged,
        tip: row.tip,
        checkedAt: row.checkedAt,
        updatedAt: row.updatedAt,
      };
      return db.insert(focusState).values(row).onConflictDoUpdate({ target: [focusState.userId, focusState.targetId], set });
    }),
    ...(effects.focus.remove.length
      ? [db.delete(focusState).where(and(eq(focusState.userId, userId), inArray(focusState.targetId, effects.focus.remove)))]
      : []),
  ];

  // Review schedule changes for areas this session didn't otherwise measure.
  const reviewWrites = effects.reviews.map((r) =>
    db
      .update(soundMastery)
      .set({ reviewBox: r.reviewBox, reviewDue: r.reviewDue ? new Date(r.reviewDue) : null })
      .where(and(eq(soundMastery.userId, userId), eq(soundMastery.targetId, r.target), eq(soundMastery.context, "all"))),
  );

  // A reordered plan (a stalled area's level pulled forward), outside a check-up.
  const reorderWrites =
    effects.plan && !effects.profile && state.speech
      ? [
          db.insert(learningPlans).values({
            id: effects.plan.id,
            userId,
            profileId: state.speech.profile.id,
            levelOrder: effects.plan.order,
            testOut: effects.plan.testOut,
            focus: effects.plan.focus,
            reasons: effects.plan.reasons,
            createdAt: now,
          }),
        ]
      : [];

  const eventWrites = effects.events.length
    ? [
        db.insert(planEvents).values(
          effects.events.map((e) => ({ id: e.id, userId, targetId: e.target, kind: e.kind, reason: e.reason.slice(0, 500), createdAt: now })),
        ),
      ]
    : [];

  const profile = effects.profile;
  const checkupWrites = profile
    ? [
        db.insert(speechProfiles).values({
          id: profile.id,
          userId,
          sessionId: id,
          kind: profile.kind,
          nativeLanguage: loaded.user.nativeLanguage,
          englishGoal: loaded.user.englishGoal,
          overall: profile.overall,
          targets: profile.targets,
          sounds: profile.sounds,
          hearing: profile.hearing ?? null,
          speech: profile.speech ?? null,
          imitation: profile.imitation ?? null,
          dropped: profile.dropped ?? 0,
          createdAt: now,
        }),
        ...(effects.plan
          ? [
              db.insert(learningPlans).values({
                id: effects.plan.id,
                userId,
                profileId: profile.id,
                levelOrder: effects.plan.order,
                testOut: effects.plan.testOut,
                focus: effects.plan.focus,
                reasons: effects.plan.reasons,
                createdAt: now,
              }),
            ]
          : []),
      ]
    : [];

  const isPractice = input.mode === "practice";
  const isExam = input.mode === "exam";
  await db.batch([
    db.insert(sessions).values({
      id,
      userId,
      levelId: rec.levelId,
      mode: rec.mode,
      score: rec.score,
      xp: rec.xp,
      itemCount: rec.items,
      passed: rec.passed ?? null,
      localDay: today,
      engine,
      checkupKind: rec.kind ?? null,
      focusTarget: rec.target ?? null,
      completedAt: now,
    }),
    db.insert(attempts).values(attemptRows),
    ...(issueRows.length ? [db.insert(soundIssues).values(issueRows)] : []),
    ...(phonemeRows.length ? [db.insert(phonemeScores).values(phonemeRows)] : []),
    ...soundWrites,
    ...checkupWrites,
    ...focusWrites,
    ...eventWrites,
    ...reviewWrites,
    ...reorderWrites,
    db
      .update(users)
      .set({
        xpTotal: sql`${users.xpTotal} + ${rec.xp}`,
        streakCurrent: state.streak.current,
        streakBest: sql`greatest(${users.streakBest}, ${state.streak.current})`,
        streakLastDay: today,
        timezone: tz,
        updatedAt: now,
      })
      .where(eq(users.id, userId)),
    db
      .insert(dailyActivity)
      .values({ userId, day: today, xp: rec.xp, sessions: 1 })
      .onConflictDoUpdate({
        target: [dailyActivity.userId, dailyActivity.day],
        set: {
          xp: sql`${dailyActivity.xp} + excluded.xp`,
          sessions: sql`${dailyActivity.sessions} + excluded.sessions`,
        },
      }),
    ...(rec.levelId
      ? [
          db
            .insert(levelProgress)
            .values({
              userId,
              levelId: rec.levelId,
              baselineScore: isPractice ? rec.score : null,
              bestScore: rec.score,
              practiceCount: isPractice ? 1 : 0,
              examAttempts: isExam ? 1 : 0,
              firstPracticedAt: now,
              lastPracticedAt: now,
              graduatedAt: rec.passed ? now : null,
            })
            .onConflictDoUpdate({
              target: [levelProgress.userId, levelProgress.levelId],
              set: {
                baselineScore: sql`coalesce(${levelProgress.baselineScore}, excluded.baseline_score)`,
                bestScore: sql`greatest(${levelProgress.bestScore}, excluded.best_score)`,
                practiceCount: sql`${levelProgress.practiceCount} + excluded.practice_count`,
                examAttempts: sql`${levelProgress.examAttempts} + excluded.exam_attempts`,
                lastPracticedAt: sql`excluded.last_practiced_at`,
                graduatedAt: sql`coalesce(${levelProgress.graduatedAt}, excluded.graduated_at)`,
              },
            }),
        ]
      : []),
  ]);

  return { state, outcome, effects };
}

/** Keep the coach's advice with the session it reviewed (only the owner's sessions). */
export async function saveCoachNotes(userId: string, sessionId: string, notes: CoachNotes, model: string) {
  const db = getDb();
  const [owned] = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)));
  if (!owned) return;
  await db
    .insert(coachNotes)
    .values({ sessionId, userId, model, summary: notes.summary, focus: notes.focus, drills: notes.drills })
    .onConflictDoNothing({ target: coachNotes.sessionId });
}
