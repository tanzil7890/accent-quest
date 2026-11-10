/*
 * Pre-generates every lesson clip with the OpenAI voice into apps/web/public/audio/ and writes
 * packages/core/src/audio-manifest.json (text → clip), so the website plays them as static
 * files and the API can point the iPhone app at them (GET /v1/audio).
 *
 *   npm run audio:generate
 *
 * Every clip is verified: a speech-to-text model must hear exactly the expected text
 * (this catches empty or cut-off audio and blurred minimal pairs like "seat" → "sit").
 * Failures are regenerated, up to 5 tries. Results are recorded in scripts/audio-qa.json,
 * so re-runs only touch new or unverified clips. Reads OPENAI_API_KEY from .env.local.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ALL_LEVELS } from "@accent-quest/core/curriculum";
import { BANK } from "@accent-quest/core/bank";
import { WORD_BANK } from "@accent-quest/core/wordbank";
import { PACKS } from "@accent-quest/core/packs";
import { SCENARIOS } from "@accent-quest/core/roleplay";
import { spokenText } from "@accent-quest/core/confident";
import { MIC_CHECK_PHRASE, VOICE_PREVIEW_PHRASE } from "@accent-quest/core/phrases";
import { normalize } from "@accent-quest/core/scoring";
import { CHECK_MODELS, clipFileName, looksTruncated, synthesize, transcribe } from "../src/server/voice";

try {
  process.loadEnvFile(".env.local"); // config reads env lazily, so loading it here is in time
} catch {
  // No .env.local: rely on the shell environment.
}

if (!process.env.OPENAI_API_KEY) {
  console.error("OPENAI_API_KEY is missing. Add it to .env.local first (see .env.example).");
  process.exit(1);
}

const MAX_TRIES = 5;
// Clips are website assets; this script runs from apps/api.
const WEB = path.join(process.cwd(), "..", "web");
const outDir = path.join(WEB, "public", "audio");
const qaPath = path.join(process.cwd(), "scripts", "audio-qa.json");

type QaEntry = { text: string; heard: string; ok: boolean; tries: number };
const qa: Record<string, QaEntry> = existsSync(qaPath) ? JSON.parse(readFileSync(qaPath, "utf8")) : {};

const texts = new Set<string>([MIC_CHECK_PHRASE, VOICE_PREVIEW_PHRASE]);
// Lesson exercises (both courses), check-up and quick-check material, the word bank and language packs.
const packDrills = PACKS.flatMap((p) => Object.values(p.drills).flat());
for (const ex of [...ALL_LEVELS.flatMap((l) => l.pool), ...BANK.map((b) => b.ex), ...WORD_BANK.map((w) => w.ex), ...packDrills]) {
  if (ex.kind === "listen") ex.pair.forEach((w) => texts.add(w));
  else if (ex.kind === "word") texts.add(ex.word);
  else if (ex.kind === "phrase" || ex.kind === "intonation") texts.add(ex.text);
  else if (ex.kind === "stress") texts.add(ex.audioText ?? ex.word);
  else if (ex.kind === "choice" && ex.audioText) texts.add(ex.audioText);
  else if (ex.kind === "talk") texts.add(ex.prompt);
  else if (ex.kind === "odd") ex.words.forEach((w) => texts.add(w));
  // Clear & Confident: questions, example answers, scripts and strong versions.
  else if (ex.kind === "answer") [ex.prompt, ex.model].forEach((t) => t && texts.add(t));
  else if (ex.kind === "deliver") texts.add(spokenText(ex.text)); // pause marks read as natural breaks
  else if (ex.kind === "reframe") texts.add(ex.model);
}
// Role-play: each scenario's opening line and written fallback lines.
for (const s of SCENARIOS) [s.opener, ...s.fallbacks].forEach((t) => texts.add(t));

// Spacing is ignored so "ho-tel" matches "hotel".
const sameWords = (expected: string, heard: string) => normalize(expected).join("") === normalize(heard).join("");

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= 4) throw err;
      await new Promise((r) => setTimeout(r, 1500 * attempt)); // back off on rate limits
    }
  }
}

/**
 * A clip passes if either speech-to-text model hears exactly the expected words. The second
 * model is only asked when the first disagrees, which filters out checker quirks (e.g. a lone
 * word transcribed in another script) without letting genuinely wrong audio through.
 */
