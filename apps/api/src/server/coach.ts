import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { CoachNotesSchema, type CoachNotes, type CoachRequest } from "@accent-quest/core/coach-types";
import { config } from "./config";

/*
 * The AI coach turns a session's measured pronunciation issues into plain-language advice
 * and fresh practice sentences. It never scores: grades come from Azure / the scoring
 * engine, so graduation stays based on measurement, not model judgment.
 */

export const COACH_MODEL = "claude-opus-5-5";

const SYSTEM = `You are the pronunciation coach inside Accent Quest, an app that helps adults learn a General American English accent.

After each practice session you receive the exercises, the learner's scores (0-100) and the specific issues the speech-scoring engine measured, such as which sound in which word was heard as a different sound (IPA). Write short, specific coaching notes.

Rules:
- Base everything on the measured issues. Never invent mistakes that aren't in the data.
- summary: 1-2 encouraging, specific sentences. Mention one concrete thing that went well and the single most important thing to work on next.
- focus: the 1-2 sound problems that matter most for being understood. For each: "sound" names it simply (for example "TH in think"), "problem" says in plain words what happened (for example "it came out as S, so think sounded like sink"), and "fix" gives one concrete mouth/tongue/lip instruction the learner can try right now. If every score is 90 or above, return a single focus item that names the next challenge to stretch them.
- drills: exactly 3 short, natural everyday American sentences (at most 10 words each) packed with the focus sounds. No names, no IPA, no numbers written as digits.
- Plain language a learner at intermediate English level understands. Warm and direct, never condescending. No markdown.`;

function describe(req: CoachRequest): string {
  const lines = [
    req.level ? `Level: ${req.level.title} (skill: ${req.level.skill})` : "Mixed daily review",
    `Session type: ${req.mode}. Session score: ${Math.round(req.score)}%.`,
    "",
    "Exercises (text -> score; measured issues):",
    ...req.items.map(
      (it) => `- "${it.text}" -> ${Math.round(it.score)}${it.issues.length ? `; ${it.issues.join("; ")}` : "; no issues"}`,
    ),
  ];
  if (req.weakSkills.length) lines.push("", `Weakest skills recently: ${req.weakSkills.join(", ")}`);
  return lines.join("\n");
}

export class CoachError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function coachSession(req: CoachRequest): Promise<CoachNotes> {
  const apiKey = config.anthropicKey();
  if (!apiKey) throw new CoachError("Coach is not configured", 503);
  const client = new Anthropic({ apiKey });

  try {
    const response = await client.beta.messages.parse({
      model: COACH_MODEL,
      max_tokens: 4000,
      // Server-side fallback: if a request is declined by a safety classifier, the API
      // retries it on a fallback model instead of returning nothing.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: betaZodOutputFormat(CoachNotesSchema) },
      system: SYSTEM,
      messages: [{ role: "user", content: describe(req) }],
    });

    if (response.stop_reason === "refusal" || !response.parsed_output) {
      throw new CoachError("The coach couldn't respond to this session.", 502);
    }
    const notes = response.parsed_output;
    return {
      summary: notes.summary.trim(),
      focus: notes.focus.slice(0, 2),
      drills: notes.drills.map((d) => d.trim()).filter(Boolean).slice(0, 3),
    };
  } catch (err) {
    if (err instanceof CoachError) throw err;
    if (err instanceof Anthropic.RateLimitError) throw new CoachError("The coach is busy — try again shortly.", 429);
    if (err instanceof Anthropic.AuthenticationError) throw new CoachError("Coach API key is invalid.", 503);
    if (err instanceof Anthropic.APIError) throw new CoachError(`Coach service error (${err.status ?? "network"}).`, 502);
    throw err;
  }
}
