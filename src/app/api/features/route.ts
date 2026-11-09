import { features } from "@/server/config";
import { signedInUserId, unauthorized } from "@/server/http";

/** Which AI features are switched on (keys present). Never exposes the keys themselves. */
export async function GET() {
  // auth() reads the request, so this always runs at request time (env read live).
  if (!(await signedInUserId())) return unauthorized();
  return Response.json(features(), { headers: { "Cache-Control": "no-store" } });
}
