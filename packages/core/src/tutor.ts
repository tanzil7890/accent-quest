import { assessTalk, mergeAssessments, type Assessment } from "./assessment";
import { alignWords, normalize } from "./scoring";
import { CONFIDENT_AREAS } from "./confident";
import type { ItemResult } from "./progress";
import { addDays, daysBetween } from "./dates";
import { SCENARIOS } from "./roleplay";
import { AREA, AREA_LABEL, fillerScore, tokenize } from "./speaking";
import { TARGETS } from "./targets";
import type { Track } from "./types";
import type { CoachTarget, DrillResult } from "./accent-coach";

/*
 * The AI tutor: live voice calls with feedback on every answer, a report after each call,
 * and a plan for the next call made from the last ones.
 *
 * Claude writes what the tutor says, the corrections and the summaries. Everything that
 * decides something (the scores, the estimated level, what the next call focuses on and
 * why) is a fixed rule in this file, so it can be tested and explained.
 */

/** The bank item each part of a saved call is recorded as (bank.ts). */
export const CALL_EXERCISE_ID = "dx-talk-call-0";
/** A call is saved as up to this many parts (each one a scored stretch of conversation). */
export const CALL_PARTS = 5;

export const TUTOR = {
  name: "Pip",
  /** Free call time per learner per day (the server can lower or raise it: TUTOR_DAILY_MINUTES). */
  dailyMinutes: 20,
  /** Longest single call. */
  maxCallSeconds: 15 * 60,
  /** Shorter calls get feedback but no report or scores. */
  minReportSeconds: 45,
  /** Tutor voice: 24 kHz, 16-bit, mono PCM. */
  voiceSampleRate: 24_000,
} as const;

/* ---------------- skills ---------------- */

export type TutorSkillId = "pronunciation" | "fluency" | "grammar" | "vocabulary" | "confidence";

export const TUTOR_SKILLS: { id: TutorSkillId; name: string; what: string }[] = [
  { id: "pronunciation", name: "Pronunciation", what: "How clearly each sound comes out, measured sound by sound." },
  { id: "fluency", name: "Fluency", what: "Steady pace, natural pauses, few filler words." },
  { id: "grammar", name: "Grammar", what: "Correct sentences: mistakes per 100 words." },
  { id: "vocabulary", name: "Vocabulary", what: "The range and precision of your words." },
  { id: "confidence", name: "Confidence", what: "Point first, confident words, strong endings (Clear & Confident)." },
];
export const SKILL_NAME = Object.fromEntries(TUTOR_SKILLS.map((s) => [s.id, s.name])) as Record<TutorSkillId, string>;

export type SkillScores = Record<TutorSkillId, number | null>;

/* ---------------- topics ---------------- */

export type TopicKind = "daily" | "free" | "interview" | "situation";
/** Clients map these to their own icons. */
export type TopicIcon =
  | "sparkles"
  | "chat"
  | "briefcase"
  | "people"
  | "present"
  | "handshake"
  | "plane"
  | "heart"
  | "coffee"
  | "chart"
  | "mic"
  | "star"
  | "shield"
  | "bolt"
  | "book";

export interface TutorTopic {
  id: string;
  title: string;
  /** One line for the topic card. */
  blurb: string;
  kind: TopicKind;
  icon: TopicIcon;
  /** Who the tutor plays and where (for the AI). "Yourself" topics keep the tutor as the tutor. */
  role: string;
  setting: string;
  /** The first line. Null: the tutor writes a personal opener (from memory and the plan). */
  opener: string | null;
  /** English goals (ENGLISH_GOALS ids) and roles (ROLES ids) it suits. */
  goals: string[];
  roles?: string[];
  track?: Track;
  /** Ask the learner for details before the call (the job for a mock interview). */
  ask?: { label: string; placeholder: string };
  /** The skill it stretches most. */
  stretches: TutorSkillId;
}

const ICONS: Record<string, TopicIcon> = {
  "client-call": "briefcase",
  "team-meeting": "people",
  "job-interview": "briefcase",
  "presentation-qa": "present",
  "office-hours": "book",
  "coffee-chat": "coffee",
  "hotel-checkin": "plane",
  "doctor-visit": "heart",
  "investor-pitch": "chart",
  "investor-tough": "shield",
  "board-update": "chart",
  "say-no-client": "shield",
  "bad-news-team": "people",
  "price-negotiation": "handshake",
  "all-hands": "mic",
  "ask-for-raise": "star",
};

/** What each role-play situation is, for its card (the scenarios' settings are written for the AI). */
const BLURBS: Record<string, string> = {
  "client-call": "Update a busy client on your project.",
  "team-meeting": "Share your week in the team meeting.",
  "job-interview": "Answer common interview questions.",
  "presentation-qa": "Handle questions after your talk.",
  "office-hours": "Ask your professor for help.",
  "coffee-chat": "Chat with a neighbor over coffee.",
  "hotel-checkin": "Check in and sort out a problem.",
  "doctor-visit": "Explain how you feel to a doctor.",
  "investor-pitch": "Pitch your company to an investor.",
  "investor-tough": "Answer an investor's toughest question.",
  "board-update": "Give the board your numbers.",
  "say-no-client": "Say no to a client — politely.",
  "bad-news-team": "Answer your team after bad news.",
  "price-negotiation": "Hold your price in a negotiation.",
  "all-hands": "Take questions from the whole company.",
  "ask-for-raise": "Ask your manager for a raise.",
};

