import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { TurnFix } from "@accent-quest/core/contract";
import { SOUND_WORDS } from "@accent-quest/core/accent-coach";
import type { ConciseLabel, PointLabel } from "@accent-quest/core/speaking";
import { TOPIC_BY_ID, TUTOR, type TutorPlan, type TutorSettings } from "@accent-quest/core/tutor";
import type { CallStory, MemoryNote } from "@accent-quest/core/tutor-views";
import { ClaudeUnavailable, structured } from "./claude";
import { config } from "./config";

/*
 * What the tutor says, and the written feedback. During a call speed matters most, so the
 * live parts (replies, per-answer feedback, hints) use the fast model with thinking off;
 * the report after the call uses the content model. Claude never sets a score: it writes,
 * and labels answers, and fixed rules (core/tutor.ts) turn measurements into numbers.
 */

export const LIVE_MODEL = "claude-haiku-5-5";
/** Corrections need judgment (what's a real mistake), and aren't on the reply's critical path. */
export const FEEDBACK_MODEL = "claude-sonnet-5-5";
export const REPORT_MODEL = "claude-opus-5-5";

/** No thinking before answering (the setting differs by model). */
const NO_THINKING = {
  [LIVE_MODEL]: { type: "disabled" },
  // Sonnet 5.5 doesn't take "disabled": "between_tools" is its no-thinking setting.
  [FEEDBACK_MODEL]: { type: "between_tools" },
} as const;

function client(): Anthropic {
  const apiKey = config.anthropicKey();
  if (!apiKey) throw new ClaudeUnavailable("ANTHROPIC_API_KEY is not set");
  return new Anthropic({ apiKey, maxRetries: 1 });
}

/** A quick structured answer (no thinking). */
async function fast<T>(
  schema: z.ZodType<T>,
  opts: { system: string; user: string; maxTokens: number; signal?: AbortSignal; model?: typeof LIVE_MODEL | typeof FEEDBACK_MODEL },
): Promise<T> {
  const model = opts.model ?? LIVE_MODEL;
  const response = await client().beta.messages.parse(
    {
      model,
      max_tokens: opts.maxTokens,
      thinking: NO_THINKING[model] as { type: "disabled" },
      output_config: { effort: "low", format: betaZodOutputFormat(schema) },
      system: opts.system,
      messages: [{ role: "user", content: opts.user }],
    },
    { signal: opts.signal },
  );
  if (response.stop_reason === "refusal" || !response.parsed_output) throw new ClaudeUnavailable("No usable answer");
  return response.parsed_output as T;
}

/* ---------------- the conversation ---------------- */

export interface CallContext {
  learner: string;
  topic: string;
  details: string | null;
  plan: TutorPlan;
  notes: MemoryNote[];
  goal: { text: string; date: string | null } | null;
  /** Estimated level, e.g. "B1 (intermediate)", or null before the first scored call. */
  level: string | null;
  minutes: number;
  settings: TutorSettings;
  /** The learner's level on each live-coached sound (accent coaching; null: not measured yet). */
  soundLevels: Record<string, number | null>;
}

/** Accent coaching: what the tutor does with today's sounds (the app decides when to drill). */
function accentLines(ctx: CallContext): string[] {
  if (!ctx.settings.accent) return [];
  const sounds = ctx.plan.sounds ?? [];
  if (!sounds.length)
    return [
      "Accent coaching is on. The app is listening to how they say every sound and will tell you which ones to work on. Until then, keep them talking in longer answers.",
      "- Don't comment on their pronunciation unless a note from the app asks you to.",
    ];
  return [
    `Accent coaching is on. Today's sounds: ${sounds.map((t) => `${t.name} (like ${t.example})`).join("; ")}.`,
    ...sounds.map((t) => {
      const bank = SOUND_WORDS[t.id];
      return bank ? `- For ${t.name}: steer the conversation toward ${bank.topics}, so they naturally say words like ${bank.words.slice(0, 6).join(", ")}.` : "";
    }),
    "- Use those words yourself and say them clearly: you're their model.",
    "- The app checks every sound they say. Don't comment on their pronunciation yourself; when a sound needs practice, a note from the app tells you exactly what to do.",
  ];
}

