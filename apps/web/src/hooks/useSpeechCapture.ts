"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SpeechErrorCode, SpeechTask, SpokenAnswer } from "@accent-quest/core/contract";
import { detectPitch, type PitchPoint } from "@accent-quest/core/pitch";
import type { Alternative, SpeechScore } from "@accent-quest/core/scoring";
import { isScripted } from "@accent-quest/core/speech-task";
import { getFeatures } from "@/lib/features";
import { openSpeechStream, SignedOutError, type SpeechStream } from "@/lib/speech-stream";

/*
 * One tap records the learner three ways at once:
 *  - speech scoring: the mic audio streams to the server, which scores it (Azure
 *    pronunciation assessment, pitch, transcript) and sends back the finished result;
 *    without a server key, the browser's SpeechRecognition (en-US) for scripted items,
 *  - a pitch tracker (for the browser fallback's intonation scoring),
 *  - a MediaRecorder clip so they can play themselves back against the model.
 * Scripted items end by themselves when the learner stops talking; free speech ends on Stop.
 */

interface SRAlternative {
  transcript: string;
  confidence: number;
}
interface SRResult {
  isFinal: boolean;
  length: number;
  [i: number]: SRAlternative;
}
interface SRResultEvent {
  resultIndex: number;
  results: { length: number; [i: number]: SRResult };
}
interface SRErrorEvent {
  error: string;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((e: SRResultEvent) => void) | null;
  onerror: ((e: SRErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type SRConstructor = new () => SpeechRecognitionLike;

export type CaptureError =
  | "unsupported"
  | "not-allowed"
  | "no-mic"
  | "no-speech"
  | "network"
  | "signed-out"
  | "busy"
  | "aborted"
  | "other";

export interface CaptureResult {
  /** Browser recognition (fallback): what it heard. */
  alternatives: Alternative[];
  audioUrl: string | null;
  pitch: PitchPoint[];
  /** Scored on the server: accent items. */
  score?: SpeechScore;
  /** Scored on the server: Clear & Confident. */
  answer?: SpokenAnswer;
  /** What the server heard. */
  transcript?: string;
  error?: CaptureError;
}

const STREAM_ERRORS: Record<SpeechErrorCode | "network", CaptureError> = {
  "no-speech": "no-speech",
  unauthorized: "signed-out",
  "too-many": "busy",
  network: "network",
  unavailable: "network",
  timeout: "network",
  "bad-request": "other",
  "not-configured": "unsupported",
};

export type CaptureStatus = "idle" | "starting" | "listening" | "processing";

function getRecognizer(): SRConstructor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: SRConstructor; webkitSpeechRecognition?: SRConstructor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function speechRecognitionSupported(): boolean {
  return getRecognizer() !== null;
}

export const CAPTURE_ERROR_TEXT: Record<CaptureError, string> = {
  unsupported: "Speech scoring isn't supported in this browser. Please use Chrome, Edge or Safari.",
  "not-allowed": "Microphone access was blocked. Allow the mic in your browser's address bar and try again.",
  "no-mic": "No microphone found. Plug one in or check your system settings.",
  "no-speech": "We didn't hear anything. Tap the mic and speak right away.",
  network: "The speech service couldn't be reached. Check your connection and try again.",
  "signed-out": "Your session has ended. Refresh the page and sign in again.",
  busy: "Too many recordings at once. Wait a moment and try again.",
  aborted: "Recording stopped.",
  other: "Something went wrong with the recording. Please try again.",
};

const MAX_MS = 12_000;
/** Free-speech answers: long enough to say something real, short enough to stay a check-up. */
export const FREE_SPEECH_MAX_MS = 75_000;

/** Samples per pitch frame. */
const FRAME = 2048;

/*
 * Pitch frames are collected on the audio thread by a tiny AudioWorklet, so they keep
 * arriving at full rate even when the browser throttles timers (background tabs,
 * embedded views). The worklet is inlined as a Blob URL — no extra file to serve.
 */
const TAP_SOURCE = `
class AqPitchTap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(${FRAME}); this.i = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      for (let k = 0; k < ch.length; k++) {
        this.buf[this.i++] = ch[k];
        if (this.i === this.buf.length) { this.port.postMessage(this.buf.slice()); this.i = 0; }
      }
    }
    return true;
  }
}
registerProcessor("aq-pitch-tap", AqPitchTap);
`;

const tapLoaded = new WeakSet<AudioContext>();

async function workletTap(
  ctx: AudioContext,
  source: AudioNode,
  onFrame: (buf: Float32Array) => void,
): Promise<() => void> {
  if (!ctx.audioWorklet || typeof AudioWorkletNode === "undefined") throw new Error("AudioWorklet unavailable");
  if (!tapLoaded.has(ctx)) {
    const url = URL.createObjectURL(new Blob([TAP_SOURCE], { type: "text/javascript" }));
    try {
      await ctx.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    tapLoaded.add(ctx);
  }
  const node = new AudioWorkletNode(ctx, "aq-pitch-tap");
  // Route through a muted gain to the destination so the graph is pulled, without playing the mic back.
  const mute = ctx.createGain();
  mute.gain.value = 0;
  source.connect(node);
  node.connect(mute);
  mute.connect(ctx.destination);
  node.port.onmessage = (e: MessageEvent<Float32Array>) => onFrame(e.data);
  return () => {
    node.port.onmessage = null;
    node.disconnect();
    mute.disconnect();
  };
}

/** Fallback for browsers without AudioWorklet: poll an analyser on a timer. */
function intervalTap(ctx: AudioContext, source: AudioNode, onFrame: (buf: Float32Array) => void): () => void {
  const analyser = ctx.createAnalyser();
  analyser.fftSize = FRAME;
  source.connect(analyser);
  const timer = window.setInterval(() => {
    const buf = new Float32Array(FRAME);
    analyser.getFloatTimeDomainData(buf);
    onFrame(buf);
  }, Math.round((FRAME / ctx.sampleRate) * 1000));
  return () => {
    window.clearInterval(timer);
    analyser.disconnect();
  };
}

export function useSpeechCapture() {
  const [status, setStatus] = useState<CaptureStatus>("idle");
  const [interim, setInterim] = useState("");
  const [level, setLevel] = useState(0);

  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const serverRef = useRef<SpeechStream | null>(null);
  const urlsRef = useRef<string[]>([]);

  const ensureAudio = useCallback(async () => {
    if (!streamRef.current) {
      streamRef.current = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    }
    if (!ctxRef.current) {
      const Ctx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctxRef.current = new Ctx();
    }
    if (ctxRef.current.state === "suspended") await ctxRef.current.resume();
    return { stream: streamRef.current, ctx: ctxRef.current };
  }, []);

  /**
   * Record one attempt at `task`. Scripted items (a word or a sentence) can fall back to the
   * browser's recognition; free speech needs the server and ends when stop() is called.
   */
  const start = useCallback(async (task: SpeechTask): Promise<CaptureResult> => {
    const Recognizer = getRecognizer();
    const freeSpeech = !isScripted(task);
    const useServer = (await getFeatures()).scoring;
    if (freeSpeech && !useServer) return { alternatives: [], audioUrl: null, pitch: [], error: "unsupported" };
    if (!useServer && !Recognizer) return { alternatives: [], audioUrl: null, pitch: [], error: "unsupported" };

    setStatus("starting");
    setInterim("");
    setLevel(0);

    // Mic + analyser + recorder are best-effort: recognition still works without them.
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    try {
      ({ stream, ctx } = await ensureAudio());
    } catch (err) {
      const name = (err as DOMException)?.name;
      if (name === "NotAllowedError" || name === "SecurityError") {
        setStatus("idle");
        return { alternatives: [], audioUrl: null, pitch: [], error: "not-allowed" };
      }
      if (name === "NotFoundError") {
        setStatus("idle");
        return { alternatives: [], audioUrl: null, pitch: [], error: "no-mic" };
      }
    }

    // Open the server stream before the mic tap starts (it queues audio until connected).
    let server: SpeechStream | null = null;
    let signedOut = false;
    if (useServer) {
      if (stream && ctx) {
        try {
          server = await openSpeechStream({ task, sampleRate: ctx.sampleRate, onInterim: setInterim });
          serverRef.current = server;
        } catch (err) {
          signedOut = err instanceof SignedOutError;
          console.warn("[capture] server scoring unavailable, using browser recognition:", err);
        }
      }
      if (!server && (!Recognizer || freeSpeech)) {
        setStatus("idle");
        return { alternatives: [], audioUrl: null, pitch: [], error: !stream ? "no-mic" : signedOut ? "signed-out" : "network" };
      }
    }

    const pitch: PitchPoint[] = [];
    let stopPitch = () => {};
    if (stream && ctx) {
      const source = ctx.createMediaStreamSource(stream);
      const sampleRate = ctx.sampleRate;
      let frames = 0;
      let lastLevelAt = 0;
      const onFrame = (buf: Float32Array) => {
        // Timestamp from the audio clock, so main-thread jank can't distort the contour.
        const t = (frames++ * FRAME * 1000) / sampleRate;
        server?.push(buf);
        const f = detectPitch(buf, sampleRate);
        if (f) pitch.push({ t, f });
        if (t - lastLevelAt >= 50) {
          lastLevelAt = t;
          let rms = 0;
          for (let i = 0; i < buf.length; i += 4) rms += buf[i] * buf[i];
          setLevel(Math.min(1, Math.sqrt(rms / (buf.length / 4)) * 6));
        }
      };
      let stopTap: () => void;
      try {
        stopTap = await workletTap(ctx, source, onFrame);
      } catch {
        stopTap = intervalTap(ctx, source, onFrame);
      }
      stopPitch = () => {
        stopTap();
        source.disconnect();
        setLevel(0);
      };
    }

    let recorder: MediaRecorder | null = null;
    const chunks: Blob[] = [];
    if (stream && typeof MediaRecorder !== "undefined") {
      try {
        recorder = new MediaRecorder(stream);
        recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
        recorder.start();
      } catch {
        recorder = null;
      }
    }
    const stopRecorder = () =>
      new Promise<string | null>((resolve) => {
        if (!recorder || recorder.state === "inactive") return resolve(null);
        recorder.onstop = () => {
          if (!chunks.length) return resolve(null);
          const url = URL.createObjectURL(new Blob(chunks, { type: recorder!.mimeType || "audio/webm" }));
          urlsRef.current.push(url);
          resolve(url);
        };
        recorder.stop();
      });

    if (server) {
      setStatus("listening");
      const session = server;
      const safety = window.setTimeout(() => session.stop(), freeSpeech ? FREE_SPEECH_MAX_MS : MAX_MS);
      // The mic and the playback clip stop as soon as the server stops listening; scoring
      // (and, for Clear & Confident, the transcript and Claude) finishes after that.
      await session.listening;
      window.clearTimeout(safety);
      setStatus("processing");
      stopPitch();
      const audioUrl = await stopRecorder();
      const outcome = await session.result;
      serverRef.current = null;
      setStatus("idle");
      if (outcome.error) return { alternatives: [], audioUrl, pitch, error: STREAM_ERRORS[outcome.error] };
      return {
        alternatives: [{ transcript: outcome.transcript, confidence: 0 }],
        audioUrl,
        pitch,
        score: outcome.score,
        answer: outcome.answer,
        transcript: outcome.transcript,
      };
    }

    if (!Recognizer) {
      stopPitch();
      void stopRecorder();
      setStatus("idle");
      return { alternatives: [], audioUrl: null, pitch: [], error: "unsupported" };
    }

    return new Promise<CaptureResult>((resolve) => {
      const rec = new Recognizer();
      recRef.current = rec;
      rec.lang = "en-US";
      rec.continuous = false;
      rec.interimResults = true;
      rec.maxAlternatives = 5;

      const finals: SRResult[] = [];
      let error: CaptureError | undefined;
      const safety = window.setTimeout(() => rec.stop(), MAX_MS);

      rec.onstart = () => setStatus("listening");
      rec.onresult = (e) => {
        let live = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) finals.push(r);
          else live += r[0]?.transcript ?? "";
        }
        const finalText = finals.map((r) => r[0]?.transcript ?? "").join(" ");
        setInterim(`${finalText} ${live}`.trim());
      };
      rec.onerror = (e) => {
        error =
          e.error === "not-allowed" || e.error === "service-not-allowed"
            ? "not-allowed"
            : e.error === "audio-capture"
              ? "no-mic"
              : e.error === "no-speech"
                ? "no-speech"
                : e.error === "network"
                  ? "network"
                  : e.error === "aborted"
                    ? "aborted"
                    : "other";
      };
      rec.onend = async () => {
        window.clearTimeout(safety);
        recRef.current = null;
        setStatus("processing");
        stopPitch();
        const audioUrl = await stopRecorder();

        let alternatives: Alternative[] = [];
        if (finals.length === 1) {
          const r = finals[0];
          for (let i = 0; i < r.length; i++) {
            alternatives.push({ transcript: r[i].transcript, confidence: r[i].confidence ?? 0 });
          }
        } else if (finals.length > 1) {
          const conf = finals.reduce((a, r) => a + (r[0]?.confidence ?? 0), 0) / finals.length;
          alternatives = [{ transcript: finals.map((r) => r[0]?.transcript ?? "").join(" "), confidence: conf }];
        }
        if (!alternatives.length && !error) error = "no-speech";
        setStatus("idle");
        resolve({ alternatives, audioUrl, pitch, error: alternatives.length ? undefined : error });
      };

      try {
        rec.start();
      } catch {
        window.clearTimeout(safety);
        stopPitch();
        void stopRecorder();
        setStatus("idle");
        resolve({ alternatives: [], audioUrl: null, pitch: [], error: "other" });
      }
    });
  }, [ensureAudio]);

  const stop = useCallback(() => {
    if (serverRef.current) {
      setStatus("processing");
      serverRef.current.stop();
    } else {
      recRef.current?.stop();
    }
  }, []);

  // Release the mic when hidden or unmounted. Refs are cleared so the next recording
  // re-acquires everything (Next.js may hide and later re-show this page).
  useEffect(() => {
    const urls = urlsRef.current;
    return () => {
      recRef.current?.abort();
      recRef.current = null;
      serverRef.current?.abort();
      serverRef.current = null;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      void ctxRef.current?.close();
      ctxRef.current = null;
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.length = 0;
    };
  }, []);

  return { status, interim, level, start, stop };
}
