import manifest from "./audio-manifest.json";

/*
 * The model voice. Every lesson text has a pre-generated, verified clip (npm run
 * audio:generate), served as a static file by the website under /audio/. Anything else
 * (a coach sentence, a role-play line) is read by the API's /v1/tts. Slow playback is the
 * same clip at SLOW_RATE with pitch preserved.
 */

const clips = manifest as Record<string, string>;

/** Playback rate for "slow" (pitch preserved). */
export const SLOW_RATE = 0.7;

/** The clip's path on the website ("/audio/….mp3"), or null if this text has none. */
export function clipFor(text: string): string | null {
  return clips[`normal:${text}`] ?? null;
}

/** Every clip: text → path on the website. */
export function allClips(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, path] of Object.entries(clips)) if (key.startsWith("normal:")) out[key.slice(7)] = path;
  return out;
}