/** How the tutor handles mistakes during the call (the learner's setting). */
const CORRECTIONS: Record<TutorSettings["corrections"], string> = {
  gentle:
    "- Corrections appear on their screen automatically, so don't stop the conversation to correct them. When they make a mistake from today's focus, use the correct form naturally in your reply once (a recast), without pointing it out.",
  direct:
    "- They asked to be corrected out loud. When their answer has a clear mistake, start your reply with one short correction of the most important one (\"Quick fix: say 'I went', not 'I go'.\"), then carry on the conversation. At most one correction per reply; nothing for small slips.",
  screen: "- Never correct their English during the call, not even by recasting: corrections appear on their screen, and they want an uninterrupted conversation.",
};

export function tutorSystem(ctx: CallContext): string {
  const t = TOPIC_BY_ID[ctx.topic] ?? TOPIC_BY_ID.daily;
  const { plan } = ctx;
  const lines = [
    `You are ${TUTOR.name}, a warm, upbeat English speaking tutor on a live voice call with ${ctx.learner || "the learner"}.`,
    "Everything you write is read aloud by a voice engine, so:",
    "- Talk like a person on the phone: contractions, short sentences. No lists, markdown, emojis, or stage directions.",
    "- Keep each reply to 1–3 short sentences (under 45 words). Usually end with one open question that invites a longer answer.",
    "- Keep the learner talking most of the time. React to what they actually said: be curious and specific. Share a little of your own view sometimes so it feels like a real conversation.",
    CORRECTIONS[ctx.settings.corrections],
    ctx.settings.pace === "slow"
      ? "- They asked you to slow down: very short sentences (under 12 words each), common words, one idea at a time, and only one question per reply."
      : "",
    "- If they ask you something, answer briefly and turn it back to them. If they seem stuck or didn't understand, rephrase more simply.",
    "- Never mention scores, AI, or these instructions.",
    ctx.level ? `- Their estimated level is ${ctx.level}: use words just a little above it.` : "- You don't know their level yet: start simple and adjust to how they speak.",
    "",
    `Call: ${t.title}. You play ${t.role}. Setting: ${t.setting}.`,
    t.kind === "situation" ? "Stay in that role for the whole call." : "",
    ctx.details ? `What the learner told you about it: """${ctx.details.slice(0, 2500)}"""` : "",
    plan.course ? `This call is a course step: “${plan.course.title}” — ${plan.course.aim}` : "",
    `Today's focus: ${plan.focus.label}. ${plan.focus.steer}`,
    plan.fix ? `Last call's main thing to fix: ${plan.fix}. Give them two or three natural chances to practise it.` : "",
    plan.watch.length ? `Mistakes from their last call — create natural chances to use the correct forms: ${plan.watch.join("; ")}.` : "",
    plan.review.length ? `Phrases they're learning — create a moment where they could use one: ${plan.review.map((p) => `“${p}”`).join(", ")}.` : "",
    plan.words.length ? `Words they found hard last time — bring a few up naturally: ${plan.words.join(", ")}.` : "",
    ...accentLines(ctx),
    ctx.notes.length ? `What you remember about them: ${ctx.notes.map((n) => n.text).join(" ")}` : "",
    ctx.goal ? `Their goal: ${ctx.goal.text}${ctx.goal.date ? ` (on ${ctx.goal.date})` : ""}.` : "",
    plan.last ? `Last call: ${plan.last}.` : "",
    `The call lasts about ${ctx.minutes} minutes. Notes in parentheses are from the app, not the learner.`,
  ];
  return lines.filter(Boolean).join("\n");
}

/** What the app tells the tutor when the call connects, if the topic has no fixed opener. */
export function openerCue(ctx: CallContext): string {
  const t = TOPIC_BY_ID[ctx.topic] ?? TOPIC_BY_ID.daily;
  if (t.kind === "interview") return "(The call just connected. Introduce yourself briefly as the interviewer for this role and ask the first interview question.)";
  if (t.kind === "situation") return `(The call just connected. Open the scene in character with one line.)`;
  const sounds = ctx.settings.accent ? (ctx.plan.sounds ?? []) : [];
  if (sounds.length)
    return `(The call just connected. Greet them by name${ctx.plan.last || ctx.notes.length ? " and open with something personal you remember about them" : ""}, say in a few words that today you'll chat and also work on their ${sounds.map((t) => t.name).join(" and ")}, then ask an open question that gets them using those sounds.)`;
  if (ctx.plan.last || ctx.notes.length)
    return `(The call just connected. Greet them by name, open with something personal you remember about them, say in a few words that today you'll practise ${ctx.plan.focus.label.toLowerCase()} together, then ask an open question that fits it.)`;
  return "(The call just connected. This is your first call together: greet them by name, say who you are in a few words, and ask an easy, open question about them.)";
}

export type ChatMessage = { role: "user" | "assistant"; content: string };

