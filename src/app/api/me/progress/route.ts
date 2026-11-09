import { loadState, resetProgress } from "@/server/progress-repo";
import { errorResponse, hasDatabase, noDatabase, signedInUserId, unauthorized } from "@/server/http";

/** Erase all progress (keeps the profile). */
export async function DELETE() {
  const userId = await signedInUserId();
  if (!userId) return unauthorized();
  if (!hasDatabase()) return noDatabase();
  try {
    await resetProgress(userId);
    return Response.json((await loadState(userId))!.state);
  } catch (err) {
    return errorResponse(err, "reset");
  }
}
