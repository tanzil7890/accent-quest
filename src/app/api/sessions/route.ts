import { after } from "next/server";
import { recordSession } from "@/server/progress-repo";
import { followUp } from "@/server/followups";
import { errorResponse, hasDatabase, noDatabase, readBody, requestTimezone, signedInUserId, unauthorized } from "@/server/http";
import { allow, tooMany } from "@/server/rate-limit";
import { RECORD_SESSION_MAX_BYTES, RecordSessionSchema } from "@/server/schemas";

/** Save a finished session. The server computes score, XP, streak, graduation and plan changes. */
export async function POST(req: Request) {
  const userId = await signedInUserId();
  if (!userId) return unauthorized();
  if (!hasDatabase()) return noDatabase();
  if (!allow(`sessions:${userId}`, 20)) return tooMany();
  const body = await readBody(req, RecordSessionSchema, RECORD_SESSION_MAX_BYTES);
  if (!body.ok) return body.response;
  try {
    const { state, outcome, effects } = await recordSession(userId, body.data, requestTimezone(req));
    // Fresh practice sentences, new tips and check-up summaries: after the learner has their result.
    after(() => followUp(userId, state, effects).catch((err) => console.warn("[follow-up]", err)));
    return Response.json({ state, outcome }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err, "sessions");
  }
}