const EXTRA: TutorTopic[] = [
  {
    id: "small-talk",
    title: "Small talk",
    blurb: "Chat with someone new at an event.",
    kind: "situation",
    icon: "coffee",
    role: "a friendly stranger at a work event, curious and easy to talk to",
    setting: "the coffee break at a conference",
    opener: "Hi! I don't think we've met — are you enjoying the conference so far?",
    goals: ["social", "work"],
    stretches: "fluency",
  },
  {
    id: "explain-your-job",
    title: "Explain what you do",
    blurb: "Describe your work so anyone gets it.",
    kind: "situation",
    icon: "briefcase",
    role: "a curious friend of a friend who doesn't work in the learner's field",
    setting: "a dinner party",
    opener: "So, what do you do? I've heard bits and pieces but I never really understood it.",
    goals: ["work", "social", "interviews"],
    stretches: "vocabulary",
  },
  {
    id: "tell-a-story",
    title: "Tell a story",
    blurb: "Share something that happened to you.",
    kind: "situation",
    icon: "book",
    role: "a good friend who loves hearing stories and asks what happened next",
    setting: "catching up over a drink",
    opener: "Okay, tell me something interesting that happened to you recently. Anything at all!",
    goals: ["social", "study", "interviews"],
    stretches: "grammar",
  },
  {
    id: "share-opinion",
    title: "Share your opinion",
    blurb: "Take a side and defend it.",
    kind: "situation",
    icon: "bolt",
    role: "a friendly sparring partner who politely takes the other side",
    setting: "a friendly debate",
    opener: "Here's one for you: should everyone be allowed to work from home if they want to? What do you think?",
    goals: ["study", "work", "social"],
    stretches: "vocabulary",
  },
  {
    id: "standup",
    title: "Daily standup",
    blurb: "Yesterday, today, blockers — in under a minute.",
    kind: "situation",
    icon: "people",
    role: "an engineering manager running a quick daily standup",
    setting: "a short morning standup on a video call",
    opener: "Morning! Quick round — what did you get done yesterday, and what's on for today?",
    goals: ["work"],
    roles: ["professional", "manager"],
    stretches: "confidence",
  },
  {
    id: "customer-complaint",
    title: "Handle a complaint",
    blurb: "An unhappy customer — stay calm and fix it.",
    kind: "situation",
    icon: "shield",
    role: "an annoyed but reasonable customer whose order arrived late and damaged",
    setting: "a customer support call",
    opener: "Hi, yes — I ordered a lamp two weeks ago, it arrived yesterday, and it's broken. I'm not happy.",
    goals: ["work"],
    roles: ["client", "founder"],
    stretches: "confidence",
  },
  {
    id: "restaurant",
    title: "At a restaurant",
    blurb: "Order, ask questions, sort out the bill.",
    kind: "situation",
    icon: "heart",
    role: "a cheerful waiter at a busy restaurant",
    setting: "a restaurant table at dinner time",
    opener: "Good evening! Can I get you started with something to drink while you look at the menu?",
    goals: ["travel", "social"],
    stretches: "pronunciation",
  },
  {
    id: "phone-appointment",
    title: "Book by phone",
    blurb: "Make an appointment on the phone.",
    kind: "situation",
    icon: "chat",
    role: "a receptionist at a busy dental office",
    setting: "a phone call to book an appointment",
    opener: "Bright Smile Dental, this is Jamie speaking — how can I help you today?",
    goals: ["travel", "social"],
    stretches: "pronunciation",
  },
  {
    id: "networking",
    title: "Networking",
    blurb: "Introduce yourself and make a connection.",
    kind: "situation",
    icon: "handshake",
    role: "an experienced professional in the learner's industry, open to new connections",
    setting: "a networking evening",
    opener: "Hi there, I'm Morgan. I saw you at the panel earlier — what brings you here tonight?",
    goals: ["work", "interviews"],
    stretches: "confidence",
  },
  {
    id: "give-feedback",
    title: "Give feedback",
    blurb: "Tell a colleague something they need to hear.",
    kind: "situation",
    icon: "people",
    role: "a colleague who asked for honest feedback on a presentation they gave",
    setting: "a one-on-one chat after a team presentation",
    opener: "Hey, thanks for making time. So… how did you think my presentation went? Be honest.",
    goals: ["work"],
    roles: ["manager", "founder", "professional"],
    track: "confident",
    stretches: "confidence",
  },
];

export const TOPICS: TutorTopic[] = [
  {
    id: "daily",
    title: "Today's call",
    blurb: "A chat planned from your last calls.",
    kind: "daily",
    icon: "sparkles",
    role: "yourself: the learner's English tutor, warm and curious",
    setting: "a relaxed daily practice call",
    opener: null,
    goals: [],
    stretches: "fluency",
  },
  {
    id: "free",
    title: "Free talk",
    blurb: "Talk about anything you like.",
    kind: "free",
    icon: "chat",
    role: "yourself: the learner's English tutor, a great listener",
    setting: "an open conversation on whatever the learner wants to talk about",
    opener: null,
    goals: [],
    stretches: "fluency",
  },
  {
    id: "interview",
    title: "Mock interview",
    blurb: "A realistic interview for your job.",
    kind: "interview",
    icon: "briefcase",
    role: "a friendly but thorough interviewer hiring for the job the learner describes",
    setting: "a job interview on a video call",
    opener: null,
    goals: ["interviews"],
    roles: ["jobseeker", "student", "professional"],
    ask: { label: "Which job is the interview for?", placeholder: "e.g. Product manager at a fintech startup — or paste the job description" },
    stretches: "confidence",
  },
  ...SCENARIOS.map(
    (s): TutorTopic => ({
      id: s.id,
      title: s.title,
      blurb: BLURBS[s.id] ?? `${s.setting.charAt(0).toUpperCase()}${s.setting.slice(1)}.`,
      kind: "situation",
      icon: ICONS[s.id] ?? "chat",
      role: s.character,
      setting: s.setting,
      opener: s.opener,
      goals: s.goals,
      roles: s.roles,
      track: s.track,
      stretches: s.track === "confident" ? "confidence" : "fluency",
    }),
  ),
  ...EXTRA,
];
/** Every role-play situation has a card description. */
export const MISSING_BLURBS = SCENARIOS.filter((s) => !BLURBS[s.id]).map((s) => s.id);
export const TOPIC_BY_ID: Record<string, TutorTopic> = Object.fromEntries(TOPICS.map((t) => [t.id, t]));

