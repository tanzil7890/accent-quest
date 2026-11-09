import { auth } from "@clerk/nextjs/server";
import { hasDatabase, noDatabase, unauthorized } from "@/server/http";
import { teamSummary } from "@/server/team";

/** Company dashboard data: organization admins only, sharing members only. */
export async function GET() {
  const { userId, orgId, orgRole } = await auth();
  if (!userId) return unauthorized();
  if (!orgId) return Response.json({ error: "Choose your company workspace first." }, { status: 400 });
  if (orgRole !== "org:admin") return Response.json({ error: "Only workspace admins can see the team dashboard." }, { status: 403 });
  if (!hasDatabase()) return noDatabase();
  try {
    return Response.json(await teamSummary(orgId), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[team]", err);
    return Response.json({ error: "Couldn't load the team dashboard." }, { status: 500 });
  }
}
