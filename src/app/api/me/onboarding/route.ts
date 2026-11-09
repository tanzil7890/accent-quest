import { completeOnboarding, loadState } from "@/server/progress-repo";
import { errorResponse, hasDatabase, noDatabase, readBody, requestTimezone, signedInUserId, unauthorized } from "@/server/http";
import { OnboardingSchema } from "@/server/schemas";

export async function POST(req: Request) {
  const userId = await signedInUserId();
  if (!userId) return unauthorized();
  if (!hasDatabase()) return noDatabase();
  const body = await readBody(req, OnboardingSchema, 2_000);
  if (!body.ok) return body.response;
  try {
    await completeOnboarding(userId, { ...body.data, timezone: requestTimezone(req) });
    return Response.json((await loadState(userId))!.state);
  } catch (err) {
    return errorResponse(err, "onboarding");
  }
}