/* ---------------- courses ---------------- */

export interface CourseStep {
  topic: string;
  title: string;
  /** What this call trains, said to the learner. */
  aim: string;
  skill: TutorSkillId;
}

export interface TutorCourse {
  id: string;
  title: string;
  blurb: string;
  icon: TopicIcon;
  goals: string[];
  roles?: string[];
  steps: CourseStep[];
}

export const COURSES: TutorCourse[] = [
  {
    id: "interview-ready",
    title: "Ace your interview",
    blurb: "From “tell me about yourself” to a full mock interview.",
    icon: "briefcase",
    goals: ["interviews"],
    roles: ["jobseeker", "student"],
    steps: [
      { topic: "explain-your-job", title: "Your 60-second story", aim: "Say who you are and what you do in under a minute.", skill: "confidence" },
      { topic: "job-interview", title: "Questions about your experience", aim: "Answer with a clear example, then stop.", skill: "fluency" },
      { topic: "tell-a-story", title: "A time you solved a problem", aim: "Tell it in order: situation, action, result.", skill: "grammar" },
      { topic: "networking", title: "Sell yourself in a conversation", aim: "Talk about your strengths without hedging.", skill: "confidence" },
      { topic: "interview", title: "Full mock interview", aim: "Put it all together in a realistic interview.", skill: "confidence" },
    ],
  },
  {
    id: "meetings",
    title: "Speak up in meetings",
    blurb: "Updates, opinions and hard news — said clearly.",
    icon: "people",
    goals: ["work"],
    roles: ["professional", "manager", "client"],
    steps: [
      { topic: "standup", title: "A tight update", aim: "Yesterday, today, blockers — under a minute.", skill: "confidence" },
      { topic: "team-meeting", title: "Your week, clearly", aim: "Lead with what matters most.", skill: "fluency" },
      { topic: "client-call", title: "A client update", aim: "Explain progress and risks simply.", skill: "vocabulary" },
      { topic: "say-no-client", title: "Saying no", aim: "Say no without over-apologizing.", skill: "confidence" },
      { topic: "bad-news-team", title: "Delivering bad news", aim: "Be direct, calm and kind.", skill: "confidence" },
    ],
  },
  {
    id: "small-talk",
    title: "Small talk pro",
    blurb: "Start conversations and keep them going.",
    icon: "coffee",
    goals: ["social", "work"],
    steps: [
      { topic: "small-talk", title: "Breaking the ice", aim: "Ask good questions and share a little.", skill: "fluency" },
      { topic: "coffee-chat", title: "Getting to know someone", aim: "Keep the conversation flowing.", skill: "fluency" },
      { topic: "explain-your-job", title: "What do you do?", aim: "Explain your work in plain words.", skill: "vocabulary" },
      { topic: "networking", title: "Making a connection", aim: "Introduce yourself with confidence.", skill: "confidence" },
    ],
  },
  {
    id: "present",
    title: "Present with confidence",
    blurb: "Pitches, updates and tough questions.",
    icon: "present",
    goals: ["presentations", "work"],
    roles: ["founder", "manager"],
    steps: [
      { topic: "all-hands", title: "Talking to the whole team", aim: "One message, said with energy.", skill: "confidence" },
      { topic: "board-update", title: "The numbers update", aim: "Say the number, then what it means.", skill: "vocabulary" },
      { topic: "presentation-qa", title: "Questions after a talk", aim: "Answer first, then explain.", skill: "confidence" },
      { topic: "investor-pitch", title: "The pitch", aim: "What, why now, why you — clearly.", skill: "confidence" },
      { topic: "investor-tough", title: "The tough question", aim: "Stay calm and answer directly.", skill: "confidence" },
    ],
  },
  {
    id: "everyday",
    title: "Everyday English",
    blurb: "Restaurants, appointments, travel and fixing problems.",
    icon: "plane",
    goals: ["travel", "social"],
    steps: [
      { topic: "restaurant", title: "Ordering food", aim: "Order and ask questions politely.", skill: "pronunciation" },
      { topic: "phone-appointment", title: "Booking by phone", aim: "Dates, times and names, said clearly.", skill: "pronunciation" },
      { topic: "hotel-checkin", title: "Checking in", aim: "Sort out a problem calmly.", skill: "fluency" },
      { topic: "doctor-visit", title: "At the doctor", aim: "Describe how you feel.", skill: "vocabulary" },
      { topic: "customer-complaint", title: "Fixing a problem", aim: "Explain what went wrong and what you need.", skill: "grammar" },
    ],
  },
];
export const COURSE_BY_ID: Record<string, TutorCourse> = Object.fromEntries(COURSES.map((c) => [c.id, c]));

/** Courses in the order that suits the learner best. */
export function coursesFor(englishGoal: string | null | undefined, role: string | null | undefined): TutorCourse[] {
  const fit = (c: TutorCourse) => 2 * Number(!!englishGoal && c.goals.includes(englishGoal)) + Number(!!role && !!c.roles?.includes(role));
  return [...COURSES].sort((a, b) => fit(b) - fit(a));
}

