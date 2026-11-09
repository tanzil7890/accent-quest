import { CoachRequestSchema } from "@/lib/coach-types";
import { COACH_MODEL, CoachError, coachSession } from "@/server/coach";
import { saveCoachNotes } from "@/server/progress-repo";
import { hasDatabase, signedInUserId, unauthorized } from "@/server/http";
import { features } from "@/server/config";
import { allow, notConfigured, tooMany } from "@/server/rate-limit";

/** A real session summary is a few KB; anything far larger is rejected before parsing. */
const MAX_BODY_BYTES = 16_000;

export async function POST(req: Request) {
  const userId = await signedInUserId();
  if (!userId) return unauthorized();
  if (!features().coach) return notConfigured("AI coach");
  if (!allow(`coach:${userId}`, 8)) return tooMany();

  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) return Response.json({ error: "Session summary too large" }, { status: 413 });
  const raw = await req.text().catch(() => "");
  if (raw.length > MAX_BODY_BYTES) return Response.json({ error: "Session summary too large" }, { status: 413 });

  let body: unknown = null;
  try {
    body = JSON.parse(raw);
  } catch {
    // fall through to the schema error below
  }
  const parsed = CoachRequestSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Invalid session summary" }, { status: 400 });

  try {
    const notes = await coachSession(parsed.data);
    // Keep a record of the advice with the session it reviewed (never blocks the reply).
    if (parsed.data.sessionId && hasDatabase()) {
      await saveCoachNotes(userId, parsed.data.sessionId, notes, COACH_MODEL).catch((e) => console.error("[coach:save]", e));
    }
    return Response.json(notes, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof CoachError) return Response.json({ error: err.message }, { status: err.status });
    console.error("[coach]", err);
    return Response.json({ error: "Coach unavailable" }, { status: 502 });
  }
}
