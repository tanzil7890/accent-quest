import { eq } from "drizzle-orm";
import { features } from "@/server/config";
import { getDb, schema } from "@/server/db";
import { readBody, signedInUserId, unauthorized } from "@/server/http";
import { InterviewRequestSchema, nextQuestion } from "@/server/interviewer";
import { allow, notConfigured, tooMany } from "@/server/rate-limit";

/**
 * The check-up's AI interviewer: given the questions so far and what the learner said
 * (text only), returns one follow-up question. The browser falls back to written
 * questions if this is unavailable.
 */
export async function POST(req: Request) {
  const userId = await signedInUserId();
  if (!userId) return unauthorized();
  if (!features().coach) return notConfigured("AI interviewer");
  if (!allow(`interview:${userId}`, 10)) return tooMany();
  const body = await readBody(req, InterviewRequestSchema, 8_000);
  if (!body.ok) return body.response;
  try {
    const [user] = await getDb()
      .select({ englishGoal: schema.users.englishGoal, field: schema.users.field })
      .from(schema.users)
      .where(eq(schema.users.id, userId));
    const question = await nextQuestion(body.data.turns, user ?? { englishGoal: null, field: null });
    return Response.json({ question }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.warn("[interview]", (err as Error).message);
    return Response.json({ error: "The interviewer is unavailable." }, { status: 502 });
  }
}