/** Situations in the order that suits the learner best (goal and role first). */
export function topicsFor(englishGoal: string | null | undefined, role: string | null | undefined, tracks: Track[]): TutorTopic[] {
  const fit = (t: TutorTopic) =>
    2 * Number(!!englishGoal && t.goals.includes(englishGoal)) +
    2 * Number(!!role && !!t.roles?.includes(role)) +
    Number(t.track === "confident" && tracks.includes("confident"));
  return TOPICS.filter((t) => t.kind === "situation").sort((a, b) => fit(b) - fit(a));
}

/* ---------------- measuring one answer ---------------- */

/** A word that came out unclearly, and the sound that caused it. */
export interface WeakWord {
  word: string;
  score: number;
  /** The expected sound (IPA) and what was heard instead, when Azure could tell. */
  sound: string | null;
  heard: string | null;
  /** The accent course's area for that sound (for "practise this sound"). */
  target: string | null;
}

/** Which accent area a sound belongs to. */
export function targetOfSound(ipa: string | null): string | null {
  if (!ipa) return null;
  for (const t of TARGETS) if ("phonemes" in t.measure && t.measure.phonemes.includes(ipa)) return t.id;
  return null;
}

/** Everything measured about one answer (no audio, no scores from the AI). */
export interface TurnMeasure {
  words: number;
  /** Speaking time, first word to last. */
  seconds: number;
  wpm: number | null;
  pausesPerMin: number | null;
  /** Azure pronunciation scores, 0-100 (null when not measured). */
  accuracy: number | null;
  fluency: number | null;
  prosody: number | null;
  fillers: string[];
  hedges: string[];
  /** Clear & Confident area scores for this answer. */
  areas: Record<string, number>;
  /** Grammar mistakes the tutor corrected in this answer. */
  grammar: number;
  weak: WeakWord[];
}

const clamp = (v: number, lo = 0, hi = 100) => Math.round(Math.max(lo, Math.min(hi, v)));
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Weighted mean of the values that exist (weight = words in that answer). */
function weighted(turns: TurnMeasure[], pick: (t: TurnMeasure) => number | null): number | null {
  let sum = 0;
  let w = 0;
  for (const t of turns) {
    const v = pick(t);
    if (v === null || !t.words) continue;
    sum += v * t.words;
    w += t.words;
  }
  return w ? sum / w : null;
}

/** Comfortable conversation pace: 115–175 words a minute is full marks. */
export function conversationPaceScore(wpm: number): number {
  if (wpm < 115) return clamp(100 - 1.4 * (115 - wpm), 25);
  if (wpm > 175) return clamp(100 - 1.2 * (wpm - 175), 25);
  return 100;
}

/** How Claude rates the range of words (it labels; this rule turns the label into a number). */
export type VocabLabel = "basic" | "everyday" | "good" | "rich" | "advanced";
export const VOCAB_SCORE: Record<VocabLabel, number> = { basic: 45, everyday: 60, good: 72, rich: 84, advanced: 94 };

/** Moving-average type-token ratio (window 40): word variety that doesn't depend on length. */
export function wordVariety(text: string): number | null {
  const words = tokenize(text).map((t) => t.w);
  const W = 40;
  if (words.length < W) return null;
  let sum = 0;
  let n = 0;
  for (let i = 0; i + W <= words.length; i++) {
    sum += new Set(words.slice(i, i + W)).size / W;
    n++;
  }
  return sum / n;
}

/** Fewest words for each score to mean anything. */
export const MIN_WORDS = { grammar: 30, vocabulary: 40, any: 15 } as const;

/** The five skills for one call, from its answers (null = not enough to measure). */
export function skillScores(turns: TurnMeasure[], vocab: VocabLabel | null, learnerText: string): SkillScores {
  const words = turns.reduce((a, t) => a + t.words, 0);
  const seconds = turns.reduce((a, t) => a + t.seconds, 0);
  if (words < MIN_WORDS.any) return { pronunciation: null, fluency: null, grammar: null, vocabulary: null, confidence: null };

  const accuracy = weighted(turns, (t) => t.accuracy);
  const prosody = weighted(turns, (t) => t.prosody);
  const pronunciation = accuracy === null ? null : clamp(prosody === null ? accuracy : 0.8 * accuracy + 0.2 * prosody);

  const azureFluency = weighted(turns, (t) => t.fluency);
  const fillers = turns.reduce((a, t) => a + t.fillers.length, 0);
  const pace = seconds >= 10 ? conversationPaceScore((words / seconds) * 60) : null;
  const parts: [number | null, number][] = [
    [azureFluency, 0.4],
    [pace, 0.3],
    [seconds >= 10 ? fillerScore(fillers, seconds) : null, 0.3],
  ];
  const have = parts.filter((p): p is [number, number] => p[0] !== null);
  const fluency = have.length ? clamp(have.reduce((a, [v, w]) => a + v * w, 0) / have.reduce((a, [, w]) => a + w, 0)) : null;

  const mistakes = turns.reduce((a, t) => a + t.grammar, 0);
  const grammar = words >= MIN_WORDS.grammar ? clamp(100 - (8 * 100 * mistakes) / words, 20) : null;

  let vocabulary: number | null = null;
  if (vocab && words >= MIN_WORDS.vocabulary) {
    const v = wordVariety(learnerText);
    vocabulary = clamp(VOCAB_SCORE[vocab] + (v === null ? 0 : Math.max(-8, Math.min(8, (v - 0.68) * 60))));
  }

  // Confidence: each Clear & Confident area averaged over the answers, then the areas averaged.
  const areas = callAreas(turns);
  const confidence = Object.keys(areas).length ? clamp(avg(Object.values(areas))!) : null;

  return { pronunciation, fluency, grammar, vocabulary, confidence };
}

