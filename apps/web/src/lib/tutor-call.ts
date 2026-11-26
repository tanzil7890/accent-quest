"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CoachView, DrillPlan } from "@accent-quest/core/accent-coach";
import { SPEECH_SAMPLE_RATE, TUTOR_CALL_PATH, type TurnFeedback, type TutorServerMessage } from "@accent-quest/core/contract";
import { createPcm16Resampler } from "@accent-quest/core/resample";
import type { PracticeResult, TutorSettings } from "@accent-quest/core/tutor";
import { apiSocketUrl, sessionToken } from "./api";

/*
 * One call with the tutor in the browser (docs/TUTOR_CALL.md), the same as the iPhone app's
 * CallSession: one WebSocket for the whole call, the microphone streaming the whole time (with
 * the browser's echo cancellation), the tutor's voice playing as it arrives, and the
 * conversation with feedback on each answer. Besides talking: ask for ideas, hear the last line
 * again, ask for it more simply, say an answer better (Try it), practise a sound, and change the
 * call settings mid-call.
 */

const VOICE_RATE = 24_000;
/** Mic audio is sent in chunks of about this many seconds. */
const CHUNK_SECONDS = 0.1;

export interface Bubble {
  id: string;
  who: "tutor" | "you";
  /** Tutor lines: the line id; answers: the answer number. */
  key: number;
  text: string;
  done: boolean;
  interrupted: boolean;
  /** Tutor lines show once their voice starts (a reply dropped before that never appears). */
  heard: boolean;
  feedback: TurnFeedback | null;
  practice: PracticeResult | null;
  drill: PracticeResult | null;
}

export interface Practising {
  turn: number;
  target: string;
  sound: DrillPlan | null;
  heard: string;
}

export type CallPhase =
  | { kind: "connecting" }
  | { kind: "live" }
  | { kind: "ending" }
  | { kind: "ended"; callId: string; report: boolean }
  | { kind: "failed"; message: string; callId: string | null };

export interface CallSnapshot {
  phase: CallPhase;
  bubbles: Bubble[];
  hints: string[];
  hintsLoading: boolean;
  tutorSpeaking: boolean;
  thinking: boolean;
  /** Microphone level, 0–1. */
  level: number;
  elapsed: number;
  maxSeconds: number;
  tutorName: string;
  focus: string;
  tip: string;
  callId: string | null;
  practice: Practising | null;
  lastPractice: PracticeResult | null;
  coach: CoachView | null;
  accent: boolean;
  corrections: TutorSettings["corrections"];
  pace: TutorSettings["pace"];
  liveFeedback: boolean;
  muted: boolean;
  /** The browser needs a tap before it plays sound. */
  needsTap: boolean;
  canRepeat: boolean;
}

const MIC_WORKLET = `
class AqMicTap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(2048); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) for (let i = 0; i < ch.length; i++) {
      this.buf[this.n++] = ch[i];
      if (this.n === this.buf.length) { this.port.postMessage(this.buf.slice(0)); this.n = 0; }
    }
    return true;
  }
}
registerProcessor("aq-mic-tap", AqMicTap);
`;