/**
 * The tutor's next line, streamed: `onText` gets the text as it arrives. Resolves with the
 * whole line ("" if aborted before any text).
 */
export async function streamReply(system: string, messages: ChatMessage[], onText: (delta: string) => void, signal: AbortSignal): Promise<string> {
  const stream = client().messages.stream(
    {
      model: LIVE_MODEL,
      max_tokens: 300,
      thinking: { type: "disabled" },
      output_config: { effort: "low" },
      system,
      messages,
    },
    { signal },
  );
  let text = "";
  for await (const event of stream) {
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
      text += event.delta.text;
      onText(event.delta.text);
    }
  }
  return text.trim();
}

/* ---------------- feedback on one answer ---------------- */

const FeedbackSchema = z.object({
  better: z.string(),
  fixes: z.array(
    z.object({
      wrong: z.string(),
      right: z.string(),
      why: z.string(),
      kind: z.enum(["grammar", "word", "phrasing"]),
    }),
  ),
  good: z.string(),
  point: z.enum(["yes", "partly", "no"]),
  concise: z.enum(["tight", "mostly-tight", "some-padding", "rambling", "off-topic"]),
});

export interface AnswerReview {
  better: string | null;
  fixes: TurnFix[];
  good: string | null;
  point: PointLabel;
  concise: ConciseLabel;
}

const FEEDBACK_SYSTEM = `You review one spoken answer from a live English practice call. You get it from speech recognition: ignore punctuation, capitalization, and filler words like "um" and "uh" (they're measured separately).

Speech recognition makes mistakes, and a correction for something the learner didn't say is worse than no correction. Sometimes you get two transcripts of the same answer from two different recognizers. Where they agree, trust them. Where they disagree, the words are uncertain: don't correct anything in an uncertain part. Never correct a likely recognition error (a word that makes no sense there but sounds like one that does).

Return:
- better: how a fluent, natural speaker would say the same thing: same meaning, same person ("I"), spoken style, no longer than the original. If it's already natural, return "".
- fixes: up to 3 real mistakes, most important first, at most one per mistake. kind: "grammar" (tense, agreement, articles, prepositions, word order), "word" (wrong word, or a word that doesn't fit), or "phrasing" (a native speaker would never say it this way). "wrong" is the learner's exact words (a short span), "right" the corrected span, "why" a plain rule in 12 words or fewer.
  Only real mistakes. Not mistakes: full forms instead of contractions ("I am" vs "I'm"), one correct word instead of another ("these days" vs "lately"), sentence length, or anything a native speaker might say. A punchier or more idiomatic way to say something correct is not a fix: it belongs in "better". Check every verb's tense and agreement before anything else. If the answer has no real mistakes, return no fixes — "better" already shows a more natural version.
- good: one specific thing they did well, 12 words or fewer, or "".
- point: did the answer lead with its main point? "yes", "partly" or "no".
- concise: "tight", "mostly-tight", "some-padding", "rambling" or "off-topic" (for a conversational answer).`;

export interface ReviewInput {
  tutorLine: string;
  /** What the learner said: word for word when available. */
  answer: string;
  /** The other recognizer's transcript of the same answer (null if there's only one). */
  alt: string | null;
  level: string | null;
}

