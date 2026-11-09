"use client";

import manifest from "./audio-manifest.json";
import { getFeatures } from "./features";
import { apiFetch } from "./api";

/*
 * The native-speaker model audio, best source first:
 *  1. Pre-generated natural OpenAI clips shipped with the app (all lesson audio).
 *  2. The API's voice (/v1/tts) for any other text (e.g. the coach's practice sentences),
 *     when the server has an OpenAI key.
 *  3. The browser's own speech synthesis, pinned to a US English voice.
 *
 * Browser TTS fails silently in several ways (network voices that never start, utterances
 * dropped when speak() follows cancel() too closely, a stuck "paused" engine, voices that
 * load late). So each request watches for the `start` event and, if it doesn't arrive,
 * falls back to the next voice — and finally reports an error so the UI can say so.
 */

// macOS novelty and low-fidelity voices: technically en-US, but useless as a pronunciation model.
const NOVELTY =
  /albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|junior|ralph|fred|kathy|grandma|grandpa|rocko|eddy|flo\b|reed|sandy|shelley/i;

function rank(v: SpeechSynthesisVoice): number {
  const n = v.name;
  if (NOVELTY.test(n)) return 90;
  if (/natural/i.test(n)) return 0; // Edge neural voices
  if (/premium|enhanced/i.test(n)) return 1; // Apple high-quality downloads
  if (
    /samantha|\bava\b|allison|\balex\b|\bnicky\b|\bevan\b|\bnoelle\b|\bzoe\b|\bsusan\b|\btom\b/i.test(
      n,
    )
  )
    return 2;
  if (/google us english/i.test(n)) return 3; // good, but a network voice that can fail silently
  if (/microsoft/i.test(n)) return 4;
  return v.localService ? 6 : 7;
}

const isUS = (v: SpeechSynthesisVoice) =>
  v.lang.replace("_", "-").toLowerCase() === "en-us";

function candidates(): SpeechSynthesisVoice[] {
  const voices = window.speechSynthesis.getVoices().filter((v) => !broken.has(v.voiceURI));
  // Novelty voices are never used: the browser default (tried last) is a better fallback.
  const us = voices.filter((v) => isUS(v) && !NOVELTY.test(v.name)).sort((a, b) => rank(a) - rank(b));
  if (us.length) return us;
  // No usable American voice installed: other English beats silence, but never mix it in
  // ahead of an American one — this is an American-accent model.
  return voices.filter((v) => /^en/i.test(v.lang) && !NOVELTY.test(v.name));
}

/** Voices that failed to start during this visit; skipped from then on. */
const broken = new Set<string>();
/** Strong references to live utterances: Chrome can garbage-collect them mid-speech. */
const live = new Set<SpeechSynthesisUtterance>();
/** Incremented per request; older requests stop retrying once superseded. */
let token = 0;

const START_TIMEOUT_MS = 1500;
const MAX_VOICE_ATTEMPTS = 2;

export function ttsSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    "SpeechSynthesisUtterance" in window
  );
}

