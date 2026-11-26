export type ExerciseKind =
  | "listen"
  | "word"
  | "phrase"
  | "stress"
  | "intonation"
  | "choice"
  | "talk"
  | "odd"
  | "answer"
  | "deliver"
  | "reframe";

interface BaseExercise {
  id: string;
  tip?: string;
}

/** Ear training: we play one word of a minimal pair, learner picks which one. */
export interface ListenExercise extends BaseExercise {
  kind: "listen";
  pair: [string, string];
  ipa?: [string, string];
}

/** Say a single word. If `contrast` is set and we hear it instead, that's a miss. */
export interface WordExercise extends BaseExercise {
  kind: "word";
  word: string;
  contrast?: string;
  ipa?: string;
  hint?: string;
}

/** Repeat a phrase or sentence after the model. */
export interface PhraseExercise extends BaseExercise {
  kind: "phrase";
  text: string;
  hint?: string;
}

/** Listen and tap the stressed syllable. */
export interface StressExercise extends BaseExercise {
  kind: "stress";
  word: string;
  label?: string;
  syllables: string[];
  stressed: number;
  audioText?: string;
}

/** Say a sentence with a rising or falling melody — scored with pitch tracking. */
export interface IntonationExercise extends BaseExercise {
  kind: "intonation";
  text: string;
  pattern: "rise" | "fall";
}

/** Multiple-choice knowledge check. */
export interface ChoiceExercise extends BaseExercise {
  kind: "choice";
  question: string;
  options: string[];
  answer: number;
  explain: string;
  audioText?: string;
}

/**
 * Free speech: answer a question in your own words (20-60 seconds). Scored by Azure without
 * a script: sounds, fluency, rhythm, melody and pace in real speech. The question shown can
 * come from the AI interviewer; `prompt` is the fallback.
 */
export interface TalkExercise extends BaseExercise {
  kind: "talk";
  prompt: string;
}

/** Ear training: hear three words, find the one with a different sound. */
export interface OddExercise extends BaseExercise {
  kind: "odd";
  words: string[];
  /** Index of the odd one out. */
  answer: number;
  explain: string;
}

/*
 * Clear & Confident track. All three are spoken freely (no script scoring) and measured for
 * how they're said: point first, concise, confident words, fillers, pace, endings, variety.
 */

/** Answer a question out loud, inside a time limit. */
export interface AnswerExercise extends BaseExercise {
  kind: "answer";
  prompt: string;
  /** Time limit in seconds (the countdown the learner sees). */
  seconds: number;
  /** A strong example answer, shown (and playable) after they've answered. */
  model?: string;
  /** What this question is practising, in a few words ("Bottom line first"). */
  aim?: string;
}

/**
 * Read a short script out loud with authority. " / " in the text marks a silent pause
 * (pause drills): we check the learner really paused there.
 */
export interface DeliverExercise extends BaseExercise {
  kind: "deliver";
  text: string;
  /** Delivery note shown before they start ("Pause after each number."). */
  aim?: string;
}

/** Say a weak, hedging sentence the strong way. */
export interface ReframeExercise extends BaseExercise {
  kind: "reframe";
  weak: string;
  /** One strong version, shown afterwards. */
  model: string;
}

export type Exercise =
  | AnswerExercise
  | DeliverExercise
  | ReframeExercise
  | OddExercise
  | ListenExercise
  | WordExercise
  | PhraseExercise
  | StressExercise
  | IntonationExercise
  | ChoiceExercise
  | TalkExercise;

export type PhaseColor = "sky" | "violet" | "amber" | "emerald";

/** The two courses: accent training, and speaking clearly with authority. */
export type Track = "accent" | "confident";

export interface Phase {
  id: string;
  track?: Track;
  number: number;
  title: string;
  description: string;
  color: PhaseColor;
}

