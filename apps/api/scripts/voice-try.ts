/*
 * Hear and time the tutor's two voices side by side: npm run voice:try [-- <folder>]
 *
 * Reads ELEVENLABS_API_KEY (and the optional ELEVENLABS_TUTOR_VOICE_ID / ELEVENLABS_TUTOR_MODEL)
 * and OPENAI_API_KEY from .env.local, reads a short tutor line with each voice the way a call
 * does (one request per sentence, each with the sentence before it), prints how long the first
 * audio took, and saves one WAV per voice to listen to. Costs a few hundred characters per voice.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { TUTOR } from "@accent-quest/core/tutor";
import { config } from "../src/server/config";
import { speakElevenLabs, speakOpenAI, type Pace, type Speak } from "../src/server/tutor-voice";
import { wavFile } from "../src/speech/wav";

try {
  process.loadEnvFile(".env.local"); // config reads env lazily, so loading it here is in time
} catch {
  // No .env.local: rely on the shell environment.
}

const LINE = [
  "Oh, that sounds like a busy week!",
  "So what was the hardest part of the launch for you?",
  "Take your time, there's no rush.",
];

const out = path.resolve(process.argv[2] ?? path.join(tmpdir(), "accent-quest-voice-try"));
mkdirSync(out, { recursive: true });

async function run(name: string, speak: Speak, pace: Pace) {
  const chunks: Uint8Array[] = [];
  const firstAudio: number[] = [];
  const started = performance.now();
  for (const [i, sentence] of LINE.entries()) {
    const t0 = performance.now();
    let first = true;
    await speak(
      sentence,
      (pcm) => {
        if (first) firstAudio.push(performance.now() - t0);
        first = false;
        chunks.push(pcm);
      },
      new AbortController().signal,
      pace,
      LINE.slice(Math.max(0, i - 2), i).join(" ") || undefined,
    );
  }
  const bytes = chunks.reduce((n, c) => n + c.length, 0);
  const file = path.join(out, `${name}-${pace}.wav`);
  writeFileSync(file, Buffer.from(await wavFile(chunks, TUTOR.voiceSampleRate).arrayBuffer()));
  const ms = firstAudio.map((t) => Math.round(t));
  console.log(
    `${name.padEnd(10)} ${pace.padEnd(6)} first audio ${ms.join(" / ")} ms (per sentence)  ` +
      `audio ${(bytes / 2 / TUTOR.voiceSampleRate).toFixed(1)} s, made in ${((performance.now() - started) / 1000).toFixed(1)} s  → ${file}`,
  );
}

const voices: [string, Speak, boolean][] = [
  ["elevenlabs", speakElevenLabs, !!config.elevenlabsKey()],
  ["openai", speakOpenAI, !!config.openaiKey()],
];
if (!voices.some(([, , on]) => on)) {
  console.error("Neither ELEVENLABS_API_KEY nor OPENAI_API_KEY is set. Add them to .env.local first (see .env.example).");
  process.exit(1);
}
if (config.elevenlabsKey()) console.log(`ElevenLabs: voice ${config.elevenlabsVoice()}, model ${config.elevenlabsModel()}`);

let failed = false;
for (const [name, speak, on] of voices) {
  if (!on) {
    console.log(`${name.padEnd(10)} skipped (no key)`);
    continue;
  }
  for (const pace of ["normal", "slow"] as const) {
    await run(name, speak, pace).catch((err: Error) => {
      failed = true;
      console.error(`${name.padEnd(10)} ${pace.padEnd(6)} FAILED: ${err.message}`);
    });
  }
}
process.exit(failed ? 1 : 0);