/** Clear & Confident areas for a whole call: each area's mean over the answers that measured it. */
export function callAreas(turns: TurnMeasure[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of CONFIDENT_AREAS) {
    const xs = turns.map((t) => t.areas[a.id]).filter((v): v is number => typeof v === "number");
    if (xs.length) out[a.id] = clamp(avg(xs)!);
  }
  return out;
}

/** The overall score: the four language skills (confidence is shown, but not part of the level). */
export function overallScore(s: SkillScores): number | null {
  const xs = [s.pronunciation, s.fluency, s.grammar, s.vocabulary].filter((v): v is number => v !== null);
  return xs.length >= 3 ? clamp(avg(xs)!) : null;
}

/* ---------------- estimated level ---------------- */

/** Estimated speaking level bands (an estimate from scores, not an official CEFR test). */
export const SPEAKING_LEVELS = [
  { id: "A2", name: "Elementary", min: 0 },
  { id: "B1", name: "Intermediate", min: 48 },
  { id: "B2", name: "Upper intermediate", min: 62 },
  { id: "C1", name: "Advanced", min: 76 },
  { id: "C2", name: "Proficient", min: 89 },
] as const;

export interface LevelEstimate {
  id: string;
  name: string;
  /** 0–1 through the band. */
  progress: number;
  next: { id: string; name: string; at: number } | null;
}

export function levelOf(overall: number): LevelEstimate {
  let i = 0;
  while (i + 1 < SPEAKING_LEVELS.length && overall >= SPEAKING_LEVELS[i + 1].min) i++;
  const band = SPEAKING_LEVELS[i];
  const next = SPEAKING_LEVELS[i + 1];
  return {
    id: band.id,
    name: band.name,
    progress: next ? Math.max(0, Math.min(1, (overall - band.min) / (next.min - band.min))) : 1,
    next: next ? { id: next.id, name: next.name, at: next.min } : null,
  };
}

/** Points per week a learner gains with about three calls a week (used until they have a trend). */
export const TYPICAL_GAIN_PER_WEEK = 1.2;

/**
 * Weeks to the next level: from the learner's own trend (a straight line through their
 * overall scores) once their calls span two weeks, else the typical rate. Null at the top.
 */
export function weeksToNext(history: { day: string; overall: number }[], today: string): number | null {
  if (!history.length) return null;
  const latest = history[history.length - 1].overall;
  const level = levelOf(latest);
  if (!level.next) return null;
  let rate = TYPICAL_GAIN_PER_WEEK;
  const recent = history.slice(-10);
  const span = daysBetween(recent[0].day, recent[recent.length - 1].day);
  if (recent.length >= 4 && span >= 14) {
    const xs = recent.map((h) => daysBetween(recent[0].day, h.day) / 7);
    const ys = recent.map((h) => h.overall);
    const mx = avg(xs)!;
    const my = avg(ys)!;
    const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
    const slope = sxx ? xs.reduce((a, x, k) => a + (x - mx) * (ys[k] - my), 0) / sxx : 0;
    // A flat or falling trend says "keep going", not "never": use the typical rate's half.
    rate = Math.max(slope, TYPICAL_GAIN_PER_WEEK / 2);
  }
  void today;
  return Math.max(1, Math.ceil((level.next.at - latest) / rate));
}

/* ---------------- the next call ---------------- */

/** What the server keeps about each finished call (for planning and progress). */
export interface CallSummary {
  id: string;
  day: string;
  topic: string;
  seconds: number;
  skills: SkillScores;
  overall: number | null;
  areas: Record<string, number>;
  /** What this call focused on (a skill id, or a Clear & Confident area id). */
  focus: string | null;
  /** Recurring mistakes, as short patterns ("I am agree → I agree"). */
  mistakes: string[];
  /** Words that came out unclearly. */
  weakWords: string[];
  /** The report's one thing to fix ("Past tense in stories"), if it was written. */
  fix: string | null;
}

export interface TutorFocus {
  /** A skill id, or a Clear & Confident area id when the skill is confidence. */
  id: string;
  skill: TutorSkillId;
  label: string;
  /** To the learner: why this, in one sentence. */
  why: string;
  /** To the learner: what to do in this call. */
  tip: string;
  /** To the tutor (AI): how to steer the conversation. Never shown. */
  steer: string;
}

export interface TutorPlan {
  topic: string;
  /** When the call is a course step. */
  course: { id: string; step: number; title: string; aim: string } | null;
  focus: TutorFocus;
  /** To the learner: why this call, now. */
  reason: string;
  /** Saved phrases the tutor should give the learner a chance to use. */
  review: string[];
  /** Mistakes from earlier calls the tutor should give chances to get right. */
  watch: string[];
  /** Sounds/words to bring up naturally. */
  words: string[];
  /** "Last time" in one line, for the tutor's opener. */
  last: string | null;
  /** Last call's one thing to fix (from its report): practised again in this call. */
  fix: string | null;
  /** Accent coaching: the sounds this call starts with (set when the call is prepared). */
  sounds?: CoachTarget[];
}