export interface Level {
  id: string;
  /** Which course it belongs to (default: accent). */
  track?: Track;
  number: number;
  phaseId: string;
  title: string;
  subtitle: string;
  skill: string;
  intro: string;
  tips: string[];
  /** Recent practice average needed before the graduation exam unlocks. */
  passScore: number;
  /** Max non-speaking items per practice session (default 3). */
  maxNonSpeaking?: number;
  pool: Exercise[];
}

/**
 * "checkup" measures progress (quick, full or weekly); "booster" is a short extra session for
 * one focus area that has stopped improving.
 */
export type SessionMode = "practice" | "exam" | "review" | "checkup" | "booster" | "story" | "roleplay" | "call";

/** "speaking" is the Clear & Confident track's speaking check. */
export type CheckupKind = "quick" | "full" | "weekly" | "speaking";

export interface SessionRecord {
  id: string;
  at: string;
  day: string;
  mode: SessionMode;
  levelId: string | null;
  score: number;
  xp: number;
  items: number;
  passed?: boolean;
  /** Check-ups only. */
  kind?: CheckupKind;
  /** Boosters: the focus area. Stories: the story id. Role-plays: the scenario. */
  target?: string;
}

export interface LevelProgress {
  sessions: SessionRecord[];
  graduatedAt: string | null;
}

export interface Profile {
  name: string;
  language: "en";
  accent: "en-US";
  dailyGoal: number;
  createdAt: string;
  /** Native language id (see NATIVE_LANGUAGES): a starting guess for which sounds to check. */
  nativeLanguage: string | null;
  /** What they need English for most (see ENGLISH_GOALS). */
  englishGoal: string | null;
  /** Their field of work or study, for themed practice. */
  field: string | null;
  /** Company accounts: whether their organization's admins may see a progress summary (null = not asked). */
  orgSharing: "shared" | "private" | null;
  /** Courses they're taking (at least one), and the one the home screen opens on. */
  tracks: Track[];
  mainTrack: Track;
  /** Their role at work (see ROLES): decides which speaking situations come first. */
  role: string | null;
}

/**
 * How well a learner currently makes one sound area (a target, see targets.ts), as a
 * moving average over every scored attempt. Check-up items count more than practice.
 */
export interface SoundMastery {
  /** Current estimate, 0-100. */
  estimate: number;
  /** The estimate after the first session that measured it: the "before" for progress. */
  baseline: number;
  /** Attempts that measured this area. */
  observations: number;
  /** Of those, check-up items (new material). */
  checks: number;
  lastSeen: string;
  /** Learning stage (see rules.ts) and when it first reached Stable. */
  stage?: string | null;
  stableSince?: string | null;
  /** Spaced review once stable: Leitner box 0-4 and when the next check is due. */
  reviewBox?: number | null;
  reviewDue?: string | null;
  /** The same estimate split by where the sound was said: single words, sentences, free speech. */
  contexts?: Partial<Record<SoundContext, { estimate: number; observations: number }>>;
}

/** Where a sound was said. A sound is only fixed when it holds up in free speech. */
export type SoundContext = "word" | "sentence" | "free";

/**
 * How we're teaching a focus area right now (changes when it stops improving).
 * Accent: standard, ear, shadow, step-down, new-angle.
 * Clear & Confident: standard, template, short-form, pause-drill, slow-down, copy-model,
 * reframe-drill, new-angle.
 */
export type TeachingMethod =
  | "standard"
  | "ear"
  | "shadow"
  | "step-down"
  | "new-angle"
  | "template"
  | "short-form"
  | "pause-drill"
  | "slow-down"
  | "copy-model"
  | "reframe-drill";

/** Per focus area: the current method, how much practice it gets, and flags for the learner. */
export interface FocusState {
  method: TeachingMethod;
  methodSince: string | null;
  methodChanges: number;
  /** Focus items per lesson (2 after a regression). */
  dose: number;
  /** A short extra session is waiting before the next lesson. */
  boosterDue: boolean;
  /** Stuck for weeks despite method changes: shown in the report. */
  flagged: boolean;
  /** A fresh explanation when the usual tip hasn't worked. */
  tip: string | null;
  /** The newest check-up the rules have already acted on. */
  checkedAt: string | null;
}

