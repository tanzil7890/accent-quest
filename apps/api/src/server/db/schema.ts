import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

/*
 * Accent Quest's per-learner record. Everything a learner does is kept so we can show
 * real progress over time (and, in aggregate, learn which sounds learners struggle with).
 * Voice recordings are never stored. Tutor calls are kept as text (what was said, the
 * feedback and the report) so the learner can review them; they can delete any call.
 */

const tz = { withTimezone: true } as const;

export const sessionMode = pgEnum("session_mode", ["practice", "exam", "review", "checkup", "booster", "story", "roleplay", "call"]);
export const scoringEngine = pgEnum("scoring_engine", ["azure", "browser", "none"]);
export const issueKind = pgEnum("issue_kind", ["sound", "skipped", "unclear"]);

/** One row per Clerk user: profile, settings and running totals. */
export const users = pgTable("users", {
  /** Clerk user ID. */
  id: text("id").primaryKey(),
  email: text("email"),
  name: text("name").notNull().default(""),
  language: text("language").notNull().default("en"),
  accent: text("accent").notNull().default("en-US"),
  dailyGoal: integer("daily_goal").notNull().default(100),
  /** IANA time zone: streaks and daily goals follow the learner's own midnight. */
  timezone: text("timezone").notNull().default("UTC"),
  /** Native language id: a starting guess for which sounds the check-up probes hardest. */
  nativeLanguage: text("native_language"),
  /** What they need English for most. */
  englishGoal: text("english_goal"),
  /** Field of work or study, for themed practice. */
  field: text("field"),
  /** Company accounts: "shared" lets the learner's organization admins see a progress summary; null = not asked yet. */
  orgSharing: text("org_sharing"),
  /** Courses they're taking, comma-separated ("accent", "confident"), and the one home opens on. */
  tracks: text("tracks").notNull().default("accent"),
  mainTrack: text("main_track").notNull().default("accent"),
  /** Role at work (founder, manager, …): which speaking situations come first. */
  role: text("role"),
  onboardedAt: timestamp("onboarded_at", tz),
  xpTotal: integer("xp_total").notNull().default(0),
  streakCurrent: integer("streak_current").notNull().default(0),
  streakBest: integer("streak_best").notNull().default(0),
  streakLastDay: date("streak_last_day", { mode: "string" }),
  createdAt: timestamp("created_at", tz).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", tz).notNull().defaultNow(),
});

/** Every completed practice session, graduation exam or daily review. */
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Null for daily review (mixes levels) and check-ups. */
    levelId: text("level_id"),
    mode: sessionMode("mode").notNull(),
    score: smallint("score").notNull(),
    xp: integer("xp").notNull(),
    itemCount: smallint("item_count").notNull(),
    /** Exams only. */
    passed: boolean("passed"),
    /** The learner's calendar day (their time zone) — what streaks count. */
    localDay: date("local_day", { mode: "string" }).notNull(),
    engine: scoringEngine("engine").notNull(),
    /** Check-ups: "quick", "full", "weekly" or "speaking". */
    checkupKind: text("checkup_kind"),
    /** Boosters: the focus area trained. Stories: the story id. Role-plays: the scenario. */
    focusTarget: text("focus_target"),
    completedAt: timestamp("completed_at", tz).notNull().defaultNow(),
  },
  (t) => [
    index("sessions_user_completed_idx").on(t.userId, t.completedAt),
    index("sessions_user_level_idx").on(t.userId, t.levelId),
  ],
);

