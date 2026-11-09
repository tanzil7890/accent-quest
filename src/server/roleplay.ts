import { z } from "zod";
import { ENGLISH_GOALS, FIELDS } from "@/lib/bank";
import { ROLEPLAY_TURNS, SCENARIO_BY_ID } from "@/lib/roleplay";
import { structured } from "./claude";

/*
 * The role-play character. Gets the conversation so far as text (what the learner said,
 * as recognised — never audio), replies in character with one short line. Nothing is stored.
 */

export const RoleplayRequestSchema = z.object({
  scenario: z.string().max(40),
  turns: z
    .array(z.object({ ai: z.string().max(400), learner: z.string().max(1200) }))
    .min(1)
    .max(ROLEPLAY_TURNS),
});

export async function nextLine(
  scenarioId: string,
  turns: z.infer<typeof RoleplayRequestSchema>["turns"],
  learner: { englishGoal: string | null; field: string | null },
): Promise<string> {
  const scenario = SCENARIO_BY_ID[scenarioId];
  if (!scenario) throw new Error("Unknown scenario");
  const field = FIELDS.find((f) => f.id === learner.field)?.label;
  const goal = ENGLISH_GOALS.find((g) => g.id === learner.englishGoal)?.label;
  const last = turns.length >= ROLEPLAY_TURNS - 1;
  const system = `You are ${scenario.character}, in ${scenario.setting}. You are talking with an adult who is practising spoken American English.
Stay in character and keep it natural and friendly. Reply to what they actually said, in at most two short sentences (under 35 words),
and end with one open question they can answer in 20-40 seconds.${last ? " This is your last line: wrap up warmly with one final, easy question." : ""}
Never mention pronunciation, accents or their English, never correct them, never praise their language. No lists, no emojis, no stage directions.
${field ? `They work in or study: ${field}.` : ""} ${goal ? `They need English for: ${goal}.` : ""}`;
  const transcript = turns.map((t) => `You: ${t.ai}\nThem: ${t.learner || "(nothing was recognised)"}`).join("\n");
  const out = await structured(z.object({ line: z.string() }), {
    system,
    user: `${transcript}\n\nYour next line:`,
    maxTokens: 400,
  });
  const line = out.line.trim().replace(/\s+/g, " ").replace(/^["“]|["”]$/g, "");
  if (!line || line.length > 280) throw new Error("Unusable line");
  return line;
}