/** How the tutor steers a call for each focus. */
const STEER: Record<string, { tip: string; steer: string }> = {
  pronunciation: {
    tip: "Slow down a little on longer words and finish every ending sound.",
    steer:
      "Bring the conversation to topics where the learner naturally uses the listed words. If a word comes out unclearly, say it back naturally in your reply once (no lecture).",
  },
  fluency: {
    tip: "Keep going in longer answers: pause silently instead of saying “um”.",
    steer:
      "Ask open questions that invite answers of 30 seconds or more (stories, explanations, comparisons). Don't jump in at short pauses; give them time.",
  },
  grammar: {
    tip: "Watch the mistakes from last time — I'll give you chances to get them right.",
    steer:
      "Ask questions that make the learner use the structures listed under 'watch' (past tense stories, comparisons, conditionals). If they repeat a listed mistake, recast it correctly in your reply once, naturally.",
  },
  vocabulary: {
    tip: "Reach for a more precise word than the first one that comes to mind.",
    steer:
      "Invite precise descriptions (feelings, opinions, comparisons, explaining how something works). Occasionally echo their idea back with one more precise word.",
  },
  [AREA.point]: {
    tip: "Start every answer with your answer — then explain.",
    steer: "Ask direct questions that need a clear answer ('What do you recommend?', 'Yes or no — and why?'). If they wander, ask 'So what's the bottom line?'",
  },
  [AREA.concise]: {
    tip: "Say it once, then stop. Short is strong.",
    steer: "Ask for quick updates and summaries ('In two sentences…'). If an answer runs long, ask them to sum it up in one line.",
  },
  [AREA.hedges]: {
    tip: "Drop “I think”, “maybe”, “just” — say it as a fact.",
    steer: "Ask for their opinions and recommendations, and gently push for a firm answer when they soften it.",
  },
  [AREA.fillers]: {
    tip: "When you need a second, pause silently — no “um”.",
    steer: "Ask open questions that need some thinking, and give them time to pause. Never fill their silences.",
  },
  [AREA.pace]: {
    tip: "Take a breath between ideas; don't rush.",
    steer: "Ask questions that need a few steps to explain. Keep your own pace calm and unhurried.",
  },
  [AREA.endings]: {
    tip: "Let your voice go down at the end of statements.",
    steer: "Ask for statements of fact and decisions (what they did, what they'll do), the kind that should end firmly.",
  },
  [AREA.variety]: {
    tip: "Lift your voice on the word that matters most.",
    steer: "Ask about things they care about (a favorite trip, a project they're proud of) so they speak with feeling.",
  },
};

/** Scores averaged over the last few calls (newest first in `calls`). */
function recentSkills(calls: CallSummary[], n = 3): Partial<Record<TutorSkillId, number>> {
  const out: Partial<Record<TutorSkillId, number>> = {};
  for (const s of TUTOR_SKILLS) {
    const xs = calls
      .slice(0, n)
      .map((c) => c.skills[s.id])
      .filter((v): v is number => v !== null);
    if (xs.length) out[s.id] = Math.round(avg(xs)!);
  }
  return out;
}

function recentAreas(calls: CallSummary[], n = 3): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of CONFIDENT_AREAS) {
    const xs = calls
      .slice(0, n)
      .map((c) => c.areas[a.id])
      .filter((v): v is number => typeof v === "number");
    if (xs.length) out[a.id] = Math.round(avg(xs)!);
  }
  return out;
}

/** Topic hints from a goal the learner typed ("job interview on Friday" → mock interview). */
export function topicForGoal(goal: string): string | null {
  const g = goal.toLowerCase();
  if (/interview/.test(g)) return "interview";
  if (/pitch|investor|fundrais/.test(g)) return "investor-pitch";
  if (/present|talk|speech|conference|keynote/.test(g)) return "presentation-qa";
  if (/meeting|standup|stand-up/.test(g)) return "team-meeting";
  if (/client|customer|sales/.test(g)) return "client-call";
  if (/travel|trip|holiday|vacation/.test(g)) return "hotel-checkin";
  if (/raise|salary|promotion/.test(g)) return "ask-for-raise";
  if (/date|friends|social|party/.test(g)) return "small-talk";
  return null;
}

export interface PlanInput {
  /** Finished calls, newest first. */
  calls: CallSummary[];
  goal: { text: string; date: string | null } | null;
  /** The active course and how many of its steps are done. */
  course: { id: string; done: number } | null;
  englishGoal: string | null;
  role: string | null;
  tracks: Track[];
  /** Saved phrases due for review. */
  duePhrases: string[];
  today: string;
}

const STALL = { CALLS: 2, MIN_GAIN: 3 } as const;

/**
 * The next call: which topic, what to focus on and why. Fixed rules, newest calls first:
 *  - topic: the active course's next step; else the goal's topic when its date is within two
 *    weeks; else today's call;
 *  - focus: the weakest skill over the last three calls (for confidence, its weakest area).
 *    If the same focus has led the last two calls without gaining 3 points, the next-weakest
 *    one gets a turn (the same "switch it up when stuck" rule the courses use);
 *  - the last call's recurring mistakes and unclear words, and due phrases, come back.
 */