/** Every scored exercise inside a session (the score that counted, after retries). */
export const attempts = pgTable(
  "attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Level the exercise belongs to (review sessions mix levels). */
    levelId: text("level_id").notNull(),
    exerciseId: text("exercise_id").notNull(),
    kind: text("kind").notNull(),
    target: text("target").notNull(),
    score: smallint("score").notNull(),
    tries: smallint("tries").notNull().default(1),
    /** Azure's breakdown (0-100); null when not measured. */
    accuracy: smallint("accuracy"),
    fluency: smallint("fluency"),
    completeness: smallint("completeness"),
    prosody: smallint("prosody"),
    engine: scoringEngine("engine").notNull(),
    /** "low" when the recording was too noisy or unclear to use for measuring progress. */
    quality: text("quality"),
    createdAt: timestamp("created_at", tz).notNull().defaultNow(),
  },
  (t) => [
    index("attempts_user_level_idx").on(t.userId, t.levelId, t.createdAt),
    index("attempts_session_idx").on(t.sessionId),
  ],
);

/** Each sound problem Azure detected: which sound, in which word, and what was heard instead. */
export const soundIssues = pgTable(
  "sound_issues",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => attempts.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    levelId: text("level_id").notNull(),
    word: text("word").notNull(),
    kind: issueKind("kind").notNull(),
    /** IPA of the target sound, e.g. "θ". */
    expected: text("expected"),
    /** IPA of what was heard instead, e.g. "s". */
    heard: text("heard"),
    createdAt: timestamp("created_at", tz).notNull().defaultNow(),
  },
  (t) => [
    index("sound_issues_user_sound_idx").on(t.userId, t.expected),
    index("sound_issues_user_created_idx").on(t.userId, t.createdAt),
  ],
);

/**
 * Every sound Azure scored in an attempt — the good ones too, not only the misses, so we
 * can show a sound improving. One row per sound and position in the word.
 */
export const phonemeScores = pgTable(
  "phoneme_scores",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => attempts.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** IPA, e.g. "θ". */
    phoneme: text("phoneme").notNull(),
    /** "start", "mid" or "end" of the word ("end" only for words of 3+ sounds). */
    position: text("position").notNull(),
    /** Average score of this sound in the attempt. */
    score: smallint("score").notNull(),
    count: smallint("count").notNull(),
    createdAt: timestamp("created_at", tz).notNull().defaultNow(),
  },
  (t) => [index("phoneme_scores_user_phoneme_idx").on(t.userId, t.phoneme, t.createdAt)],
);

/**
 * Current estimate per learner per sound area (see src/lib/targets.ts), updated every
 * session. Context "all" is the overall estimate; "word", "sentence" and "free" split it by
 * where the sound was said (a sound is only fixed when it holds up in free speech).
 */
export const soundMastery = pgTable(
  "sound_mastery",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    targetId: text("target_id").notNull(),
    context: text("context").notNull().default("all"),
    estimate: real("estimate").notNull(),
    /** Estimate after the first session that measured it. */
    baseline: real("baseline").notNull(),
    observations: integer("observations").notNull().default(0),
    /** Observations from check-up items (new material). */
    checks: integer("checks").notNull().default(0),
    lastSeen: timestamp("last_seen", tz).notNull().defaultNow(),
    /** Overall row only: learning stage (new → mastered) and when it first became stable. */
    stage: text("stage"),
    stableSince: timestamp("stable_since", tz),
    /** Spaced review once stable: Leitner box (0-4) and when the next check is due. */
    reviewBox: smallint("review_box"),
    reviewDue: timestamp("review_due", tz),
  },
  (t) => [primaryKey({ columns: [t.userId, t.targetId, t.context] })],
);

/** How we're currently teaching each focus area; changed by the weekly rules. */
export const focusState = pgTable(
  "focus_state",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    targetId: text("target_id").notNull(),
    method: text("method").notNull().default("standard"),
    methodSince: timestamp("method_since", tz),
    methodChanges: integer("method_changes").notNull().default(0),
    /** Focus items per lesson. */
    dose: smallint("dose").notNull().default(1),
    boosterDue: boolean("booster_due").notNull().default(false),
    flagged: boolean("flagged").notNull().default(false),
    /** A fresh explanation when the usual tip hasn't worked. */
    tip: text("tip"),
    /** The newest check-up the rules have already acted on. */
    checkedAt: timestamp("checked_at", tz),
    updatedAt: timestamp("updated_at", tz).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.targetId] })],
);

