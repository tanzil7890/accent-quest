import type { NextRequest } from "next/server";
import { features } from "@/server/config";
import { allow, notConfigured, tooMany } from "@/server/rate-limit";
import { signedInUserId, unauthorized } from "@/server/http";
import { MAX_TTS_CHARS, synthesizeChecked } from "@/server/voice";

/*
 * Natural-voice audio for text that isn't pre-generated (e.g. the coach's practice
 * sentences). Lesson audio is served as static files and never reaches this route.
 * Slow playback happens in the browser, so there's one clip per text.
 */

const cache = new Map<string, Uint8Array>();
const MAX_CACHE = 300;

export async function GET(req: NextRequest) {
  const userId = await signedInUserId();
  if (!userId) return unauthorized();
  if (!features().voice) return notConfigured("Natural voice");
  const text = (req.nextUrl.searchParams.get("text") ?? "").trim();
  if (!text || text.length > MAX_TTS_CHARS) {
    return Response.json({ error: `text must be 1-${MAX_TTS_CHARS} characters` }, { status: 400 });
  }

  let audio = cache.get(text);
  if (!audio) {
    if (!allow(`tts:${userId}`, 30)) return tooMany();
    try {
      audio = new Uint8Array(await synthesizeChecked(text));
    } catch (err) {
      console.error("[tts]", err);
      return Response.json({ error: "Voice service unavailable" }, { status: 502 });
    }
    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value!);
    cache.set(text, audio);
  }

  return new Response(audio as Uint8Array<ArrayBuffer>, {
    headers: {
      "Content-Type": "audio/mpeg",
      // Same text + mode always produces the same clip, so browsers can keep it.
      "Cache-Control": "public, max-age=604800",
    },
  });
}
