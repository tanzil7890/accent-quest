import { z } from "zod";

/** What the app sends the coach after a session: text and measured issues only — never audio. */
export const CoachRequestSchema = z.object({
  level: z.object({ title: z.string().max(80), skill: z.string().max(80) }).nullable().default(null),
  mode: z.enum(["practice", "exam", "review"]),
  score: z.number().min(0).max(100),
  items: z
    .array(
      z.object({
        text: z.string().max(200),
        score: z.number().min(0).max(100),
        issues: z.array(z.string().max(160)).max(6),
      }),
    )
    .max(14),
  weakSkills: z.array(z.string().max(80)).max(5),
  /** The saved session these notes are for, so they're kept with it. */
  sessionId: z.string().uuid().optional(),
});
export type CoachRequest = z.infer<typeof CoachRequestSchema>;

/** The coach's reply, enforced with structured output. */
export const CoachNotesSchema = z.object({
  summary: z.string(),
  focus: z.array(
    z.object({
      sound: z.string(),
      problem: z.string(),
      fix: z.string(),
    }),
  ),
  drills: z.array(z.string()),
});
// Written out rather than z.infer so the API description can be generated from it; the
// check below keeps it identical to the schema.
/** The coach's notes on one session: a summary, one or two sounds to fix, and practice sentences. */
export interface CoachNotes {
  summary: string;
  focus: { sound: string; problem: string; fix: string }[];
  drills: string[];
}
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const coachNotesMatch: Same<CoachNotes, z.infer<typeof CoachNotesSchema>> = true;
void coachNotesMatch;