/** A change to the learner's plan, with the reason we show them. */
export interface PlanEvent {
  id: string;
  at: string;
  target: string | null;
  kind: "method" | "dose" | "booster" | "maintenance" | "flag" | "checkup" | "stage" | "review" | "reorder";
  reason: string;
}

/** Free-speech measurements from the check-up's talk answers. */
export interface SpeechMetrics {
  /** Words per minute. */
  wpm: number;
  /** Pauses longer than 0.4 s, per minute. */
  pausesPerMin: number;
  /** Share of words said clearly (Azure accuracy 60+), 0-100. */
  clarity: number;
  fluency: number;
  prosody: number | null;
  /** Rhythm score from vowel-length contrast (nPVI), 0-100; null if too little speech. */
  rhythm: number | null;
  /** Pitch range in semitones (10th-90th percentile); null without pitch data. */
  pitchRange: number | null;
  /** Seconds of speech measured. */
  seconds: number;
}

/** Practice sentences written for a learner's field and checked against a pronunciation dictionary. */
export interface GeneratedItem {
  id: string;
  field: string;
  target: string;
  kind: "phrase" | "intonation" | "story";
  text: string;
  pattern?: "rise" | "fall";
  /** Stories: a 5-chapter story read one chapter a day. */
  story?: { id: string; title: string; chapter: number; line: number };
}

/** What the check-up measured: the learner's starting point. */
export interface SpeechProfile {
  id: string;
  at: string;
  kind: CheckupKind;
  /** Average of all check-up items. */
  overall: number;
  /** Check-up score per target, with how much evidence it rests on. */
  targets: Record<string, { score: number; n: number }>;
  /** Individual sounds that scored lowest, worst first (IPA). */
  sounds: { phoneme: string; score: number; n: number }[];
  /** Full check-up: can they hear each contrast? (listening score per area). */
  hearing?: Record<string, { score: number; n: number }>;
  /** Full and weekly check-ups: how they speak freely. */
  speech?: SpeechMetrics | null;
  /** Full check-up: how much better they do when copying a model (shadow minus reading). */
  imitation?: number | null;
  /** Items left out because the recording was too noisy or unclear. */
  dropped?: number;
  /** Full check-up: plain-language summary of what we heard (written after saving). */
  summary?: string | null;
}

/** The learner's personal course, built from their check-up. */
export interface LearningPlan {
  id: string;
  at: string;
  /** Every level id, in this learner's order. */
  order: string[];
  /** Levels they can skip by passing the exam (they don't block the next level). */
  testOut: string[];
  /** Target ids that were the priorities at check-up time. */
  focus: string[];
  /** One plain sentence per level: why it's where it is. */
  reasons: Record<string, string>;
}

export interface AppState {
  version: 1;
  profile: Profile | null;
  xp: number;
  streak: { current: number; best: number; lastDay: string | null };
  days: Record<string, { xp: number; sessions: number }>;
  levels: Record<string, LevelProgress>;
  /** Recent item scores per level skill (most recent last, capped). */
  skills: Record<string, number[]>;
  reviews: SessionRecord[];
  /** Per sound area (target id). */
  sounds: Record<string, SoundMastery>;
  /** Latest quick or full check-up and the plan built from it; null until the first check-up. */
  speech: { profile: SpeechProfile; plan: LearningPlan } | null;
  /** When each exercise was last practised (ISO), so lessons can prefer fresh material. */
  seen: Record<string, string>;
  /** Every check-up's results (quick, full and weekly), oldest first: what trends are built on. */
  checks: SpeechProfile[];
  /** Teaching state per focus area. */
  focus: Record<string, FocusState>;
  /** Recent plan changes, newest first. */
  events: PlanEvent[];
  /** Practice sentences generated for this learner's field. */
  content: GeneratedItem[];
  /** Words the learner recently got wrong, newest first, so they come back in new sentences. */
  trouble: { word: string; target: string | null; at: string }[];
  /** Booster sessions. */
  boosters: SessionRecord[];
}