function voicesReady(): Promise<void> {
  const synth = window.speechSynthesis;
  if (synth.getVoices().length) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = window.setTimeout(resolve, 1000);
    synth.addEventListener?.(
      "voiceschanged",
      () => {
        window.clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

type SpeakOptions = { rate?: number; onEnd?: () => void; onError?: () => void };

const clips = manifest as Record<string, string>;
let player: HTMLAudioElement | null = null;
/** Ends the clip currently playing (fires its onEnd) when something newer takes over. */
let endCurrent: (() => void) | null = null;
/** Set when the API's voice fails, so later requests go straight to the browser voice. */
let serverVoiceDown = false;
/** Clips fetched from the API this page load (text → object URL). */
const serverClips = new Map<string, string>();

/** The API's natural-voice clip for this text, fetched with the learner's sign-in (null on failure). */
async function serverClip(text: string): Promise<string | null> {
  const known = serverClips.get(text);
  if (known) return known;
  try {
    const res = await apiFetch(`/tts?text=${encodeURIComponent(text)}`);
    if (!res.ok) return null;
    const url = URL.createObjectURL(await res.blob());
    serverClips.set(text, url);
    return url;
  } catch {
    return null;
  }
}

/** True when this text has a pre-generated natural-voice clip. */
export function hasClip(text: string): boolean {
  return `normal:${text}` in clips;
}

/** Slow mode plays the same natural clip at 70% speed with pitch preserved. */
const SLOW_RATE = 0.7;

export function speak(text: string, opts: SpeakOptions = {}) {
  const slow = (opts.rate ?? 0.95) < 0.8;
  const my = ++token;
  stopAudio();

  const clip = clips[`normal:${text}`];
  if (clip) return playUrl(clip, my, text, opts, slow);

  void getFeatures().then((f) => {
    if (my !== token) return opts.onEnd?.();
    if (!f.voice || serverVoiceDown) return browserSpeak(text, opts);
    void serverClip(text).then((url) => {
      if (my !== token) return opts.onEnd?.();
      if (url) return playUrl(url, my, text, opts, slow, true);
      serverVoiceDown = true;
      browserSpeak(text, opts);
    });
  });
}

function playUrl(url: string, my: number, text: string, opts: SpeakOptions, slow: boolean, fromServer = false) {
  if (typeof Audio === "undefined") return browserSpeak(text, opts);
  // One reused element: once a tap has unlocked it, iOS lets it keep playing.
  player ??= new Audio();
  const a = player;
  let done = false;
  const settle = () => {
    if (done) return false;
    done = true;
    a.onended = a.onerror = null;
    if (endCurrent === finish) endCurrent = null;
    return true;
  };
  function finish() {
    if (settle()) opts.onEnd?.();
  }
  // If the natural voice can't load (offline, server error), fall back to the browser voice.
  const fallback = () => {
    if (!settle()) return;
    if (fromServer) serverVoiceDown = true;
    if (my === token) browserSpeak(text, opts);
    else opts.onEnd?.();
  };
  a.onended = finish;
  a.onerror = fallback;
  endCurrent = finish;
  a.src = url;
  // Set after src: some browsers reset the rate when a new source loads.
  a.preservesPitch = true;
  a.defaultPlaybackRate = a.playbackRate = slow ? SLOW_RATE : 1;
  a.play().catch((err: DOMException) => {
    if (err?.name === "AbortError") return finish();
    fallback();
  });
}

function stopAudio() {
  const end = endCurrent;
  endCurrent = null;
  if (player && !player.paused) player.pause();
  end?.();
}

function browserSpeak(text: string, opts: SpeakOptions = {}) {
  if (!ttsSupported()) {
    opts.onError?.();
    opts.onEnd?.();
    return;
  }
  const synth = window.speechSynthesis;
  const my = ++token;
  let done = false;
  const finish = (ok: boolean) => {
    if (done) return;
    done = true;
    if (!ok) opts.onError?.();
    opts.onEnd?.();
  };

  // Only cancel when something is actually queued, and give the engine a beat afterwards:
  // Chrome can silently drop an utterance spoken in the same tick as cancel().
  const busy = synth.speaking || synth.pending;
  if (busy) synth.cancel();
  if (synth.paused) synth.resume();

  const begin = () => attempt(candidates().slice(0, MAX_VOICE_ATTEMPTS), 0);
  if (busy) window.setTimeout(() => void voicesReady().then(begin), 80);
  // Speak synchronously when possible: iOS Safari only allows it inside the tap itself.
  else if (synth.getVoices().length) begin();
  else void voicesReady().then(begin);

  function attempt(list: SpeechSynthesisVoice[], i: number) {
    if (my !== token) return finish(true);
    // After the preferred voices, one last try with the browser's default voice.
    const voice = i < list.length ? list[i] : null;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = voice?.lang ?? "en-US";
    if (voice) u.voice = voice;
    u.rate = opts.rate ?? 0.95;
    u.volume = 1;

    let started = false;
    let settled = false;
    const settle = () => {
      settled = true;
      window.clearTimeout(watchdog);
      live.delete(u);
    };
    const fail = () => {
      if (settled) return;
      settle();
      if (voice) broken.add(voice.voiceURI);
      if (my !== token) return finish(true);
      synth.cancel();
      if (i < list.length) window.setTimeout(() => attempt(list, i + 1), 80);
      else finish(false);
    };

    u.onstart = () => {
      started = true;
      window.clearTimeout(watchdog);
    };
    u.onend = () => {
      if (settled) return;
      settle();
      finish(true);
    };
    u.onerror = (e) => {
      // Interrupted by a newer request or stopSpeaking(): not a failure.
      if (e.error === "interrupted" || e.error === "canceled") {
        if (settled) return;
        settle();
        return finish(true);
      }
      fail();
    };
    const watchdog = window.setTimeout(() => {
      if (!started) fail();
    }, START_TIMEOUT_MS);

    live.add(u);
    synth.speak(u);
  }
}

export function stopSpeaking() {
  token++;
  stopAudio();
  if (!ttsSupported()) return;
  const synth = window.speechSynthesis;
  if (synth.speaking || synth.pending) synth.cancel();
}

/** Name of the voice that will be tried first — handy for settings/debugging. */
export function preferredVoiceName(): string | null {
  if (!ttsSupported()) return null;
  return candidates()[0]?.name ?? null;
}
