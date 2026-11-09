import { eq } from "drizzle-orm";
import { z } from "zod";
import { features } from "@/server/config";
import { getDb, schema } from "@/server/db";
import { hasDatabase, signedInUserId, unauthorized } from "@/server/http";
import { allow, tooMany } from "@/server/rate-limit";
import { judgeAnswer, MAX_AUDIO_BYTES, transcribeVerbatim } from "@/server/speaking";

/**
 * Clear & Confident: one spoken answer in, the word-for-word transcript (fillers kept) and,
 * for questions, Claude's structure labels out. The recording is used for this request
 * only and never stored; neither is the transcript. Either part may come back null — the
 * browser then scores with what it has (Azure's own transcript, no structure labels).
 */

const Fields = z.object({
  kind: z.enum(["answer", "deliver", "reframe"]),
  prompt: z.string().max(400).optional(),
  /** Azure's transcript, used if transcription fails. */
  fallback: z.string().max(2000).optional(),
  seconds: z.coerce.number().min(0).max(120),
  limit: z.coerce.number().min(5).max(120).optional(),
});

export async function POST(req: Request) {
  const userId = await signedInUserId();
  if (!userId) return unauthorized();
  if (!allow(`speaking:${userId}`, 12)) return tooMany();
  if (Number(req.headers.get("content-length") ?? 0) > MAX_AUDIO_BYTES + 20_000) {
    return Response.json({ error: "Recording too large" }, { status: 413 });
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }
  const parsed = Fields.safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string")));
  if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });
  const { kind, prompt, fallback, seconds, limit } = parsed.data;
  const audio = form.get("audio");
  const on = features();

  // Both at once: Claude labels structure from Azure's transcript (fillers don't matter for
  // that), while Whisper writes the word-for-word one used to count fillers.
  const transcribe = async (): Promise<string | null> => {
    if (!on.voice || !(audio instanceof Blob) || audio.size === 0 || audio.size > MAX_AUDIO_BYTES) return null;
    try {
      return await transcribeVerbatim(audio);
    } catch (err) {
      console.warn("[speaking] transcription failed:", (err as Error).message);
      return null;
    }
  };
  const judgeIt = async () => {
    const text = fallback ?? "";
    if (kind !== "answer" || !on.coach || !prompt || text.split(/\s+/).filter(Boolean).length < 5) return null;
    try {
      const role = hasDatabase()
        ? ((await getDb().select({ role: schema.users.role }).from(schema.users).where(eq(schema.users.id, userId)))[0]?.role ?? null)
        : null;
      return await judgeAnswer({ prompt, transcript: text, seconds, limit: limit ?? 60, role });
    } catch (err) {
      console.warn("[speaking] judge failed:", (err as Error).message);
      return null;
    }
  };
  const [transcript, judge] = await Promise.all([transcribe(), judgeIt()]);

  return Response.json({ transcript, judge }, { headers: { "Cache-Control": "no-store" } });
}
