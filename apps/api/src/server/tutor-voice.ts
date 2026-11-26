import OpenAI from "openai";
import { TUTOR } from "@accent-quest/core/tutor";
import { config } from "./config";
import { TTS_MODEL } from "./voice";

/*
 * The tutor's voice on a call: each sentence is read aloud and streamed as raw 24 kHz, 16-bit
 * mono PCM, so it can start playing on the phone while the rest is still being made.
 *
 * Two voices:
 *  - ElevenLabs, when ELEVENLABS_API_KEY is set: starts faster and sounds more natural on a call.
 *    Each sentence is sent with the one before it, so the line flows instead of restarting.
 *  - OpenAI, the same voice model as the lessons: the default, and the backup. If ElevenLabs
 *    fails before any audio was sent, OpenAI reads that sentence and the next minute's, so a bad
 *    key or used-up quota doesn't add a failed request to every sentence.
 */

export type Pace = "normal" | "slow";

/**
 * Read `text` aloud; `onAudio` gets PCM chunks as they arrive (always whole 16-bit samples).
 * `previous` is what the tutor just said in the same line, so the voice can carry on from it.
 */
export type Speak = (text: string, onAudio: (pcm: Uint8Array) => void, signal: AbortSignal, pace?: Pace, previous?: string) => Promise<void>;

/* ---------------- OpenAI ---------------- */

const INSTRUCTIONS =
  "You are a warm, upbeat English tutor talking with a learner on a phone call. Speak naturally and " +
  "conversationally with a clear General American accent, at a relaxed pace a learner can follow. " +
  "Sound friendly and genuinely interested. Say exactly the given text.";

/** For learners who asked the tutor to slow down. */
const SLOW =
  " Speak noticeably slower than normal conversation, with a short pause between phrases, and pronounce each word clearly.";

let openai: OpenAI | null = null;
function openaiClient(): OpenAI {
  const apiKey = config.openaiKey();
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set");
  return (openai ??= new OpenAI({ apiKey, maxRetries: 1 }));
}

export const speakOpenAI: Speak = async (text, onAudio, signal, pace = "normal") => {
  const res = await openaiClient().audio.speech.create(
    { model: TTS_MODEL, voice: config.openaiVoice(), input: text, instructions: INSTRUCTIONS + (pace === "slow" ? SLOW : ""), response_format: "pcm" },
    { signal },
  );
  if (res.body) await forwardPcm(res.body as unknown as AsyncIterable<Uint8Array>, onAudio, signal);
};

/* ---------------- ElevenLabs ---------------- */

const ELEVENLABS_TTS = "https://api.elevenlabs.io/v1/text-to-speech";
/** A sentence takes well under a second to make; give up on one that hasn't finished in this long. */
const ELEVENLABS_TIMEOUT_MS = 15_000;
/** ElevenLabs' speed setting for learners who asked the tutor to slow down (1 is normal). */
export const ELEVENLABS_SLOW_SPEED = 0.85;
/** Models that take a language code; for the others it's left out. */
const LANGUAGE_CODE_MODELS = new Set(["eleven_flash_v2_5", "eleven_turbo_v2_5"]);

/** The request body for one sentence. */
export function elevenLabsRequest(text: string, pace: Pace = "normal", previous?: string) {
  const model = config.elevenlabsModel();
  return {
    text,
    model_id: model,
    ...(LANGUAGE_CODE_MODELS.has(model) ? { language_code: "en" } : {}),
    // Speaker boost adds latency and matters little for a stock voice.
    voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: false, speed: pace === "slow" ? ELEVENLABS_SLOW_SPEED : 1 },
    ...(previous ? { previous_text: previous } : {}),
  };
}

export const speakElevenLabs: Speak = async (text, onAudio, signal, pace = "normal", previous) => {
  const apiKey = config.elevenlabsKey();
  if (!apiKey) throw new Error("ELEVENLABS_API_KEY is not set");
  const url = `${ELEVENLABS_TTS}/${encodeURIComponent(config.elevenlabsVoice())}/stream?output_format=pcm_${TUTOR.voiceSampleRate}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "xi-api-key": apiKey, "content-type": "application/json" },
    body: JSON.stringify(elevenLabsRequest(text, pace, previous)),
    signal: AbortSignal.any([signal, AbortSignal.timeout(ELEVENLABS_TIMEOUT_MS)]),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`ElevenLabs ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`);
  }
  if (res.body) await forwardPcm(res.body as unknown as AsyncIterable<Uint8Array>, onAudio, signal);
};

/* ---------------- choosing ---------------- */

/**
 * Speak with `primary`; if it fails before sending any audio, `backup` reads the sentence and
 * stays in use for `restMs`. A failure after some audio was sent can't be patched over, so it's
 * thrown (the caller moves on to the next sentence).
 */
export function withBackup(primary: Speak, backup: Speak, name: string, restMs = 60_000, now = Date.now): Speak {
  let restUntil = 0;
  return async (text, onAudio, signal, pace, previous) => {
    if (now() >= restUntil) {
      let sent = false;
      try {
        return await primary(text, (pcm) => ((sent = true), onAudio(pcm)), signal, pace, previous);
      } catch (err) {
        if (signal.aborted) return;
        restUntil = now() + restMs;
        if (sent) throw err;
        console.warn(`[tutor] ${name} voice failed, using the backup for ${Math.round(restMs / 1000)} s:`, (err as Error).message);
      }
    }
    return backup(text, onAudio, signal, pace, previous);
  };
}

const elevenLabsFirst = withBackup(speakElevenLabs, speakOpenAI, "ElevenLabs");

/** Which voice the tutor uses now. */
export const tutorVoiceProvider = (): "elevenlabs" | "openai" => (config.elevenlabsKey() ? "elevenlabs" : "openai");

export const speakStream: Speak = (text, onAudio, signal, pace = "normal", previous) =>
  (tutorVoiceProvider() === "elevenlabs" ? elevenLabsFirst : speakOpenAI)(text, onAudio, signal, pace, previous);

/* ---------------- audio ---------------- */

/** Forward a byte stream as whole 16-bit samples (a network chunk can end halfway through one). */
export async function forwardPcm(body: AsyncIterable<Uint8Array>, onAudio: (pcm: Uint8Array) => void, signal: AbortSignal): Promise<void> {
  let carry: number | null = null;
  for await (const chunk of body) {
    if (signal.aborted) return;
    let bytes = chunk;
    if (carry !== null) {
      const joined = new Uint8Array(bytes.length + 1);
      joined[0] = carry;
      joined.set(bytes, 1);
      bytes = joined;
      carry = null;
    }
    if (bytes.length % 2) {
      carry = bytes[bytes.length - 1];
      bytes = bytes.subarray(0, bytes.length - 1);
    }
    if (bytes.length) onAudio(bytes);
  }
}
