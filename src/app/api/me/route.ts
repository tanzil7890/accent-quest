import { currentUser } from "@clerk/nextjs/server";
import { ensureUser, loadState, updateProfile } from "@/server/progress-repo";
import { errorResponse, hasDatabase, noDatabase, readBody, requestTimezone, signedInUserId, unauthorized } from "@/server/http";
import { ProfilePatchSchema } from "@/server/schemas";

/** The signed-in learner's full state. Creates their row on first visit. */
export async function GET() {
  const userId = await signedInUserId();
  if (!userId) return unauthorized();
  if (!hasDatabase()) return noDatabase();
  try {
    let loaded = await loadState(userId);
    if (!loaded) {
      const u = await currentUser();
      await ensureUser(userId, {
        email: u?.primaryEmailAddress?.emailAddress ?? null,
        name: u?.firstName ?? "",
      });
      loaded = await loadState(userId);
    }
    return Response.json(loaded!.state, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err, "me");
  }
}

export async function PATCH(req: Request) {
  const userId = await signedInUserId();
  if (!userId) return unauthorized();
  if (!hasDatabase()) return noDatabase();
  const body = await readBody(req, ProfilePatchSchema, 2_000);
  if (!body.ok) return body.response;
  try {
    await updateProfile(userId, { ...body.data, timezone: requestTimezone(req) });
    return Response.json((await loadState(userId))!.state);
  } catch (err) {
    return errorResponse(err, "me:patch");
  }
}
