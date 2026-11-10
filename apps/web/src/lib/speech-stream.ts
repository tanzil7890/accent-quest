"use client";

import {
  SPEECH_SAMPLE_RATE,
  SPEECH_STREAM_PATH,
  type SpeechErrorCode,
  type SpeechServerMessage,
  type SpeechTask,
  type SpokenAnswer,
} from "@accent-quest/core/contract";
import { createPcm16Resampler } from "@accent-quest/core/resample";
import type { SpeechScore } from "@accent-quest/core/scoring";
import { apiSocketUrl, sessionToken } from "./api";

/*
 * Speech scoring on the server (the same service the iPhone app uses). One WebSocket per
 * attempt: a start message with the session token and the item, then the mic audio
 * (resampled to 16 kHz PCM) while the learner speaks, then stop. The server scores as the
 * audio arrives, so the result is back moments after they finish. Audio captured before the
 * socket opens is queued, so nothing said right after the tap is lost.
 */

export interface StreamOutcome {
  /** Accent items. */
  score?: SpeechScore;
  /** Clear & Confident. */
  answer?: SpokenAnswer;
  transcript: string;
  error?: SpeechErrorCode | "network";
}

export interface SpeechStream {
  /** Mic frames at the AudioContext's sample rate. */
  push(frame: Float32Array): void;
  /** The learner tapped Stop: score what was said. */
  stop(): void;
  /** Discard (the component unmounted). */
  abort(): void;
  /** Resolves when the server stops listening (end of a scripted sentence, Stop, or a failure). */
  listening: Promise<void>;
  result: Promise<StreamOutcome>;
}

export class SignedOutError extends Error {}

export async function openSpeechStream(opts: {
  task: SpeechTask;
  sampleRate: number;
  onInterim: (text: string) => void;
}): Promise<SpeechStream> {
  const token = await sessionToken();
  if (!token) throw new SignedOutError("Not signed in");

  const ws = new WebSocket(apiSocketUrl(SPEECH_STREAM_PATH));
  ws.binaryType = "arraybuffer";
  const queue: (string | ArrayBuffer)[] = [JSON.stringify({ type: "start", token, task: opts.task })];
  const send = (data: string | ArrayBuffer) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(data);
    else if (ws.readyState === WebSocket.CONNECTING) queue.push(data);
  };
  ws.onopen = () => {
    for (const data of queue) ws.send(data);
    queue.length = 0;
  };

  const resample = createPcm16Resampler(opts.sampleRate, SPEECH_SAMPLE_RATE);
  let sending = true;
  let stopListening!: () => void;
  const listening = new Promise<void>((resolve) => (stopListening = resolve));

  const result = new Promise<StreamOutcome>((resolve) => {
    let settled = false;
    const settle = (outcome: StreamOutcome) => {
      if (settled) return;
      settled = true;
      sending = false;
      stopListening();
      resolve(outcome);
    };
    ws.onmessage = (event) => {
      if (typeof event.data !== "string") return;
      let msg: SpeechServerMessage;
      try {
        msg = JSON.parse(event.data) as SpeechServerMessage;
      } catch {
        return;
      }
      if (msg.type === "interim") opts.onInterim(msg.text);
      else if (msg.type === "processing") {
        sending = false;
        stopListening();
      } else if (msg.type === "result") {
        settle(msg.kind === "speaking" ? { answer: msg.answer, transcript: msg.answer.transcript } : { score: msg.score, transcript: msg.transcript });
      } else if (msg.type === "error") {
        if (msg.error !== "no-speech") console.warn("[speech] server:", msg.error, msg.message);
        settle({ transcript: "", error: msg.error });
      }
    };
    // A close without a result means the connection failed (the server always answers first).
    ws.onclose = () => settle({ transcript: "", error: "network" });
    ws.onerror = () => settle({ transcript: "", error: "network" });
  });

  return {
    push(frame) {
      if (!sending) return;
      const pcm = resample(frame);
      if (pcm.length) send(pcm.slice().buffer);
    },
    stop() {
      if (!sending) return;
      sending = false;
      send(JSON.stringify({ type: "stop" }));
    },
    abort() {
      sending = false;
      try {
        ws.close();
      } catch {
        // already closed
      }
    },
    listening,
    result,
  };
}
