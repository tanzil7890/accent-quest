import { createHash } from "node:crypto";
import OpenAI, { toFile } from "openai";
import { config } from "./config";

/*
 * The native-speaker model voice: OpenAI gpt-4o-mini-tts, steered with instructions to a
 * clear General American accent. Used both by the pre-generation script (all lesson
 * audio, shipped as static files and verified by transcription) and by /api/tts for text
 * that isn't pre-generated.
 *
 * Slow playback is done in the browser (same clip, 70% speed, pitch preserved): asking the
 * model to "speak slowly" proved unreliable, so one verified clip per phrase serves both.
 */

export const TTS_MODEL = "gpt-4o-mini-tts";
/** Speech-to-text models used to verify clips; the second is a tie-breaker. */
export const CHECK_MODELS = ["gpt-4o-mini-transcribe", "whisper-1"] as const;
/** Bump to regenerate every clip after changing the voice or instructions. */
export const VOICE_VERSION = "1";

const INSTRUCTIONS =
  "You are the model voice for an American English accent course. Speak with a clear, neutral " +
  "General American accent, like a friendly US news anchor or teacher. Pronounce every sound " +
  "precisely: full American R, final consonants, and natural American intonation (statements " +
  "fall at the end, yes/no questions rise). Say exactly the given text and nothing else. " +
  "Pace: natural, relaxed conversational speed.";

export const MAX_TTS_CHARS = 300;

function client(): OpenAI {
  const apiKey = config.openaiKey();
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set");
  return new OpenAI({ apiKey });
}

export async function synthesize(text: string): Promise<Buffer> {
  const res = await client().audio.speech.create({
    model: TTS_MODEL,
    voice: config.openaiVoice(),
    input: text,
    instructions: INSTRUCTIONS,
    response_format: "mp3",
  });
  return Buffer.from(await res.arrayBuffer());
}

/** What a speech-to-text model hears in a clip — used to verify generated audio. */
export async function transcribe(audio: Buffer, model: (typeof CHECK_MODELS)[number] = CHECK_MODELS[0]): Promise<string> {
  const res = await client().audio.transcriptions.create({
    file: await toFile(audio, "clip.mp3", { type: "audio/mpeg" }),
    model,
    language: "en",
  });
  return res.text;
}

/**
 * The TTS model occasionally returns empty or cut-off audio for very short text. Its MP3s
 * are 128 kbps, so size gives duration; anything far shorter than the words need is junk.
 */
export function looksTruncated(audio: Buffer, text: string): boolean {
  const seconds = (audio.length * 8) / 128_000;
  const words = text.trim().split(/\s+/).length;
  return seconds < 0.2 + 0.18 * words;
}

/** For on-demand text: retry once if the first clip comes back truncated. */
export async function synthesizeChecked(text: string): Promise<Buffer> {
  const first = await synthesize(text);
  if (!looksTruncated(first, text)) return first;
  const second = await synthesize(text);
  return looksTruncated(second, text) && second.length <= first.length ? first : second;
}

/** Stable file name for a clip, so regenerating only fills in what's missing. */
export function clipFileName(text: string): string {
  // "normal" stays in the hash so clips generated before slow mode moved to the browser keep their names.
  const hash = createHash("sha1")
    .update(`${VOICE_VERSION}|${TTS_MODEL}|${config.openaiVoice()}|normal|${text}`)
    .digest("hex")
    .slice(0, 16);
  return `${hash}.mp3`;
}