export function planNextCall(input: PlanInput): TutorPlan {
  const { calls, today } = input;
  const last = calls[0] ?? null;

  // Topic.
  let topic = "daily";
  let course: TutorPlan["course"] = null;
  const c = input.course ? COURSE_BY_ID[input.course.id] : undefined;
  let goalSoon = false;
  if (c && input.course!.done < c.steps.length) {
    const step = c.steps[input.course!.done];
    topic = step.topic;
    course = { id: c.id, step: input.course!.done, title: step.title, aim: step.aim };
  } else if (input.goal) {
    const days = input.goal.date ? daysBetween(today, input.goal.date) : null;
    goalSoon = days !== null && days >= 0 && days <= 14;
    const t = topicForGoal(input.goal.text);
    if (t && (goalSoon || !calls.length || calls[0].topic !== t)) topic = t;
  }

  // Focus.
  const skills = recentSkills(calls);
  const ranked = (Object.entries(skills) as [TutorSkillId, number][]).sort((a, b) => a[1] - b[1]);
  let focusSkill: TutorSkillId;
  let switched = false;
  if (course) focusSkill = c!.steps[course.step].skill;
  else if (!ranked.length) focusSkill = TOPIC_BY_ID[topic]?.stretches ?? "fluency";
  else {
    focusSkill = ranked[0][0];
    const recentFoci = calls.slice(0, STALL.CALLS).map((x) => x.focus);
    const stuck =
      ranked.length > 1 &&
      calls.length >= STALL.CALLS + 1 &&
      recentFoci.every((f) => f === focusSkill || (focusSkill === "confidence" && !!f && f in AREA_LABEL)) &&
      (calls[0].skills[focusSkill] ?? 0) - (calls[STALL.CALLS].skills[focusSkill] ?? 0) < STALL.MIN_GAIN;
    if (stuck) {
      focusSkill = ranked[1][0];
      switched = true;
    }
  }

  let focusId: string = focusSkill;
  let label = SKILL_NAME[focusSkill];
  if (focusSkill === "confidence") {
    const areas = Object.entries(recentAreas(calls)).sort((a, b) => a[1] - b[1]);
    focusId = areas[0]?.[0] ?? AREA.point;
    label = AREA_LABEL[focusId] ?? "Confidence";
  }
  const guide = STEER[focusId] ?? STEER.fluency;
  const score = focusSkill === "confidence" ? recentAreas(calls)[focusId] : skills[focusSkill];

  const why =
    score === undefined
      ? `${TOPIC_BY_ID[topic]?.title ?? "This call"} is a good place to practise ${label.toLowerCase()}.`
      : switched
        ? `${SKILL_NAME[ranked[0][0]]} has been the focus for a while, so we're switching it up: ${label.toLowerCase()} is next (${score}).`
        : `${label} is your lowest score lately (${score}), so it's the quickest win.`;

  const mistakes = last?.mistakes.slice(0, 3) ?? [];
  const words = last?.weakWords.slice(0, 5) ?? [];

  let reason: string;
  if (course) reason = `Step ${course.step + 1} of “${c!.title}”: ${course.aim}`;
  else if (goalSoon && input.goal) {
    const d = daysBetween(today, input.goal.date!);
    reason = `Your goal — ${input.goal.text} — is ${d === 0 ? "today" : d === 1 ? "tomorrow" : `in ${d} days`}. Let's rehearse.`;
  } else if (!last) reason = "Our first call: a relaxed chat so I can hear how you speak.";
  else reason = why;

  return {
    topic,
    course,
    focus: { id: focusId, skill: focusSkill, label, why, tip: guide.tip, steer: guide.steer },
    reason,
    review: input.duePhrases.slice(0, 3),
    watch: mistakes,
    words: focusSkill === "pronunciation" ? words : [],
    fix: last?.fix ?? null,
    last: last
      ? `${TOPIC_BY_ID[last.topic]?.title ?? "A call"} ${daysBetween(last.day, today) === 0 ? "earlier today" : daysBetween(last.day, today) === 1 ? "yesterday" : `${daysBetween(last.day, today)} days ago`}${mistakes.length ? `; mistakes to watch: ${mistakes.join("; ")}` : ""}`
      : null,
  };
}

/* ---------------- saved phrases (spaced review) ---------------- */

/** Days until the next review, by box. */
export const PHRASE_INTERVALS = [0, 1, 3, 7, 16, 35] as const;
export const PHRASE_PASS = 75;

/** After saying a phrase: up a box when it was clear, back one when it wasn't. */
export function reviewPhrase(box: number, score: number, today: string): { box: number; due: string } {
  const next = score >= PHRASE_PASS ? Math.min(PHRASE_INTERVALS.length - 1, box + 1) : Math.max(0, box - 1);
  return { box: next, due: addDays(today, PHRASE_INTERVALS[next] || 1) };
}

/* ---------------- daily time ---------------- */

export function minutesLeft(usedSeconds: number, limitMinutes: number): number {
  return Math.max(0, Math.floor((limitMinutes * 60 - usedSeconds) / 60));
}

/* ---------------- turn-taking text helpers ---------------- */

/** Split streamed text into whole sentences: returns the complete ones and the rest. */
export function takeSentences(buffer: string): { sentences: string[]; rest: string } {
  const sentences: string[] = [];
  let start = 0;
  const re = /[.!?…]+["”’)]*\s+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(buffer))) {
    const end = m.index + m[0].length;
    const s = buffer.slice(start, end).trim();
    // Very short pieces ("Oh." "Hi!") ride along with the next sentence.
    if (s.split(/\s+/).length < 3) continue;
    sentences.push(s);
    start = end;
  }
  return { sentences, rest: buffer.slice(start) };
}

/** Share of `heard`'s words that are in `said` (to ignore the tutor's own voice picked up by the mic). */
export function echoShare(heard: string, said: string): number {
  const h = tokenize(heard).map((t) => t.w);
  if (!h.length) return 0;
  const s = new Set(tokenize(said).map((t) => t.w));
  return h.filter((w) => s.has(w)).length / h.length;
}

/* ---------------- saving a call to progress ---------------- */

/**
 * A finished call as session results (mode "call"): the answers in up to CALL_PARTS groups,
 * each scored like free speech, so sounds and Clear & Confident areas measured in real
 * conversation update the learner's plan, focus areas and boosters.
 */
export function callResults(answers: Assessment[], areas: Record<string, number>): ItemResult[] {
  const list = answers.filter((a) => a.words.length);
  if (!list.length) return [];
  const groups = Math.min(CALL_PARTS, list.length);
  const out: ItemResult[] = [];
  for (let g = 0; g < groups; g++) {
    const part = list.slice(Math.floor((g * list.length) / groups), Math.floor(((g + 1) * list.length) / groups));
    const a = mergeAssessments(part);
    if (!a) continue;
    const s = assessTalk(a, []);
    out.push({
      exerciseId: CALL_EXERCISE_ID,
      score: s.score,
      tries: 1,
      engine: "azure",
      notes: (s.issues ?? []).slice(0, 8),
      subscores: s.subscores,
      issues: (s.found ?? []).slice(0, 12),
      phonemes: (s.phonemes ?? []).slice(0, 80),
      rhythm: s.rhythm,
      speech: s.speech,
      quality: s.quality,
      areas: Object.keys(areas).length ? areas : undefined,
    });
  }
  return out;
}