/** Every change to a learner's plan, with the reason shown to them. */
export const planEvents = pgTable(
  "plan_events",
  {
    id: uuid("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    targetId: text("target_id"),
    kind: text("kind").notNull(),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", tz).notNull().defaultNow(),
  },
  (t) => [index("plan_events_user_idx").on(t.userId, t.createdAt)],
);

/**
 * Practice sentences written by Claude for a field of work (shared by everyone in that
 * field) and checked against the CMU Pronouncing Dictionary before use.
 */
export const contentItems = pgTable(
  "content_items",
  {
    id: text("id").primaryKey(),
    field: text("field").notNull(),
    targetId: text("target_id").notNull(),
    /** "phrase" or "intonation". */
    kind: text("kind").notNull(),
    text: text("text").notNull().unique(),
    /** Intonation only: "rise" or "fall". */
    pattern: text("pattern"),
    /** Stories: which story, its title, and where this sentence sits (chapter 1-5, line 1-3). */
    storyId: text("story_id"),
    title: text("title"),
    chapter: smallint("chapter"),
    line: smallint("line"),
    model: text("model").notNull(),
    createdAt: timestamp("created_at", tz).notNull().defaultNow(),
  },
  (t) => [index("content_items_field_target_idx").on(t.field, t.targetId), index("content_items_story_idx").on(t.storyId)],
);

/** What each check-up measured: the learner's starting point and every later re-check. */
export const speechProfiles = pgTable(
  "speech_profiles",
  {
    id: uuid("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .unique()
      .references(() => sessions.id, { onDelete: "cascade" }),
    /** "quick", "full" or "weekly". */
    kind: text("kind").notNull().default("quick"),
    nativeLanguage: text("native_language"),
    englishGoal: text("english_goal"),
    overall: smallint("overall").notNull(),
    /** { [targetId]: { score, n } } */
    targets: jsonb("targets").notNull(),
    /** Weakest individual sounds: [{ phoneme, score, n }] */
    sounds: jsonb("sounds").notNull(),
    /** Full check-up: listening score per area. */
    hearing: jsonb("hearing"),
    /** Free-speech measurements (pace, pauses, clarity, rhythm, pitch range). */
    speech: jsonb("speech"),
    /** Shadowing score minus reading score. */
    imitation: smallint("imitation"),
    /** Items left out because the recording was too noisy. */
    dropped: smallint("dropped").notNull().default(0),
    /** Plain-language summary of what we heard (Claude), filled in after saving. */
    summary: text("summary"),
    createdAt: timestamp("created_at", tz).notNull().defaultNow(),
  },
  (t) => [index("speech_profiles_user_idx").on(t.userId, t.createdAt)],
);

/** Each version of a learner's personal course: level order, test-outs and focus areas. */
export const learningPlans = pgTable(
  "learning_plans",
  {
    id: uuid("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The check-up it was built from (later plan adjustments may have none). */
    profileId: uuid("profile_id").references(() => speechProfiles.id, { onDelete: "cascade" }),
    levelOrder: jsonb("level_order").notNull(),
    testOut: jsonb("test_out").notNull(),
    focus: jsonb("focus").notNull(),
    reasons: jsonb("reasons").notNull(),
    createdAt: timestamp("created_at", tz).notNull().defaultNow(),
  },
  (t) => [index("learning_plans_user_idx").on(t.userId, t.createdAt)],
);

/** Per learner, per level: baseline, best score, exam attempts and graduation date. */
export const levelProgress = pgTable(
  "level_progress",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    levelId: text("level_id").notNull(),
    baselineScore: smallint("baseline_score"),
    bestScore: smallint("best_score"),
    practiceCount: integer("practice_count").notNull().default(0),
    examAttempts: integer("exam_attempts").notNull().default(0),
    firstPracticedAt: timestamp("first_practiced_at", tz),
    lastPracticedAt: timestamp("last_practiced_at", tz),
    graduatedAt: timestamp("graduated_at", tz),
  },
  (t) => [primaryKey({ columns: [t.userId, t.levelId] })],
);

/** XP and sessions per learner per day: streaks, daily goals and the activity calendar. */
export const dailyActivity = pgTable(
  "daily_activity",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    xp: integer("xp").notNull().default(0),
    sessions: integer("sessions").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })],
);

