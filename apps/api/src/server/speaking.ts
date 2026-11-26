import OpenAI, { toFile } from "openai";
import { z } from "zod";
import type { Judge } from "@accent-quest/core/speaking";
import { ROLES } from "@accent-quest/core/confident";
import { structured } from "./claude";
import { config } from "./config";

/*
 * Clear & Confident: what the learner said, word for word, and how it was structured.
 *
 * Transcription: Azure's recogniser (which measures pace and melody) silently drops "um" and
 * "uh". Whisper, prompted with a disfluent example, keeps them — so for this course the
 * speech stream (src/speech/session.ts) sends the recording to OpenAI once, only to be
 * transcribed. It is never stored.
 *
 * Structure: Claude reads the transcript (text only, not stored) and returns labels —
 * did the first sentence answer the question, how tight was it — plus a shorter version of
 * the learner's own answer and one tip. Fixed rules in core/speaking.ts turn the labels into
 * scores, so Claude labels; it doesn't pick numbers.
 */

/** A disfluent prompt makes Whisper write fillers down instead of cleaning them up. */
const VERBATIM_PROMPT = "Umm, so, uh, let me think, like, hmm... Okay, um, here's what I'm, uh, thinking.";
export const TRANSCRIBE_MODEL = "whisper-1";
/**
 * Whisper keeps the "um"s but quietly corrects grammar ("we launch" comes out "we launched"), so
 * corrections come from this model, which writes the words as said (and leaves out most fillers).
 * Tested on learner answers with and without mistakes: it kept "we launch" and "it work" where
 * they were said, and didn't invent mistakes in correct speech. Priming Whisper with mistakes in
 * its prompt did the opposite: it dropped real "-ed" endings.
 */
export const EXACT_MODEL = "gpt-4o-transcribe";
export async function transcribeVerbatim(audio: Blob): Promise<string> {
  const apiKey = config.openaiKey();
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set");
  const type = audio.type || "audio/webm";
  const ext = type.includes("mp4") || type.includes("m4a") ? "m4a" : type.includes("ogg") ? "ogg" : type.includes("wav") ? "wav" : "webm";
  const file = await toFile(Buffer.from(await audio.arrayBuffer()), `answer.${ext}`, { type });
  const out = await new OpenAI({ apiKey }).audio.transcriptions.create({
    file,
    model: TRANSCRIBE_MODEL,
    language: "en",
    prompt: VERBATIM_PROMPT,
  });
  return out.text.trim();
}

/** The words as said, mistakes included (see EXACT_MODEL). */
export async function transcribeExact(audio: Blob): Promise<string> {
  const apiKey = config.openaiKey();
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set");
  const file = await toFile(Buffer.from(await audio.arrayBuffer()), "answer.wav", { type: audio.type || "audio/wav" });
  const out = await new OpenAI({ apiKey }).audio.transcriptions.create({ file, model: EXACT_MODEL, language: "en", prompt: VERBATIM_PROMPT });
  return out.text.trim();
}

const JudgeSchema = z.object({
  point: z.enum(["yes", "partly", "no"]),
  concise: z.enum(["tight", "mostly-tight", "some-padding", "rambling", "off-topic"]),
  tighter: z.string(),
  tip: z.string(),
});

const SYSTEM = `You coach people to speak clearly, concisely and with authority at work, like a confident founder or manager.
You read the transcript of ONE spoken answer and label its structure. Do not judge grammar, accent, vocabulary or the opinions expressed.
Filler words (um, uh, like) and hedges (I think, maybe) are measured separately — ignore them when labelling.

point — is the answer, decision or ask in the FIRST sentence?
  yes: the first sentence states the main point. partly: the point comes in the second or third sentence. no: it comes late, or never.
concise — how tight is it for what was asked?
  tight: every sentence earns its place. mostly-tight: one small detour. some-padding: some repetition or warm-up.
  rambling: the point is buried in extra words. off-topic: mostly doesn't answer the question.
tighter — the speaker's OWN answer rewritten point-first in about half the words, as they could say it out loud.
  Keep their facts and meaning; never invent numbers, names or claims. Plain spoken English, no lists. At most 50 words.
tip — ONE concrete thing to do next time, at most 20 words, addressed to them ("Start with…"). No praise, no grammar notes.`;

/** Claude's labels for one answer, or null if Claude is unavailable. */
export async function judgeAnswer(input: { prompt: string; transcript: string; seconds: number; limit: number; role: string | null }): Promise<Judge> {
  const role = ROLES.find((r) => r.id === input.role)?.label;
  const out = await structured(JudgeSchema, {
    system: SYSTEM,
    user: [
      role ? `The speaker is: ${role}.` : "",
      `Question: ${input.prompt}`,
      `Time limit: ${input.limit} seconds. They spoke for ${Math.round(input.seconds)} seconds.`,
      `Transcript: ${input.transcript}`,
    ]
      .filter(Boolean)
      .join("\n"),
    maxTokens: 800,
  });
  return {
    point: out.point,
    concise: out.concise,
    tighter: out.tighter.trim().slice(0, 400),
    tip: out.tip.trim().slice(0, 200),
  };
}
