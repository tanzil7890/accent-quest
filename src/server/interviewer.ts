import { z } from "zod";
import { ENGLISH_GOALS, FIELDS } from "@/lib/bank";
import { structured } from "./claude";

/*
 * The full check-up's warm-up conversation, turn by turn: the learner answers out loud,
 * the transcript of that answer (text only, never audio) goes to Claude, and Claude asks
 * one natural follow-up. It never comments on their English — scoring is Azure's job.
 * Transcripts are used for this one request and not stored.
 */

export const InterviewRequestSchema = z.object({
  turns: z
    .array(z.object({ question: z.string().max(300), answer: z.string().max(1200) }))
    .min(1)
    .max(3),
});

const SYSTEM = `You are a warm, curious conversation partner at the start of an American English pronunciation check-up.
The learner speaks; you only ask questions. Ask exactly ONE follow-up question that:
- connects to something specific they just said,
- invites them to talk for 30-60 seconds about their own life, work or plans,
- is short (at most 20 words), in plain everyday English.
Never comment on their English, never correct them, never give feedback or compliments. No lists, no emojis.`;

export async function nextQuestion(
  turns: z.infer<typeof InterviewRequestSchema>["turns"],
  learner: { englishGoal: string | null; field: string | null },
): Promise<string> {
  const goal = ENGLISH_GOALS.find((g) => g.id === learner.englishGoal)?.label;
  const field = FIELDS.find((f) => f.id === learner.field)?.label;
  const context = [goal && `They need English most for: ${goal}.`, field && `They work in or study: ${field}.`]
    .filter(Boolean)
    .join(" ");
  const transcript = turns.map((t) => `You asked: ${t.question}\nThey said: ${t.answer || "(nothing was recognised)"}`).join("\n\n");
  const out = await structured(z.object({ question: z.string() }), {
    system: SYSTEM,
    user: `${context}\n\n${transcript}\n\nYour next question:`,
    maxTokens: 400,
  });
  const q = out.question.trim().replace(/\s+/g, " ");
  if (!q || q.length > 200) throw new Error("Unusable question");
  return q.endsWith("?") || q.endsWith(".") ? q : `${q}?`;
}