/** Every set of AI coach notes, linked to the session it reviewed. */
export const coachNotes = pgTable(
  "coach_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .unique()
      .references(() => sessions.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    model: text("model").notNull(),
    summary: text("summary").notNull(),
    focus: jsonb("focus").notNull(),
    drills: jsonb("drills").notNull(),
    createdAt: timestamp("created_at", tz).notNull().defaultNow(),
  },
  (t) => [index("coach_notes_user_idx").on(t.userId, t.createdAt)],
);

/* ---------------- the AI tutor ---------------- */

/**
 * Every tutor call: the plan it followed, what was said (text only, never audio), the
 * feedback on each answer, the scores and the report. `status`: live → processing (the
 * report is being written) → ready, or failed.
 */
export const tutorCalls = pgTable(
  "tutor_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topic: text("topic").notNull(),
    /** What the learner typed before the call (the job for a mock interview). */
    details: text("details"),
    /** A course step: the course id and step index. */
    courseId: text("course_id"),
    courseStep: smallint("course_step"),
    status: text("status").notNull().default("live"),
    /** The learner's calendar day when the call started (daily minutes, streaks). */
    localDay: date("local_day", { mode: "string" }).notNull(),
    seconds: integer("seconds").notNull().default(0),
    plan: jsonb("plan").notNull(),
    /** Tutor lines and the learner's answers with their feedback and measures. */
    turns: jsonb("turns").notNull().default([]),
    skills: jsonb("skills"),
    overall: smallint("overall"),
    areas: jsonb("areas"),
    /** The written report (summary, mistakes, phrases…); null until ready or if it failed. */
    report: jsonb("report"),
    model: text("model"),
    startedAt: timestamp("started_at", tz).notNull().defaultNow(),
    endedAt: timestamp("ended_at", tz),
  },
  (t) => [index("tutor_calls_user_idx").on(t.userId, t.startedAt), index("tutor_calls_user_day_idx").on(t.userId, t.localDay)],
);

/**
 * What the tutor remembers about the learner: short notes it picked up in calls ("works in
 * sales", "has an interview on Friday"), their goal, and their course progress. The learner
 * can read and delete every note.
 */
export const tutorMemory = pgTable("tutor_memory", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** [{ id, text, at }] */
  notes: jsonb("notes").notNull().default([]),
  goal: text("goal"),
  goalDate: date("goal_date", { mode: "string" }),
  /** The course they're following, and steps done per course ({ courseId: n }). */
  courseId: text("course_id"),
  courses: jsonb("courses").notNull().default({}),
  /** How calls go: corrections style, tutor pace, live feedback (core/tutor.ts TutorSettings). */
  settings: jsonb("settings").notNull().default({}),
  updatedAt: timestamp("updated_at", tz).notNull().defaultNow(),
});

/** Phrases saved from calls (better ways to say things), reviewed out loud on a spaced schedule. */
export const tutorPhrases = pgTable(
  "tutor_phrases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    callId: uuid("call_id").references(() => tutorCalls.id, { onDelete: "set null" }),
    text: text("text").notNull(),
    /** What the learner said instead, if this came from a correction. */
    said: text("said"),
    note: text("note").notNull().default(""),
    box: smallint("box").notNull().default(0),
    dueDay: date("due_day", { mode: "string" }).notNull(),
    lastScore: smallint("last_score"),
    createdAt: timestamp("created_at", tz).notNull().defaultNow(),
  },
  (t) => [index("tutor_phrases_user_due_idx").on(t.userId, t.dueDay)],
);
