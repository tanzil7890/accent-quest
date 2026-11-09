import { eq } from "drizzle-orm";
import { features } from "@/server/config";
import { getDb, schema } from "@/server/db";
import { readBody, signedInUserId, unauthorized } from "@/server/http";
import { nextLine, RoleplayRequestSchema } from "@/server/roleplay";
import { allow, notConfigured, tooMany } from "@/server/rate-limit";

/** The role-play character's next line (the browser falls back to written lines if this fails). */
export async function POST(req: Request) {
  const userId = await signedInUserId();
  if (!userId) return unauthorized();
  if (!features().coach) return notConfigured("Role-play");
  if (!allow(`roleplay:${userId}`, 20)) return tooMany();
  const body = await readBody(req, RoleplayRequestSchema, 12_000);
  if (!body.ok) return body.response;
  try {
    const [user] = await getDb()
      .select({ englishGoal: schema.users.englishGoal, field: schema.users.field })
      .from(schema.users)
      .where(eq(schema.users.id, userId));
    const line = await nextLine(body.data.scenario, body.data.turns, user ?? { englishGoal: null, field: null });
    return Response.json({ question: line }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.warn("[roleplay]", (err as Error).message);
    return Response.json({ error: "The role-play partner is unavailable." }, { status: 502 });
  }
}