export class CallEngine {
  private snap: CallSnapshot;
  private listeners = new Set<() => void>();
  private ws: WebSocket | null = null;
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private mic: AudioWorkletNode | null = null;
  private resample: ((x: Float32Array) => Int16Array) | null = null;
  private pending: Float32Array[] = [];
  private pendingSamples = 0;
  private nextTime = 0;
  private sources = new Map<number, Set<AudioBufferSourceNode>>();
  private stopped = new Set<number>();
  private complete = new Set<number>();
  private voiceOf = new Map<number, Int16Array[]>();
  private playing: number | null = null;
  private lastHeard = Date.now();
  private hintAsked = new Set<number>();
  private ticker: ReturnType<typeof setInterval> | null = null;
  private started: number | null = null;
  private closed = false;
  private replayId = 0;
  private lastPracticeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly opts: { topic: string; details: string | null; settings?: Partial<TutorSettings> }) {
    this.snap = {
      phase: { kind: "connecting" },
      bubbles: [],
      hints: [],
      hintsLoading: false,
      tutorSpeaking: false,
      thinking: false,
      level: 0,
      elapsed: 0,
      maxSeconds: 600,
      tutorName: "Pip",
      focus: "",
      tip: "",
      callId: null,
      practice: null,
      lastPractice: null,
      coach: null,
      accent: opts.settings?.accent ?? false,
      corrections: opts.settings?.corrections ?? "gentle",
      pace: opts.settings?.pace ?? "normal",
      liveFeedback: opts.settings?.liveFeedback ?? true,
      muted: false,
      needsTap: false,
      canRepeat: false,
    };
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSnapshot = () => this.snap;

  private set(patch: Partial<CallSnapshot>) {
    this.snap = { ...this.snap, ...patch, canRepeat: patch.bubbles || patch.canRepeat === undefined ? this.repeatable(patch.bubbles ?? this.snap.bubbles) : patch.canRepeat };
    this.listeners.forEach((l) => l());
  }

  private repeatable(bubbles: Bubble[]) {
    return bubbles.some((b) => b.who === "tutor" && b.heard && this.voiceOf.has(b.key));
  }

  /* ---------- starting ---------- */

  async start() {
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
    } catch {
      return this.fail("Microphone access is off. Allow it for this site in your browser, then try again.");
    }
    if (this.closed) return this.shutdownAudio();
    try {
      const ctx = new AudioContext();
      this.ctx = ctx;
      const url = URL.createObjectURL(new Blob([MIC_WORKLET], { type: "application/javascript" }));
      await ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      const source = ctx.createMediaStreamSource(this.stream);
      const node = new AudioWorkletNode(ctx, "aq-mic-tap");
      this.mic = node;
      this.resample = createPcm16Resampler(ctx.sampleRate, SPEECH_SAMPLE_RATE);
      node.port.onmessage = (e: MessageEvent<Float32Array>) => this.micFrame(e.data);
      source.connect(node);
      if (ctx.state === "suspended") await ctx.resume().catch(() => {});
      if (ctx.state === "suspended") this.set({ needsTap: true });
    } catch {
      return this.fail("Couldn't start the microphone in this browser.");
    }

    const token = await sessionToken();
    if (!token) return this.fail("Please sign in again.");
    if (this.closed) return this.shutdownAudio();
    const ws = new WebSocket(apiSocketUrl(TUTOR_CALL_PATH));
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: "start", token, topic: this.opts.topic, details: this.opts.details || null }));
    ws.onmessage = (e) => {
      if (typeof e.data === "string") {
        try {
          this.handle(JSON.parse(e.data) as TutorServerMessage);
        } catch {}
      } else this.voice(e.data as ArrayBuffer);
    };
    ws.onclose = () => {
      const p = this.snap.phase.kind;
      if (p === "live" || p === "ending" || p === "connecting") this.fail("The call dropped.", this.snap.callId);
    };
  }

  /** After a tap: the browser lets sound play now. */
  async resumeAudio() {
    await this.ctx?.resume().catch(() => {});
    this.set({ needsTap: this.ctx?.state === "suspended" });
  }

  /* ---------- the microphone ---------- */

  private micFrame(frame: Float32Array) {
    let sum = 0;
    for (let i = 0; i < frame.length; i += 4) sum += frame[i] * frame[i];
    const level = this.snap.muted ? 0 : Math.min(1, Math.sqrt(sum / (frame.length / 4)) * 6);
    if (Math.abs(level - this.snap.level) > 0.05 || (level === 0 && this.snap.level !== 0)) this.set({ level });
    this.pending.push(frame);
    this.pendingSamples += frame.length;
    if (!this.ctx || this.pendingSamples < this.ctx.sampleRate * CHUNK_SECONDS) return;
    const joined = new Float32Array(this.pendingSamples);
    let at = 0;
    for (const f of this.pending) {
      joined.set(f, at);
      at += f.length;
    }
    this.pending = [];
    this.pendingSamples = 0;
    const pcm = this.resample!(joined);
    // Muted: silence still streams (the call keeps its timing).
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(this.snap.muted ? new Int16Array(pcm.length).buffer : pcm.buffer);
  }

  /* ---------- the tutor's voice ---------- */

  /** A 4-byte line id, then 24 kHz 16-bit PCM. */
  private voice(data: ArrayBuffer) {
    if (data.byteLength <= 4 || !this.ctx) return;
    const id = new DataView(data).getUint32(0, true);
    if (this.stopped.has(id)) return;
    const pcm = new Int16Array(data.slice(4));
    const chunks = this.voiceOf.get(id) ?? [];
    chunks.push(pcm);
    this.voiceOf.set(id, chunks);
    if (this.voiceOf.size > 4) this.voiceOf.delete([...this.voiceOf.keys()][0]);
    this.playing = id;
    this.markHeard(id);
    this.schedule(id, pcm);
    if (!this.snap.tutorSpeaking) this.set({ tutorSpeaking: true });
  }

  private schedule(id: number, pcm: Int16Array) {
    const ctx = this.ctx!;
    const buffer = ctx.createBuffer(1, pcm.length, VOICE_RATE);
    const out = buffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] / 32768;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    const at = Math.max(ctx.currentTime + 0.04, this.nextTime);
    src.start(at);
    this.nextTime = at + buffer.duration;
    const set = this.sources.get(id) ?? new Set();
    set.add(src);
    this.sources.set(id, set);
    src.onended = () => {
      set.delete(src);
      if (!set.size && this.complete.has(id)) this.lineFinished(id);
    };
  }

  private stopLineAudio(id: number) {
    this.stopped.add(id);
    for (const src of this.sources.get(id) ?? []) {
      try {
        src.onended = null;
        src.stop();
      } catch {}
    }
    this.sources.delete(id);
    if (this.ctx) this.nextTime = this.ctx.currentTime;
  }

  private lineFinished(id: number) {
    // Replays (negative ids) are the browser's own business.
    if (id >= 0) this.send({ type: "played", id });
    if (this.playing === id || id < 0) {
      this.lastHeard = Date.now();
      this.set({ tutorSpeaking: false });
    }
  }

  private markHeard(id: number) {
    const i = this.snap.bubbles.findLastIndex((b) => b.who === "tutor" && b.key === id);
    if (i >= 0 && !this.snap.bubbles[i].heard) {
      const bubbles = [...this.snap.bubbles];
      bubbles[i] = { ...bubbles[i], heard: true };
      this.set({ bubbles });
    }
  }

  /* ---------- the conversation ---------- */

  private upsert(who: Bubble["who"], key: number, change: (b: Bubble) => Bubble) {
    const bubbles = [...this.snap.bubbles];
    const i = bubbles.findLastIndex((b) => b.who === who && b.key === key);
    const base: Bubble = i >= 0 ? bubbles[i] : { id: `${who}-${key}-${bubbles.length}`, who, key, text: "", done: false, interrupted: false, heard: who === "you", feedback: null, practice: null, drill: null };
    const next = change(base);
    if (i >= 0) bubbles[i] = next;
    else bubbles.push(next);
    this.set({ bubbles });
  }

  private handle(m: TutorServerMessage) {
    switch (m.type) {
      case "ready":
        this.started = Date.now();
        this.lastHeard = Date.now();
        this.set({ phase: { kind: "live" }, callId: m.callId, maxSeconds: m.maxSeconds, tutorName: m.tutor, focus: m.focus, tip: m.tip });
        this.ticker = setInterval(() => this.tick(), 1000);
        return;
      case "tutor":
        this.set({ thinking: false, hints: [] });
        this.upsert("tutor", m.id, (b) => ({ ...b, text: m.text, done: m.done }));
        return;
      case "spoken":
        this.complete.add(m.id);
        this.markHeard(m.id);
        if (!this.sources.get(m.id)?.size) this.lineFinished(m.id);
        return;
      case "stop-audio": {
        this.stopLineAudio(m.id);
        const wasPlaying = this.playing === m.id;
        if (wasPlaying) this.set({ tutorSpeaking: false });
        const bubbles = [...this.snap.bubbles];
        const i = bubbles.findLastIndex((b) => b.who === "tutor" && b.key === m.id);
        if (i >= 0) {
          if (!bubbles[i].done && !wasPlaying && !bubbles[i].heard) bubbles.splice(i, 1);
          else bubbles[i] = { ...bubbles[i], interrupted: true };
          this.set({ bubbles });
        }
        return;
      }
      case "you":
        this.lastHeard = Date.now();
        if (this.snap.practice) return this.set({ hints: [], practice: { ...this.snap.practice, heard: m.text } });
        this.set({ hints: [] });
        this.upsert("you", m.turn, (b) => ({ ...b, text: m.text, done: m.done }));
        return;
      case "thinking":
        this.set({ thinking: true });
        return;
      case "feedback":
        this.upsert("you", m.feedback.turn, (b) => ({ ...b, feedback: m.feedback, text: m.feedback.said, done: true }));
        return;
      case "hints":
        this.set({ hints: m.hints, hintsLoading: false });
        return;
      case "practice":
        this.lastHeard = Date.now();
        this.set({ practice: { turn: m.turn, target: m.target, sound: m.sound ?? null, heard: "" } });
        return;
      case "practiced": {
        if (!m.result) return this.set({ practice: null });
        const result = m.result;
        this.set({ practice: null, lastPractice: result });
        this.upsert("you", m.turn, (b) => (result.sound ? { ...b, drill: result } : { ...b, practice: result }));
        if (this.lastPracticeTimer) clearTimeout(this.lastPracticeTimer);
        this.lastPracticeTimer = setTimeout(() => this.snap.lastPractice === result && this.set({ lastPractice: null }), 6000);
        return;
      }
      case "coach":
        this.set({ coach: m.coach, accent: m.coach.on });
        return;
      case "ended":
        this.shutdownAudio();
        this.set({ phase: { kind: "ended", callId: m.callId, report: m.report } });
        this.close();
        return;
      case "error":
        this.fail(m.message, this.snap.callId);
        return;
    }
  }

  private tick() {
    if (this.snap.phase.kind !== "live" || !this.started) return;
    const elapsed = (Date.now() - this.started) / 1000;
    this.set({ elapsed });
    // Stuck for words after the tutor finished: offer ideas once per line.
    const line = this.playing;
    if (!this.snap.practice && !this.snap.tutorSpeaking && !this.snap.thinking && line !== null && !this.hintAsked.has(line) && Date.now() - this.lastHeard > 8000 && !this.snap.hints.length) {
      this.hintAsked.add(line);
      this.askHint();
    }
  }

  /* ---------- the learner's controls ---------- */

  private send(json: object) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(json));
  }

  /** Ideas for what to say. */
  askHint() {
    if (this.snap.phase.kind !== "live") return;
    // Asked for this line already: no automatic ideas for it later.
    if (this.playing !== null) this.hintAsked.add(this.playing);
    this.set({ hintsLoading: true });
    this.send({ type: "hint" });
  }

  /** Cut the tutor off (a tap), like talking over them. */
  interrupt() {
    if (this.snap.phase.kind !== "live" || (!this.snap.tutorSpeaking && !this.snap.thinking)) return;
    if (this.playing !== null) this.stopLineAudio(this.playing);
    this.set({ tutorSpeaking: false });
    this.send({ type: "interrupt" });
  }

  /** Hear the tutor's last line again (played here; the tutor doesn't know). */
  repeatLast() {
    if (this.snap.phase.kind !== "live" || this.snap.tutorSpeaking || !this.ctx) return;
    const line = this.snap.bubbles.findLast((b) => b.who === "tutor" && b.heard && this.voiceOf.has(b.key));
    if (!line) return;
    const id = --this.replayId;
    this.complete.add(id);
    this.set({ tutorSpeaking: true });
    for (const pcm of this.voiceOf.get(line.key)!) this.schedule(id, pcm);
  }

  /** "I didn't get that": the tutor says its last line again, more simply. */
  simpler() {
    if (this.snap.phase.kind !== "live" || this.snap.practice) return;
    if (this.playing !== null && this.snap.tutorSpeaking) this.stopLineAudio(this.playing);
    this.send({ type: "simpler" });
  }

  /** Practise saying answer `turn` better. */
  tryAgain(turn: number) {
    if (this.snap.phase.kind !== "live" || this.snap.practice) return;
    if (this.playing !== null && this.snap.tutorSpeaking) this.stopLineAudio(this.playing);
    this.set({ tutorSpeaking: false, hints: [], lastPractice: null });
    this.send({ type: "retry", turn });
  }

  /** Practise a sound now (accent coaching). */
  drill(target: string, word: string | null = null) {
    if (this.snap.phase.kind !== "live" || this.snap.practice) return;
    if (this.playing !== null && this.snap.tutorSpeaking) this.stopLineAudio(this.playing);
    this.set({ tutorSpeaking: false, hints: [], lastPractice: null });
    this.send({ type: "drill", target, word });
  }

  stopPractice() {
    if (this.snap.practice) this.send({ type: "retry-cancel" });
  }

  /** How the tutor corrects, how fast it talks, and accent coaching, from the next line on (also saved). */
  setPrefs(p: { corrections?: TutorSettings["corrections"]; pace?: TutorSettings["pace"]; accent?: boolean }) {
    this.set(p);
    this.send({ type: "prefs", ...p });
  }

  setLiveFeedback(on: boolean) {
    this.set({ liveFeedback: on });
  }

  setMuted(muted: boolean) {
    this.set({ muted, level: muted ? 0 : this.snap.level });
  }

  /** Hang up. */
  end() {
    const k = this.snap.phase.kind;
    if (k === "failed") return this.close();
    if (k !== "live" && k !== "connecting") return;
    if (k === "connecting") {
      this.set({ phase: { kind: "failed", message: "Call cancelled.", callId: null } });
      return this.close();
    }
    this.set({ phase: { kind: "ending" } });
    this.shutdownAudio();
    this.send({ type: "end" });
  }

  private fail(message: string, callId: string | null = null) {
    if (this.snap.phase.kind === "ended" || this.snap.phase.kind === "failed") return;
    this.set({ phase: { kind: "failed", message, callId } });
    this.close();
  }

  private shutdownAudio() {
    for (const id of [...this.sources.keys()]) this.stopLineAudio(id);
    this.mic?.disconnect();
    this.mic = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    if (this.ticker) clearInterval(this.ticker);
    if (this.lastPracticeTimer) clearTimeout(this.lastPracticeTimer);
    this.shutdownAudio();
    try {
      this.ws?.close();
    } catch {}
    this.ws = null;
  }
}

const CONNECTING = new CallEngine({ topic: "", details: null }).getSnapshot();
const noSubscribe = () => () => {};
const connecting = () => CONNECTING;

/**
 * A call for this page: starts on mount, hangs up on leave. The engine is made in the effect so
 * React's development double-mount closes the first one before it connects and starts a fresh one.
 */
export function useCall(opts: { topic: string; details: string | null; settings?: Partial<TutorSettings> }): [CallSnapshot, CallEngine | null] {
  const [engine, setEngine] = useState<CallEngine | null>(null);
  const first = useRef(opts);
  useEffect(() => {
    const e = new CallEngine(first.current);
    setEngine(e);
    void e.start();
    return () => e.close();
  }, []);
  const snap = useSyncExternalStore(engine?.subscribe ?? noSubscribe, engine?.getSnapshot ?? connecting, engine?.getSnapshot ?? connecting);
  return [snap, engine];
}