async function check(text: string, audio: Buffer): Promise<{ ok: boolean; heard: string }> {
  if (looksTruncated(audio, text)) return { ok: false, heard: "(empty or cut off)" };
  const heardAll: string[] = [];
  for (const model of CHECK_MODELS) {
    const heard = await withRetry(() => transcribe(audio, model));
    if (sameWords(text, heard)) return { ok: true, heard };
    heardAll.push(heard);
  }
  return { ok: false, heard: heardAll.join(" | ") };
}

const stats = { kept: 0, verifiedExisting: 0, generated: 0, flagged: [] as QaEntry[], errors: 0 };
const manifest: Record<string, string> = {};
const wanted = new Set<string>();

async function run(text: string) {
  const file = clipFileName(text);
  const target = path.join(outDir, file);
  wanted.add(file);

  try {
    if (existsSync(target)) {
      if (qa[file]?.ok) {
        stats.kept++;
        manifest[`normal:${text}`] = `/audio/${file}`;
        return;
      }
      const result = await check(text, readFileSync(target));
      if (result.ok) {
        qa[file] = { text, heard: result.heard, ok: true, tries: 0 };
        stats.verifiedExisting++;
        manifest[`normal:${text}`] = `/audio/${file}`;
        return;
      }
    }

    let best: { audio: Buffer; heard: string; ok: boolean } | null = null;
    let tries = 0;
    while (tries < MAX_TRIES) {
      tries++;
      const audio = await withRetry(() => synthesize(text));
      const result = await check(text, audio);
      if (!best || result.ok || audio.length > best.audio.length) best = { audio, ...result };
      if (result.ok) break;
    }
    writeFileSync(target, best!.audio);
    qa[file] = { text, heard: best!.heard, ok: best!.ok, tries };
    stats.generated++;
    if (!best!.ok) stats.flagged.push(qa[file]);
    manifest[`normal:${text}`] = `/audio/${file}`;
  } catch (err) {
    stats.errors++;
    console.error(`  ✗ "${text}":`, (err as Error).message);
  }
}

async function main() {
  mkdirSync(outDir, { recursive: true });
  const queue = [...texts];
  console.log(`Checking ${queue.length} clips…`);
  let done = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (queue.length) {
        await run(queue.shift()!);
        if (++done % 25 === 0) console.log(`  ${done}/${texts.size}`);
      }
    }),
  );

  // Remove clips that are no longer used (old voice versions, deleted phrases, old slow clips).
  for (const f of readdirSync(outDir)) {
    if (f.endsWith(".mp3") && !wanted.has(f)) {
      unlinkSync(path.join(outDir, f));
      delete qa[f];
    }
  }

  const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(path.join(WEB, "..", "..", "packages", "core", "src", "audio-manifest.json"), JSON.stringify(sorted(manifest), null, 2) + "\n");
  writeFileSync(qaPath, JSON.stringify(sorted(qa), null, 2) + "\n");

  console.log(
    `Done: ${stats.kept} already verified, ${stats.verifiedExisting} existing clips verified, ` +
      `${stats.generated} (re)generated, ${stats.errors} errors.`,
  );
  if (stats.flagged.length) {
    console.log(`\n${stats.flagged.length} clip(s) never passed the check — listen to these:`);
    for (const f of stats.flagged) console.log(`  "${f.text}" → heard "${f.heard}"`);
  }
  if (stats.errors) process.exit(1);
}

void main();