/* ---------------- call settings ---------------- */

/**
 * How the learner wants calls to go:
 *  - corrections: "gentle" (the tutor recasts naturally, details on screen), "direct" (the tutor
 *    briefly points out the most important mistake, then carries on), "screen" (the tutor never
 *    corrects; feedback only on screen);
 *  - pace: how fast the tutor speaks ("slow" also means shorter sentences and simpler words);
 *  - liveFeedback: show feedback under each answer during the call (off: only in the report);
 *  - accent: accent coaching (today's sounds checked in every answer, quick drills).
 */
export interface TutorSettings {
  corrections: "gentle" | "direct" | "screen";
  pace: "normal" | "slow";
  liveFeedback: boolean;
  /** Accent coaching: the tutor works on the learner's weakest sounds live (see accent-coach.ts). */
  accent: boolean;
}

export const DEFAULT_SETTINGS: TutorSettings = { corrections: "gentle", pace: "normal", liveFeedback: true, accent: false };

export function settingsOf(raw: unknown): TutorSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<TutorSettings>;
  return {
    corrections: r.corrections === "direct" || r.corrections === "screen" ? r.corrections : "gentle",
    pace: r.pace === "slow" ? "slow" : "normal",
    liveFeedback: typeof r.liveFeedback === "boolean" ? r.liveFeedback : true,
    accent: r.accent === true,
  };
}

/* ---------------- topic categories ---------------- */

export type TopicCategory = "work" | "interviews" | "leadership" | "everyday";

export const TOPIC_CATEGORIES: { id: TopicCategory; title: string }[] = [
  { id: "work", title: "Work" },
  { id: "interviews", title: "Interviews" },
  { id: "leadership", title: "Leadership" },
  { id: "everyday", title: "Everyday" },
];

/** Which shelf a situation goes on in the Tutor tab. */
export function categoryOf(t: TutorTopic): TopicCategory {
  if (t.track === "confident") return "leadership";
  if (t.goals.includes("interviews") && !t.goals.includes("social")) return "interviews";
  if (t.goals.includes("work") || t.goals.includes("presentations")) return "work";
  return "everyday";
}

/* ---------------- trying an answer again ---------------- */

/** The learner's answer with the corrections applied (when there's no better version to practise). */
export function applyFixes(said: string, fixes: { wrong: string; right: string }[]): string {
  let out = said;
  for (const f of fixes) {
    const i = out.toLowerCase().indexOf(f.wrong.toLowerCase());
    if (i >= 0) out = out.slice(0, i) + f.right + out.slice(i + f.wrong.length);
  }
  return out;
}

export interface PracticeResult {
  /** What they were practising, and what was heard. */
  target: string;
  said: string;
  /** 0–100: corrections used and words of the target said, weighted by how clearly. */
  score: number;
  matched: number;
  total: number;
  /** Target words that were left out or came out as another word. */
  missed: string[];
  /** Azure's pronunciation score for the attempt (null when not measured). */
  clarity: number | null;
  /** Each correction from that answer, and whether the attempt used the right form. */
  fixes: { wrong: string; right: string; used: boolean }[];
  /** A sound drill (accent coaching) rather than saying an answer again: how each word came out. */
  sound?: DrillResult;
}

/** Does `hay` contain `needle` as a run of words? */
function hasRun(hay: string[], needle: string[]): boolean {
  if (!needle.length) return false;
  for (let i = 0; i + needle.length <= hay.length; i++) if (needle.every((w, j) => hay[i + j] === w)) return true;
  return false;
}

/**
 * Was a correction used? Yes when the right form was said whole, or when every word the
 * correction changed was said and the old wrong form wasn't ("last week we launch" → "launched").
 */
export function fixUsed(said: string[], fix: { wrong: string; right: string }): boolean {
  const right = normalize(fix.right);
  if (hasRun(said, right)) return true;
  const before = new Set(normalize(fix.wrong));
  const changed = right.filter((w) => !before.has(w));
  const heard = new Set(said);
  return changed.length > 0 && changed.every((w) => heard.has(w)) && !hasRun(said, normalize(fix.wrong));
}

/**
 * Scoring a "say it again, better" attempt. What matters most is whether the corrections were
 * used, so with corrections the score is half that and half the share of target words said;
 * without any, it is just the share of words. Either way it's weighted by how clearly they came out.
 */
export function scorePractice(
  target: string,
  said: string,
  a: Assessment | null,
  fixes: { wrong: string; right: string }[] = [],
): PracticeResult {
  const want = normalize(target);
  const got = normalize(said);
  const ops = alignWords(want, got);
  const matched = ops.filter((o) => o.type === "match").length;
  const missed = ops.filter((o) => (o.type === "del" || o.type === "sub") && o.target).map((o) => o.target!);
  const total = want.length || 1;
  const clarity = a ? Math.round(a.accuracy) : null;
  const coverage = matched / total;
  const checked = fixes.map((f) => ({ wrong: f.wrong, right: f.right, used: fixUsed(got, f) }));
  const content = checked.length ? 0.5 * (checked.filter((f) => f.used).length / checked.length) + 0.5 * coverage : coverage;
  const score = Math.round(100 * content * (clarity === null ? 1 : 0.6 + (0.4 * clarity) / 100));
  return {
    target,
    said,
    score: Math.max(0, Math.min(100, score)),
    matched,
    total: want.length,
    missed: [...new Set(missed)].slice(0, 6),
    clarity,
    fixes: checked,
  };
}