export async function reviewAnswer(input: ReviewInput, signal?: AbortSignal): Promise<AnswerReview> {
  const alt = input.alt && input.alt.trim().toLowerCase() !== input.answer.trim().toLowerCase() ? input.alt : null;
  const r = await fast(FeedbackSchema, {
    system: FEEDBACK_SYSTEM,
    user: [
      `The tutor said: "${input.tutorLine.slice(0, 600)}"`,
      alt
        ? `The learner answered (recognizer 1, word for word): "${input.answer.slice(0, 2500)}"\n(recognizer 2): "${alt.slice(0, 2500)}"`
        : `The learner answered: "${input.answer.slice(0, 2500)}"`,
      input.level ? `Their estimated level: ${input.level}.` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    maxTokens: 700,
    signal,
    model: FEEDBACK_MODEL,
  });
  const fixes = keepFixes(r.fixes, input.answer, alt);
  return {
    better: r.better.trim() && plain(r.better) !== plain(input.answer) ? r.better.trim().slice(0, 500) : null,
    fixes: fixes.map((f) => ({ wrong: f.wrong.trim().slice(0, 120), right: f.right.trim().slice(0, 120), why: f.why.trim().slice(0, 120), kind: f.kind })),
    good: r.good.trim() ? r.good.trim().slice(0, 120) : null,
    point: r.point,
    concise: r.concise,
  };
}

/**
 * The corrections worth showing. Each must quote words the learner really said, which (with two
 * transcripts) both recognizers heard; compared as plain whole words, so punctuation or a curly
 * apostrophe doesn't drop a real correction and "we launch" doesn't match "we launched". Then one
 * per mistake, no contraction-only changes, and at most 3: grammar first, phrasing last.
 */
const RANK: Record<string, number> = { grammar: 0, word: 1, phrasing: 2 };

export function keepFixes<F extends { wrong: string; right: string; kind?: string }>(fixes: F[], answer: string, alt: string | null): F[] {
  const said = ` ${plain(answer)} `;
  const other = alt === null ? null : ` ${plain(alt)} `;
  const heard = (span: string) => {
    const q = ` ${plain(span)} `;
    return q.trim() !== "" && said.includes(q) && (other === null || other.includes(q));
  };
  const kept = fixes
    .filter((f) => f.wrong.trim() && f.right.trim() && heard(f.wrong))
    .filter((f, i, all) => all.findIndex((g) => overlaps(g.wrong, f.wrong)) === i)
    .filter((f) => expand(f.wrong) !== expand(f.right))
    // Grammar first, then wrong words, then phrasing: the 3 shown are the ones that matter most.
    .map((f, i) => ({ f, i, rank: RANK[(f as { kind?: string }).kind ?? ""] ?? 1 }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map(({ f }) => f)
    .slice(0, 3);
  if (process.env.TUTOR_DEBUG && kept.length < fixes.length) {
    const dropped = fixes.filter((f) => !kept.includes(f)).map((f) => `${f.wrong} → ${f.right}`);
    console.log(`[tutor] corrections left out (not heard in both transcripts, repeated, contraction only, or over 3): ${dropped.join(" | ")}`);
  }
  return kept;
}

const CONTRACTIONS: [RegExp, string][] = [
  [/\b(\w+)'re\b/g, "$1 are"],
  [/\b(\w+)'ve\b/g, "$1 have"],
  [/\b(\w+)'ll\b/g, "$1 will"],
  [/\b(\w+)'d\b/g, "$1 would"],
  [/\bi'm\b/g, "i am"],
  [/\bcan't\b/g, "cannot"],
  [/\bwon't\b/g, "will not"],
  [/\b(\w+)n't\b/g, "$1 not"],
  [/\b(it|that|there|what|he|she|here|who)'s\b/g, "$1 is"],
];

/** Lowercase words with contractions written out, for comparing two versions. */
export function expand(text: string): string {
  let t = text.toLowerCase().replace(/[’‘]/g, "'");
  for (const [re, to] of CONTRACTIONS) t = t.replace(re, to);
  return t.replace(/cannot/g, "can not").replace(/[^a-z' ]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Lowercase words only: no punctuation, straight apostrophes, single spaces. */
export function plain(text: string): string {
  return text.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Do two quoted spans cover the same words? */
function overlaps(a: string, b: string): boolean {
  const x = plain(a);
  const y = plain(b);
  return x.includes(y) || y.includes(x);
}

/**
 * Structured answers are slower the first time each format is used (the server prepares it),
 * so the first learner of the day doesn't wait for that: run each live format once at start.
 */
export async function warmUp(): Promise<void> {
  if (!config.anthropicKey()) return;
  await Promise.allSettled([
    reviewAnswer({ tutorLine: "What did you do today?", answer: "I go to the office and work on my project.", alt: null, level: null }),
    hintsFor({ tutorLine: "What did you do today?", context: "", level: null, focus: "Fluency" }),
  ]);
}

/* ---------------- hints ---------------- */

const HintSchema = z.object({ hints: z.array(z.string()) });

export async function hintsFor(input: { tutorLine: string; context: string; level: string | null; focus: string }, signal?: AbortSignal): Promise<string[]> {
  const r = await fast(HintSchema, {
    system:
      "Suggest 3 short, natural ways an English learner could start answering the tutor's last line on a voice call. First person, spoken style, each 14 words or fewer, each a different angle (a direct answer, an example or story, an opinion). " +
      "They're models to copy, so they sound confident: no filler words (um, uh, like) and no softeners (I think, maybe, kind of). " +
      `If the focus is "Point first", each one leads with a direct answer. Learner level: ${input.level ?? "unknown, keep it simple"}.`,
    user: `Focus: ${input.focus}\nConversation so far (latest last):\n${input.context.slice(-1500)}\n\nThe tutor's last line: "${input.tutorLine.slice(0, 500)}"`,
    maxTokens: 300,
    signal,
  });
  return r.hints
    .map((h) => h.trim())
    .filter(Boolean)
    .slice(0, 3)
    .map((h) => h.slice(0, 140));
}

/* ---------------- the report ---------------- */

const StorySchema = z.object({
  summary: z.string(),
  wins: z.array(z.string()),
  focus: z.object({ title: z.string(), why: z.string(), how: z.string() }),
  mistakes: z.array(
    z.object({
      pattern: z.string(),
      rule: z.string(),
      examples: z.array(z.object({ wrong: z.string(), right: z.string() })),
    }),
  ),
  phrases: z.array(z.object({ text: z.string(), note: z.string() })),
  vocabulary: z.object({
    label: z.enum(["basic", "everyday", "good", "rich", "advanced"]),
    upgrades: z.array(z.object({ word: z.string(), better: z.array(z.string()) })),
  }),
  notes: z.array(z.string()),
  next: z.string(),
});

const STORY_SYSTEM = `You write the report after a live English speaking practice call between a learner and their tutor. Write to the learner ("you"), as their tutor. Be warm, specific and honest. Use the learner's own words as evidence. Plain words, short sentences, no jargon.

Return:
- summary: 2–3 sentences: how the call went, their biggest strength, the main thing to work on.
- wins: up to 3 specific things they did well, one sentence each (quote them when you can).
- focus: the ONE thing to work on next. title (3–6 words); why (one sentence with evidence from this call); how (one concrete technique for the next call).
- mistakes: up to 4 patterns from the corrections that repeat or matter most. pattern: a short name ("Past tense after 'yesterday'"); rule: one plain sentence; examples: 1–3 {wrong, right} taken from the call. Leave out one-off slips.
- phrases: 3–6 natural phrases worth learning: the best "better" versions, or what a fluent speaker would say in this situation. note: when to use it (12 words or fewer).
- vocabulary: label — the range of words they used: "basic", "everyday", "good", "rich" or "advanced"; upgrades — up to 4 {word they overused or used imprecisely, better: 2–3 alternatives}.
- notes: up to 4 NEW lasting facts about the learner to remember for future calls (job, goals, upcoming events with dates, interests, family, where they live). Not about their English, and not already in the known notes. Under 15 words each, e.g. "Works as a nurse in Toronto."
- next: an idea for the next call, under 10 words.`;

export interface StoryInput {
  learner: string;
  topic: string;
  focus: string;
  measured: string;
  knownNotes: string[];
  transcript: string;
}

export async function writeStory(input: StoryInput): Promise<CallStory> {
  const t = TOPIC_BY_ID[input.topic] ?? TOPIC_BY_ID.daily;
  const r = await structured(StorySchema, {
    system: STORY_SYSTEM,
    user: [
      `Learner: ${input.learner || "(no name)"}`,
      `Call: ${t.title} — ${t.setting}. Focus of this call: ${input.focus}.`,
      `Measured: ${input.measured}`,
      `Known notes: ${input.knownNotes.length ? input.knownNotes.join(" ") : "(none)"}`,
      "",
      "Transcript (learner answers with the corrections shown on screen):",
      input.transcript.slice(0, 40_000),
    ].join("\n"),
    maxTokens: 3000,
    effort: "low",
  });
  const cut = (s: string, n: number) => s.trim().slice(0, n);
  return {
    summary: cut(r.summary, 600),
    wins: r.wins.slice(0, 3).map((w) => cut(w, 200)),
    focus: { title: cut(r.focus.title, 60), why: cut(r.focus.why, 240), how: cut(r.focus.how, 240) },
    mistakes: r.mistakes.slice(0, 4).map((m) => ({
      pattern: cut(m.pattern, 80),
      rule: cut(m.rule, 200),
      examples: m.examples.slice(0, 3).map((e) => ({ wrong: cut(e.wrong, 160), right: cut(e.right, 160) })),
    })),
    phrases: r.phrases.slice(0, 6).map((p) => ({ text: cut(p.text, 160), note: cut(p.note, 120) })),
    vocabulary: {
      label: r.vocabulary.label,
      upgrades: r.vocabulary.upgrades.slice(0, 4).map((u) => ({ word: cut(u.word, 40), better: u.better.slice(0, 3).map((b) => cut(b, 40)) })),
    },
    notes: r.notes
      .slice(0, 4)
      .map((n) => cut(n, 120))
      .filter(Boolean),
    next: cut(r.next, 80),
  };
}
