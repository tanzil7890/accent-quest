import { config, features } from "@/server/config";
import { allow, notConfigured, tooMany } from "@/server/rate-limit";
import { signedInUserId, unauthorized } from "@/server/http";

/*
 * Exchanges the Azure Speech key (server-only) for a short-lived token the browser can use
 * to run pronunciation assessment directly against Azure. Tokens last 10 minutes; we reuse
 * one for 9 to avoid hitting the token endpoint on every recording.
 */

let cached: { token: string; region: string; expiresAt: number } | null = null;

export async function POST() {
  const userId = await signedInUserId();
  if (!userId) return unauthorized();
  if (!features().scoring) return notConfigured("Pronunciation scoring");
  if (!allow(`token:${userId}`, 20)) return tooMany();

  const now = Date.now();
  if (!cached || cached.expiresAt - now < 60_000) {
    const region = config.azureRegion()!;
    const res = await fetch(`https://${region}.api.cognitive.microsoft.com/sts/v1.0/issueToken`, {
      method: "POST",
      headers: { "Ocp-Apim-Subscription-Key": config.azureKey()! },
      cache: "no-store",
    });
    if (!res.ok) {
      console.error("[speech-token] Azure returned", res.status);
      return Response.json(
        { error: res.status === 401 ? "Azure Speech key or region is wrong." : "Azure Speech is unavailable." },
        { status: 502 },
      );
    }
    cached = { token: await res.text(), region, expiresAt: now + 9 * 60_000 };
  }
  return Response.json(cached, { headers: { "Cache-Control": "no-store" } });
}
