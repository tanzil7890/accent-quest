import { z } from "zod";

/** What the app sends the coach after a session: text and measured issues only — never audio. */
export const CoachRequestSchema = z.object({
  level: z.object({ title: z.string().max(80), skill: z.string().max(80) }).nullable(),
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
export type CoachNotes = z.infer<typeof CoachNotesSchema>;
