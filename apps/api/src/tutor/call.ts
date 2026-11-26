import {
  SPEECH_SAMPLE_RATE,
  TUTOR_CALL_PATH,
  TutorClientMessageSchema,
  type Features,
  type TurnFeedback,
  type TurnFix,
  type TutorErrorCode,
  type TutorServerMessage,
} from "@accent-quest/core/contract";
import { isLowQuality, mergeAssessments, speechMetrics, type Assessment, type WordResult } from "@accent-quest/core/assessment";
import { createPitchTracker } from "@accent-quest/core/pitch";
import {
  addToTally,
  checkSounds,
  COACH,
  coachView,
  drillFor,
  drillWorthy,
  LIVE_TARGETS,
  retarget,
  scoreDrill,
  type CoachTally,
  type CoachTarget,
  type DrillPlan,
  type DrillResult,
} from "@accent-quest/core/accent-coach";
import { frameEnergy, timingShift } from "@accent-quest/core/audio-align";
import { pcm16ToFloat32 } from "@accent-quest/core/resample";
import { endingsOf, markTranscript, mergeTranscripts, scoreSpeaking, tokenize } from "@accent-quest/core/speaking";
import {
  applyFixes,
  echoShare,
  scorePractice,
  takeSentences,
  targetOfSound,
  TOPIC_BY_ID,
  TUTOR,
  type PracticeResult,
  type TurnMeasure,
  type TutorSettings,
  type WeakWord,
} from "@accent-quest/core/tutor";
import type { StoredTurn } from "@accent-quest/core/tutor-views";
import type { Authenticate } from "../auth";
import type { AnswerReview, CallContext, ChatMessage, ReviewInput } from "../server/tutor-ai";
import { openerCue, tutorSystem } from "../server/tutor-ai";
import type { Converse, Conversation, Segment } from "../speech/conversation";
import { wavFile } from "../speech/wav";

/*
 * One tutor call over /v1/tutor/call (protocol in core/contract.ts and docs/TUTOR_CALL.md).
 * Transport-free, like the speech stream: app.ts connects it to a WebSocket and tests can
 * drive it directly.
 *
 * The microphone streams the whole time. Azure listens continuously; when the learner
 * pauses, the stretch of speech becomes their answer, the tutor's reply is written
 * (streamed) and read aloud sentence by sentence while the rest is still being written.
 * Talking over the tutor stops it, like a real call. Each answer is measured (pronunciation,
 * pace, fillers, confidence areas) and corrected, and the feedback is sent while the tutor
 * speaks. Audio is kept in memory only for the last couple of minutes, to measure answers;
 * nothing is stored but text.
 */

export interface Prepared {
  callId: string;
  ctx: CallContext;
  maxSeconds: number;
  /** The Clear & Confident area this call focuses on (counts double in its answers). */
  focusArea: string | null;
}

export interface FinishInput {
  userId: string;
  callId: string;
  seconds: number;
  turns: StoredTurn[];
  /** Each answer's pronunciation assessment (in memory only; feeds progress tracking). */
  assessments: Assessment[];
  ctx: CallContext;
}

export interface TutorDeps {
  authenticate: Authenticate;
  features: () => Features;
  allow: (key: string, perMinute: number) => boolean;
  converse: Converse;
  reply: (system: string, messages: ChatMessage[], onText: (delta: string) => void, signal: AbortSignal) => Promise<string>;
  /** `previous`: what the tutor just said in the same line, so the voice can carry on from it. */
  speak: (text: string, onAudio: (pcm: Uint8Array) => void, signal: AbortSignal, pace?: TutorSettings["pace"], previous?: string) => Promise<void>;
  review: (input: ReviewInput, signal?: AbortSignal) => Promise<AnswerReview>;
  hints: (input: { tutorLine: string; context: string; level: string | null; focus: string }, signal?: AbortSignal) => Promise<string[]>;
  /** Word for word, keeping every "um" (it may quietly fix grammar). */
  transcribe: (wav: Blob) => Promise<string>;
  /** The words exactly as said, mistakes included (fillers mostly left out). */
  transcribeExact: (wav: Blob) => Promise<string>;
  /** Score a short recording against known words, sound by sound (Azure scripted): sound drills. */
  score?: (wav: Blob, reference: string) => Promise<Assessment | null>;
  /** Plan the call and save its start. */
  prepare: (userId: string, topic: string, details: string | null) => Promise<Prepared | { error: TutorErrorCode; message?: string }>;
  /** Save the call and write its report (runs after the socket closes). */
  finish: (input: FinishInput) => Promise<void>;
  /** Remember the learner's call settings when they change them during a call. */
  saveSettings?: (userId: string, settings: TutorSettings) => Promise<void>;
  timing?: Partial<typeof TIMING>;
}

export const TIMING = {
  /** How long the client has to send `start`. */
  startMs: 10_000,
  /**
   * After the learner's last stretch of speech, wait this long for more before replying. Short:
   * Azure already waited for a pause, and if they go on before the reply is heard, the reply
   * is dropped and their answer continues.
   */
  endOfTurnMs: 120,
  /** Quiet this long after the tutor finished: the tutor checks in (once per line). */
  nudgeMs: 25_000,
  /** No speech from the learner for this long: the call ends. */
  idleMs: 180_000,
  /** Longest to wait for answers still being measured when the call ends. */
  drainMs: 10_000,
  /** Extra time after a line's audio should have finished before treating it as played. */
  playSlackMs: 1_500,
};

const BYTES_PER_SECOND = SPEECH_SAMPLE_RATE * 2;
const VOICE_BYTES_PER_SECOND = TUTOR.voiceSampleRate * 2;
/** Audio kept for measuring answers (seconds). */
const KEEP_SECONDS = 150;
/**
 * Azure reports a stretch of speech within a few seconds of its end: where its words really are is
 * searched in this window before the report (its own timings can be far off, see clipOf).
 */
const REPORT_WINDOW_S = 6;
/** Most audio frame sent to the client at once (bytes of PCM). */
const MAX_FRAME = 16_000;
/** A partial caption with this many words, not an echo of the tutor, interrupts the tutor. */
const BARGE_IN_WORDS = 2;
/** Heard text this much like the tutor's own line is the tutor's voice coming back through the mic. */
const ECHO = 0.6;
const MAX_HINTS = 20;
/** Longest wait for the word-for-word transcript of an answer. */
const TRANSCRIBE_WAIT_MS = 8_000;
/**
 * Corrections are made from the word-for-word transcript when it's back this soon (recognisers
 * tend to "fix" learners' grammar, hiding the very mistakes worth correcting); after that, from
 * the recogniser's text.
 */
const REVIEW_WAIT_MS = 4_000;
/** A practice attempt has to start within this long. */
const PRACTICE_MS = 30_000;
/** Words shorter than this, or names, aren't flagged as unclear (too little to measure). */
const MIN_WEAK_LETTERS = 3;
/** A word has to score under this to be flagged as unclear (unscripted scores are noisy). */
const WEAK_BELOW = 50;
const MAX_RESTARTS = 3;
/** Longest wait for a drill attempt to be scored against its words (then: free recognition). */
const DRILL_SCORE_MS = 5_000;
const LIVE_IDS = LIVE_TARGETS.map((t) => t.id);

const MESSAGES: Record<TutorErrorCode, string> = {
  "bad-request": "The call request wasn't understood.",
  unauthorized: "Please sign in.",
  "too-many": "You already have a call open.",
  "not-configured": "Tutor calls aren't set up on this server.",
  limit: "You've used today's call time. Come back tomorrow!",
  "no-profile": "Finish setting up your profile first.",
  timeout: "The call didn't start in time.",
  unavailable: "The tutor couldn't be reached. Please try again.",
};

/** One learner can have one call at a time. */
const live = new Set<string>();

type Phase = "waiting" | "starting" | "live" | "ending" | "done";

interface Line {
  id: number;
  /** Everything written so far, and the sentences already sent to the voice. */
  text: string;
  spoken: string[];
  abort: AbortController;
  /** First audio sent (ms), and seconds of audio sent. */
  audioAt: number | null;
  audioSeconds: number;
  /** Text and audio both finished. */
  done: boolean;
  played: boolean;
  /** The learner's answer this line replies to (measured once the line starts playing). */
  answer: Answer | null;
  nudged: boolean;
  /** Accent coaching: this line coaches a sound; the drill starts once the learner hears it. */
  drill: { plan: DrillPlan; turn: number } | null;
}

interface Answer {
  turn: number;
  segments: Segment[];
  text: string;
  /** Its place in the saved conversation (filled in once measured). */
  ref: StoredTurn;
}

export class TutorCall {
  private phase: Phase = "waiting";
  private userId: string | null = null;
  private prepared: Prepared | null = null;
  private system = "";
  private history: ChatMessage[] = [];
  private turns: StoredTurn[] = [];
  private assessments: Assessment[] = [];
  private conversation: Conversation | null = null;
  private restarts = 0;
  /** Samples of audio fed to the current listener, and to earlier ones. */
  private samples = 0;
  private base = 0;
  private ring: { start: number; pcm: Int16Array }[] = [];
  private carry: number | null = null;
  private pending: Segment[] = [];
  private partial = "";
  private answers = 0;
  private line: Line | null = null;
  private lastLine: Line | null = null;
  private nextLineId = 1;
  private endTimer: ReturnType<typeof setTimeout> | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private ticker: ReturnType<typeof setInterval> | null = null;
  private analyses: Promise<void>[] = [];
  private hintCount = 0;
  private startedAt = 0;
  private lastSpeech = 0;
  private wrapNoted = false;
  private closing = false;
  /**
   * Practising: the next thing said is that attempt. Either a better version of an answer, or
   * (`sound`) a sound drill.
   */
  private practice: { turn: number; target: string; fixes: TurnFix[]; since: number; sound: DrillPlan | null } | null = null;
  /** Accent coaching: today's sounds, how every sound is going in this call, and drills done. */
  private coach = { targets: [] as CoachTarget[], tally: {} as CoachTally, autoDrills: 0, sinceDrill: COACH.DRILL_GAP as number, round: 0 };
  /** A drill attempt is being scored: new speech waits until the tutor has reacted. */
  private scoringDrill = false;
  private readonly timing: typeof TIMING;

  constructor(
    private readonly send: (msg: TutorServerMessage) => void,
    private readonly sendAudio: (frame: Uint8Array) => void,
    private readonly close: () => void,
    private readonly deps: TutorDeps,
  ) {
    this.timing = { ...TIMING, ...deps.timing };
    this.timers.push(setTimeout(() => this.phase === "waiting" && this.fail("timeout"), this.timing.startMs));
  }

  /* ---------- from the client ---------- */

  text(data: string) {
    if (this.phase === "done") return;
    let json: unknown;
    try {
      json = JSON.parse(data);
    } catch {
      return this.fail("bad-request");
    }
    const parsed = TutorClientMessageSchema.safeParse(json);
    if (!parsed.success) return this.fail("bad-request");
    const msg = parsed.data;
    if (msg.type === "start") {
      if (this.phase !== "waiting") return this.fail("bad-request");
      this.phase = "starting";
      void this.begin(msg.token, msg.topic, msg.details).catch((err) => {
        console.error("[tutor] start failed:", err);
        this.fail("unavailable");
      });
      return;
    }
    if (this.phase !== "live") return;
    switch (msg.type) {
      case "hint":
        return void this.hint();
      case "played":
        if (this.line?.id === msg.id) this.line.played = true;
        if (this.lastLine?.id === msg.id) this.lastLine.played = true;
        if (this.line?.id === msg.id && this.line.done) this.beginLineDrill(this.line);
        return;
      case "interrupt":
        return this.interrupt();
      case "simpler":
        return this.simpler();
      case "retry":
        return this.startPractice(msg.turn);
      case "retry-cancel":
        return this.stopPractice();
      case "prefs":
        return this.changePrefs(msg);
      case "drill":
        return this.requestDrill(msg.target, msg.word);
      case "end":
        return void this.end("you");
    }
  }

  binary(data: ArrayBuffer) {
    if (this.phase !== "live" && this.phase !== "starting") return;
    let bytes = new Uint8Array(data);
    if (this.carry !== null) {
      const joined = new Uint8Array(bytes.length + 1);
      joined[0] = this.carry;
      joined.set(bytes, 1);
      bytes = joined;
      this.carry = null;
    }
    if (bytes.length % 2) {
      this.carry = bytes[bytes.length - 1];
      bytes = bytes.subarray(0, bytes.length - 1);
    }
    if (!bytes.length || this.phase !== "live") return;
    const pcm = new Int16Array(bytes.slice().buffer);
    this.ring.push({ start: this.base + this.samples, pcm });
    this.samples += pcm.length;
    const oldest = this.base + this.samples - KEEP_SECONDS * SPEECH_SAMPLE_RATE;
    while (this.ring.length && this.ring[0].start + this.ring[0].pcm.length < oldest) this.ring.shift();
    this.conversation?.write(pcm.buffer as ArrayBuffer);
  }

  disconnected() {
    if (this.phase === "live") void this.end("you");
    else this.finish();
  }

  /* ---------- starting ---------- */

  private async begin(token: string, topic: string, details: string | null) {
    const auth = await this.deps.authenticate(new Request(`http://tutor.local${TUTOR_CALL_PATH}`, { headers: { authorization: `Bearer ${token}` } }));
    if (this.ended()) return;
    if (!auth) return this.fail("unauthorized");
    const on = this.deps.features();
    if (!on.scoring || !on.voice || !on.coach) return this.fail("not-configured");
    if (!TOPIC_BY_ID[topic]) return this.fail("bad-request");
    if (live.has(auth.userId) || !this.deps.allow(`tutor:${auth.userId}`, 6)) return this.fail("too-many");
    live.add(auth.userId);
    this.userId = auth.userId;

    const prepared = await this.deps.prepare(auth.userId, topic, details);
    if (this.ended()) return;
    if ("error" in prepared) return this.fail(prepared.error, prepared.message);
    this.prepared = prepared;
    this.system = tutorSystem(prepared.ctx);

    this.listen();
    this.phase = "live";
    this.startedAt = Date.now();
    this.lastSpeech = Date.now();
    const { plan } = prepared.ctx;
    this.send({
      type: "ready",
      callId: prepared.callId,
      maxSeconds: prepared.maxSeconds,
      tutor: TUTOR.name,
      topic,
      focus: plan.focus.label,
      tip: plan.focus.tip,
    });
    this.coach.targets = prepared.ctx.plan.sounds ?? [];
    this.sendCoach();
    this.ticker = setInterval(() => this.tick(), 1000);

    // The tutor speaks first.
    const opener = TOPIC_BY_ID[topic].opener;
    this.add("user", opener ? "(The call just connected.)" : openerCue(prepared.ctx));
    if (opener) this.say(null, async (onText) => (onText(opener), opener));
    else this.say(null, (onText, signal) => this.deps.reply(this.system, this.history, onText, signal));
  }

  private listen() {
    // Word timings from this listener count from here.
    this.offset = this.base / SPEECH_SAMPLE_RATE;
    this.conversation = this.deps.converse({
      onPartial: (text) => this.heardPartial(text),
      onSegment: (segment) => this.heardSegment(segment),
      onStopped: (error) => {
        if (this.phase !== "live") return;
        // Azure ended the session (network blip, long call): start a new listener.
        if (this.restarts++ < MAX_RESTARTS) {
          this.base += this.samples;
          this.samples = 0;
          this.listen();
        } else {
          console.warn("[tutor] listener stopped", error ? "(error)" : "");
          void this.end("error");
        }
      },
    });
  }

  /** Seconds from the call's audio start to the current listener's start. */
  private offset = 0;

  /* ---------- hearing the learner ---------- */

  /** The tutor's voice coming back through the microphone (when the phone can't cancel it). */
  private isEcho(text: string): boolean {
    const lines = [this.line, this.lastLine].filter((l): l is Line => !!l && (l.audioAt !== null || !l.done));
    return lines.some((l) => echoShare(text, l.text) >= ECHO);
  }

  private tutorAudible(): boolean {
    const l = this.line;
    if (!l || l.played) return false;
    if (!l.done || l.audioAt === null) return true;
    return Date.now() < l.audioAt + l.audioSeconds * 1000 + this.timing.playSlackMs;
  }

  private heardPartial(text: string) {
    if (this.phase !== "live") return;
    if (this.tutorBusy() && this.isEcho(text)) return;
    this.lastSpeech = Date.now();
    this.partial = text;
    this.clearEndTimer();
    // Talking over the tutor stops it (a word or two of real speech, not its own echo).
    if (this.tutorBusy() && tokenize(text).length >= BARGE_IN_WORDS) this.interrupt();
    this.caption(false);
  }

  private heardSegment(segment: Segment) {
    if (this.phase !== "live" && this.phase !== "ending") return;
    if (this.tutorBusy() && this.isEcho(segment.text)) return;
    // Word timings → seconds from the start of the call's audio.
    const shift = this.offset;
    if (segment.assessment && shift)
      segment = {
        ...segment,
        assessment: {
          ...segment.assessment,
          words: segment.assessment.words.map((w) => ({ ...w, offset: typeof w.offset === "number" ? w.offset + shift : w.offset })),
        },
      };
    this.lastSpeech = Date.now();
    if (this.tutorBusy()) this.interrupt();
    // When it was reported: its words end shortly before this (see clipOf).
    segment = { ...segment, heardAt: (this.base + this.samples) / SPEECH_SAMPLE_RATE };
    this.pending.push(segment);
    this.partial = "";
    this.caption(false);
    if (this.phase !== "live") return;
    this.clearEndTimer();
    this.endTimer = setTimeout(() => this.commit(), this.timing.endOfTurnMs);
  }

  private caption(done: boolean) {
    const text = [...this.pending.map((s) => s.text), this.partial].filter(Boolean).join(" ").trim();
    if (text) this.send({ type: "you", turn: this.answers, text, done });
  }

  private clearEndTimer() {
    if (this.endTimer) clearTimeout(this.endTimer);
    this.endTimer = null;
  }

  private tutorBusy(): boolean {
    return !!this.line && (!this.line.done || this.tutorAudible());
  }

  /** The learner finished an answer: the tutor replies. */
  /** The learner's pending speech as an answer, added to the conversation. */
  private takeAnswer(): Answer | null {
    const segments = this.pending;
    this.pending = [];
    this.partial = "";
    const text = segments.map((s) => s.text).join(" ").trim();
    if (!text) return null;
    const ref: StoredTurn = { who: "you", text };
    this.turns.push(ref);
    return { turn: this.answers++, segments, text, ref };
  }

  /** Add to the conversation Claude sees (consecutive notes from the same side are joined). */
  private add(role: ChatMessage["role"], content: string) {
    const last = this.history[this.history.length - 1];
    if (last?.role === role) last.content += `\n${content}`;
    else this.history.push({ role, content });
  }

  private commit() {
    this.endTimer = null;
    if (this.phase !== "live" || !this.pending.length || this.scoringDrill) return;
    if (this.practice) return this.finishPractice();
    const answer = this.takeAnswer();
    if (!answer) return;
    this.send({ type: "you", turn: answer.turn, text: answer.text, done: true });
    // Accent coaching: a clear miss of one of today's sounds makes this reply a quick drill.
    const drill = this.drillAfter(answer);
    this.add("user", answer.text + this.timeNote() + (drill ? coachNote(drill.plan, drill.word, drill.heard) : ""));
    this.send({ type: "thinking" });
    this.say(answer, (onText, signal) => this.deps.reply(this.system, this.history, onText, signal), drill ? { plan: drill.plan, turn: answer.turn } : null);
  }

  /** Should the reply to this answer coach a sound? (Rules in core/accent-coach.ts.) */
  private drillAfter(answer: Answer): { plan: DrillPlan; word: string; heard: string | null } | null {
    const ctx = this.prepared?.ctx;
    if (!ctx?.settings.accent || !this.coach.targets.length) return null;
    const a = mergeAssessments(answer.segments.map((s) => s.assessment).filter((x): x is Assessment => !!x));
    if (!a || isLowQuality(a)) return null;
    const checks = checkSounds(a, this.coach.targets.map((t) => t.id));
    const pick = drillWorthy(checks, this.coach.targets, {
      answersSinceDrill: this.coach.sinceDrill + 1,
      drills: this.coach.autoDrills,
      secondsLeft: this.secondsLeft(),
    });
    if (!pick) return null;
    const plan = drillFor(pick.target, pick.word, this.coach.round, pick.tip);
    if (!plan) return null;
    const heard = checks.find((c) => c.target === pick.target)?.missed.find((m) => m.word === pick.word)?.heard ?? null;
    return { plan, word: pick.word, heard };
  }

  private timeNote(): string {
    const left = this.secondsLeft();
    if (!this.wrapNoted && left <= 75) {
      this.wrapNoted = true;
      return " (About a minute left in the call. Ask one last question that gives them a chance to use today's focus, then start wrapping up.)";
    }
    return "";
  }

  /* ---------- the tutor speaking ---------- */

  /**
   * Write and speak one tutor line. `write` streams its text; complete sentences go to the
   * voice right away, and their audio is forwarded in order as it arrives.
   */
  private say(
    answer: Answer | null,
    write: (onText: (delta: string) => void, signal: AbortSignal) => Promise<string>,
    drill: Line["drill"] = null,
  ) {
    this.stopLine(false);
    const line: Line = {
      id: this.nextLineId++,
      text: "",
      spoken: [],
      abort: new AbortController(),
      audioAt: null,
      audioSeconds: 0,
      done: false,
      played: false,
      answer,
      nudged: false,
      drill,
    };
    this.line = line;
    const { signal } = line.abort;

    // Audio of each sentence, sent in order.
    const parts: { chunks: Uint8Array[]; done: boolean }[] = [];
    let cursor = 0;
    let sent = 0;
    const pump = () => {
      while (cursor < parts.length && !signal.aborted) {
        const part = parts[cursor];
        while (sent < part.chunks.length) this.audio(line, part.chunks[sent++]);
        if (!part.done) return;
        cursor++;
        sent = 0;
      }
    };
    const voices: Promise<void>[] = [];
    const speakSentence = (sentence: string) => {
      const previous = line.spoken.slice(-2).join(" ") || undefined;
      line.spoken.push(sentence);
      const part = { chunks: [] as Uint8Array[], done: false };
      parts.push(part);
      voices.push(
        this.deps
          .speak(sentence, (pcm) => (part.chunks.push(pcm), pump()), signal, this.prepared?.ctx.settings.pace, previous)
          .catch((err) => {
            if (!signal.aborted) console.warn("[tutor] voice failed:", (err as Error).message);
          })
          .finally(() => {
            part.done = true;
            pump();
          }),
      );
    };

    let buffer = "";
    void write((delta) => {
      if (signal.aborted) return;
      buffer += delta;
      line.text += delta;
      this.send({ type: "tutor", id: line.id, text: line.text.trim(), done: false });
      const { sentences, rest } = takeSentences(buffer);
      buffer = rest;
      sentences.forEach(speakSentence);
    }, signal)
      .then(async (full) => {
        if (signal.aborted) return;
        line.text = full || line.text;
        if (buffer.trim()) speakSentence(buffer.trim());
        buffer = "";
        if (!line.text.trim()) throw new Error("empty reply");
        this.send({ type: "tutor", id: line.id, text: line.text.trim(), done: true });
        this.add("assistant", line.text.trim());
        this.turns.push({ who: "tutor", text: line.text.trim() });
        await Promise.all(voices);
        line.done = true;
        if (!signal.aborted) this.send({ type: "spoken", id: line.id });
        // A reply that never got as far as audio (the voice failed) still counts as said.
        if (line.answer) this.measure(line.answer);
        line.answer = null;
      })
      .catch((err) => {
        if (signal.aborted) return;
        console.warn("[tutor] reply failed:", (err as Error).message);
        line.done = true;
        if (line.answer) this.measure(line.answer);
        line.answer = null;
        // Keep the call going with a simple prompt.
        const fallback = "Sorry, I missed that. Could you say it again?";
        this.send({ type: "tutor", id: line.id, text: fallback, done: true });
        this.send({ type: "spoken", id: line.id });
        this.add("assistant", fallback);
        this.turns.push({ who: "tutor", text: fallback });
      });
  }

  /** Send a line's audio, tagged with its id. */
  private audio(line: Line, pcm: Uint8Array) {
    if (line.abort.signal.aborted) return;
    if (line.audioAt === null) {
      line.audioAt = Date.now();
      // The reply is under way: now measure the answer it replies to.
      if (line.answer) this.measure(line.answer);
      line.answer = null;
    }
    for (let i = 0; i < pcm.length; i += MAX_FRAME) {
      const piece = pcm.subarray(i, Math.min(pcm.length, i + MAX_FRAME));
      const frame = new Uint8Array(4 + piece.length);
      new DataView(frame.buffer).setUint32(0, line.id, true);
      frame.set(piece, 4);
      this.sendAudio(frame);
      line.audioSeconds += piece.length / VOICE_BYTES_PER_SECOND;
    }
  }

  /** Stop the current line (the learner talked over it, or the call is ending). */
  private stopLine(interrupted: boolean) {
    const line = this.line;
    if (!line) return;
    this.lastLine = line;
    this.line = null;
    // The learner talked over a coaching line: they want to talk, not drill.
    if (interrupted || !line.done) line.drill = null;
    if (line.done && !interrupted) return;
    line.abort.abort();
    const wasAudible = line.audioAt !== null;
    // Stop its voice, or (if none was heard yet) drop its half-written text.
    if (wasAudible || !line.done) this.send({ type: "stop-audio", id: line.id });
    const said = line.spoken.join(" ").trim();
    if (!line.done) {
      if (said && wasAudible) {
        // What the learner heard before cutting in is what the tutor said.
        this.send({ type: "tutor", id: line.id, text: said, done: true });
        this.add("assistant", said);
        this.turns.push({ who: "tutor", text: said, interrupted: true });
      } else if (line.answer) {
        // Nothing was heard yet: the learner was still talking. Their answer goes on.
        this.reopen(line.answer);
        line.answer = null;
        return;
      }
      if (line.answer) this.measure(line.answer);
      line.answer = null;
    } else if (interrupted) {
      const last = this.turns[this.turns.length - 1];
      if (last?.who === "tutor") last.interrupted = true;
    }
  }

  private interrupt() {
    if (!this.line) return;
    this.stopLine(true);
  }

  /** The learner kept talking before the tutor's reply was heard: same answer, continued. */
  private reopen(answer: Answer) {
    const last = this.history[this.history.length - 1];
    if (last?.role === "user") this.history.pop();
    const i = this.turns.indexOf(answer.ref);
    if (i >= 0) this.turns.splice(i, 1);
    this.answers = answer.turn;
    this.pending = [...answer.segments, ...this.pending];
  }

  /* ---------- measuring an answer ---------- */

  private measure(answer: Answer) {
    this.coach.sinceDrill++;
    const job = this.analyze(answer, answer.ref).catch((err) => console.warn("[tutor] feedback failed:", (err as Error).message));
    this.analyses.push(job);
  }

  private async analyze(answer: Answer, turn: StoredTurn) {
    const prepared = this.prepared!;
    const a = mergeAssessments(answer.segments.map((s) => s.assessment).filter((x): x is Assessment => !!x));
    if (a) this.assessments.push(a);

    // This answer's audio, for the word-for-word transcript and the melody.
    const { clip, clipStart, shiftOf } = this.clipOf(answer.segments, `answer ${answer.turn}`);
    const tutorLine = this.priorTutorLine(turn);
    const on = this.deps.features();
    const t0 = Date.now();
    // Two transcripts, each good at one thing (see mergeTranscripts): the words exactly as said,
    // for corrections, and one that keeps every "um", for counting fillers.
    const wav = on.voice && clip && clip.length > SPEECH_SAMPLE_RATE / 2 ? wavFile([new Uint8Array(clip.buffer)], SPEECH_SAMPLE_RATE) : null;
    const seconds = clip ? (clip.length / SPEECH_SAMPLE_RATE).toFixed(1) : "0";
    const got = { verbatim: null as string | null, exact: null as string | null };
    const transcribe = (which: keyof typeof got, run: (wav: Blob) => Promise<string>) =>
      wav
        ? run(wav)
            .then((t) => void (got[which] = t.trim() || null))
            .catch(() => undefined)
            .finally(() => debug(`answer ${answer.turn}: ${which} transcript in ${Date.now() - t0} ms (${seconds} s of audio, ${got[which]?.split(/\s+/).length ?? 0} words)`))
        : Promise.resolve();
    const transcripts = Promise.all([transcribe("verbatim", this.deps.transcribe), transcribe("exact", this.deps.transcribeExact)]);
    const waitFor = (ms: number) => Promise.race([transcripts, sleep(Math.max(0, ms - (Date.now() - t0)))]);
    /** What was heard so far: exact words with the hesitations put back, and whether fillers were counted reliably. */
    const heard = (): { text: string; fillers: boolean } | null =>
      got.exact && got.verbatim
        ? { text: mergeTranscripts(got.exact, got.verbatim), fillers: true }
        : got.verbatim
          ? { text: got.verbatim, fillers: true }
          : got.exact
            ? { text: got.exact, fillers: false }
            : null;

    const pitch = createPitchTracker(SPEECH_SAMPLE_RATE);
    if (clip) pitch.push(pcm16ToFloat32(clip));
    const local = a ? { ...a, words: a.words.map((w) => ({ ...w, offset: typeof w.offset === "number" ? w.offset + shiftOf(w) - clipStart : w.offset })) } : null;
    const metrics = local ? speechMetrics(local, pitch.points) : null;
    const endings = local ? endingsOf(local.words, pitch.points) : { measured: 0, falls: 0, rises: 0 };

    // Too noisy or unclear to judge: say so, and don't correct words that may not have been said.
    const clear = !a || !isLowQuality(a);

    // Accent coaching: every sound is tallied (so the call notices one that needs work);
    // today's sounds are shown under the answer.
    const checks = clear && a ? checkSounds(a, LIVE_IDS) : [];
    addToTally(this.coach.tally, checks);
    const coaching = prepared.ctx.settings.accent;
    const sounds = coaching ? checks.filter((c) => this.coach.targets.some((t) => t.id === c.target)) : undefined;
    if (coaching) {
      const next = retarget(this.coach.targets, this.coach.tally, prepared.ctx.soundLevels);
      if (next) {
        this.coach.targets = next;
        prepared.ctx.plan.sounds = next;
        this.system = tutorSystem(prepared.ctx);
      }
      this.sendCoach();
    }
    const names = new Set([TUTOR.name, ...prepared.ctx.learner.split(/\s+/)].map((n) => n.toLowerCase()).filter(Boolean));
    const weak: WeakWord[] = !clear
      ? []
      : (a?.words ?? [])
          .filter(
            (w) =>
              w.errorType !== "Insertion" &&
              w.errorType !== "Omission" &&
              w.score < WEAK_BELOW &&
              w.word.replace(/[^a-z]/gi, "").length >= MIN_WEAK_LETTERS &&
              !names.has(w.word.toLowerCase()),
          )
          .sort((x, y) => x.score - y.score)
          .slice(0, 3)
          .map((w) => {
            const p = [...w.phonemes].sort((x, y) => x.score - y.score)[0];
            const sound = p && p.score < 60 ? p.phoneme : null;
            return { word: w.word, score: Math.round(w.score), sound, heard: sound ? (p.heard ?? null) : null, target: targetOfSound(sound) };
          });

    /** The feedback, with whatever has arrived: the word-for-word transcript, and the corrections. */
    const build = (review: AnswerReview | null, transcript: { text: string; fillers: boolean } | null) => {
      const said = transcript?.text || answer.text;
      const result = scoreSpeaking({
        kind: "answer",
        focus: prepared.focusArea,
        transcript: said,
        verbatim: !!transcript?.fillers,
        metrics,
        endings,
        judge: review ? { point: review.point, concise: review.concise, tighter: review.better ?? "", tip: "" } : null,
        limit: 90,
      });
      const fixes = review?.fixes ?? [];
      const lowQuality = result.quality === "low";
      const fixTip = fixes[0] ? `Say “${fixes[0].right}”, not “${fixes[0].wrong}”.` : null;
      const tip = !clear
        ? "I couldn't hear that clearly. Try a quieter spot, or hold the phone a little closer."
        : fixTip && (prepared.focusArea === null || lowQuality)
          ? fixTip
          : lowQuality
            ? null
            : result.message;
      const feedback: TurnFeedback = {
        turn: answer.turn,
        said,
        verbatim: !!transcript?.fillers,
        marks: markTranscript(said).map((m) => ({ text: m.text, tag: m.tag ?? null })),
        better: review?.better ?? null,
        fixes,
        good: review?.good ?? null,
        pronunciation: a && clear ? Math.round(a.accuracy) : null,
        weak,
        wpm: metrics?.wpm ?? null,
        fillers: result.fillers,
        hedges: result.hedges,
        areas: lowQuality || !clear ? {} : result.areas,
        tip,
        clear,
        ...(sounds ? { sounds } : {}),
      };
      const count = tokenize(said).length;
      const measure: TurnMeasure = {
        words: count,
        seconds: metrics?.seconds ?? Math.max(1, Math.round(count / 2.4)),
        wpm: metrics?.wpm ?? null,
        pausesPerMin: metrics?.pausesPerMin ?? null,
        accuracy: a && clear ? a.accuracy : null,
        fluency: a && clear ? a.fluency : null,
        prosody: clear ? (a?.prosody ?? null) : null,
        fillers: result.fillers,
        hedges: result.hedges,
        areas: feedback.areas,
        grammar: fixes.filter((f) => f.kind === "grammar").length,
        weak,
      };
      turn.text = said;
      turn.feedback = feedback;
      turn.measure = measure;
      if (this.phase !== "done") this.send({ type: "feedback", feedback });
    };

    // 1. What was measured shows as soon as the transcripts are back (or a few seconds pass).
    // 2. Then the corrections, made from the exact words checked against the recogniser's:
    //    a mistake only counts if both heard it.
    await waitFor(REVIEW_WAIT_MS);
    build(null, heard());
    const exactWords = got.exact ?? got.verbatim;
    const review = clear
      ? await this.deps
          .review({ tutorLine, answer: exactWords ?? answer.text, alt: exactWords ? answer.text : null, level: prepared.ctx.level })
          .catch((err) => {
            console.warn("[tutor] review failed:", (err as Error).message);
            return null;
          })
          .finally(() => debug(`answer ${answer.turn}: corrections in ${Date.now() - t0} ms`))
      : null;
    await waitFor(TRANSCRIBE_WAIT_MS);
    build(review, heard());
  }

  /**
   * An answer's audio. Azure's word timings are right relative to each other, but its clock can't
   * be trusted against the audio: in testing it ran 15 s behind, and later jumped (51 s, then
   * 81 s behind) within one call. So each stretch of speech is placed by when it was reported:
   * its words end within a few seconds before that, and timingShift finds where in that window
   * the speech pattern sits. `shiftOf` gives each word's correction.
   */
  private clipOf(segments: Segment[], label: string): { clip: Int16Array | null; clipStart: number; shiftOf: (w: WordResult) => number } {
    const shifts = new Map<WordResult, number>();
    const shiftOf = (w: WordResult) => shifts.get(w) ?? 0;
    const now = (this.base + this.samples) / SPEECH_SAMPLE_RATE;
    let start = Infinity;
    let end = -Infinity;
    for (const seg of segments) {
      const words = seg.assessment?.words.filter((w) => typeof w.offset === "number" && typeof w.duration === "number") ?? [];
      if (!words.length) continue;
      const first = words[0].offset!;
      const lastEnd = words[words.length - 1].offset! + words[words.length - 1].duration!;
      const at = seg.heardAt ?? now;
      const minShift = at - REPORT_WINDOW_S - lastEnd;
      const maxShift = at - lastEnd;
      const from = Math.max(0, first + minShift - 0.5);
      const around = this.slice(Math.round(from * SPEECH_SAMPLE_RATE), Math.round(at * SPEECH_SAMPLE_RATE));
      const timed = words.map((w) => ({ offset: w.offset!, duration: w.duration! }));
      const shift = around ? timingShift(timed, frameEnergy(around, SPEECH_SAMPLE_RATE), from, maxShift, minShift) : Math.min(Math.max(0, minShift), maxShift);
      for (const w of seg.assessment!.words) shifts.set(w, shift);
      start = Math.min(start, first + shift);
      end = Math.max(end, lastEnd + shift);
    }
    if (!Number.isFinite(start)) return { clip: null, clipStart: 0, shiftOf };
    const clipStart = Math.max(0, start - 0.25);
    const clip = this.slice(Math.round(clipStart * SPEECH_SAMPLE_RATE), Math.round((end + 0.35) * SPEECH_SAMPLE_RATE));
    if (process.env.TUTOR_DEBUG) {
      const rms = clip ? Math.round(Math.sqrt(clip.reduce((t, v) => t + v * v, 0) / clip.length)) : 0;
      const moved = [...new Set(shifts.values())].map((x) => x.toFixed(2)).join(", ");
      debug(`${label}: clip ${clipStart.toFixed(2)}–${(end + 0.35).toFixed(2)} s (timing moved ${moved} s), loudness ${rms}`);
    }
    return { clip, clipStart, shiftOf };
  }

  /* ---------- accent coaching ---------- */

  private sendCoach() {
    const ctx = this.prepared?.ctx;
    if (ctx) this.send({ type: "coach", coach: coachView(ctx.settings.accent, this.coach.targets, this.coach.tally) });
  }

  /** The learner asked to practise a sound (the Practise button). */
  private requestDrill(target: string, word: string | null) {
    if (this.practice || this.scoringDrill) return;
    const plan = drillFor(target, word, this.coach.round);
    if (plan) this.startDrill(plan, Math.max(0, this.answers - 1), true);
  }

  /**
   * The coaching line has finished playing: the drill starts (the learner's turn, as with a real
   * tutor). Starting it earlier would make them talk over the tutor, and words that match what
   * the tutor is saying are taken for its own voice coming back through the microphone.
   */
  private beginLineDrill(line: Line) {
    const d = line.drill;
    line.drill = null;
    if (!d || this.practice || this.phase !== "live") return;
    this.coach.autoDrills++;
    this.startDrill(d.plan, d.turn, false);
  }

  /** A sound drill: the next thing said is the drill words, scored sound by sound. */
  private startDrill(plan: DrillPlan, turn: number, stopTutor: boolean) {
    if (stopTutor && this.line && this.line.audioAt !== null && this.tutorBusy()) this.stopLine(true);
    this.clearEndTimer();
    this.pending = [];
    this.partial = "";
    const target = plan.words.join(" · ");
    this.practice = { turn, target, fixes: [], since: Date.now(), sound: plan };
    this.coach.sinceDrill = 0;
    this.coach.round++;
    this.lastSpeech = Date.now();
    this.send({ type: "practice", turn, target, sound: plan });
  }

  /** The drill attempt is in: score it against its words, then the tutor reacts and carries on. */
  private async finishDrill(p: NonNullable<TutorCall["practice"]>, segments: Segment[]) {
    const plan = p.sound!;
    const said = segments.map((s) => s.text).join(" ").trim();
    if (!said) return void this.send({ type: "practiced", turn: p.turn, result: null });
    this.scoringDrill = true;
    this.send({ type: "thinking" });
    try {
      const a = mergeAssessments(segments.map((s) => s.assessment).filter((x): x is Assessment => !!x));
      // Scored against the drill words, so "tree" for "three" is a missed TH, not a different word.
      let scored: Assessment | null = null;
      const { clip } = this.clipOf(segments, `drill ${plan.target}`);
      if (clip && clip.length > SPEECH_SAMPLE_RATE * 0.4 && this.deps.score) {
        const wav = wavFile([new Uint8Array(clip.buffer)], SPEECH_SAMPLE_RATE);
        scored = await Promise.race([this.deps.score(wav, plan.words.join(", ")).catch(() => null), sleep(DRILL_SCORE_MS).then(() => null)]);
      }
      if (this.phase !== "live") return;
      const drill = scoreDrill(plan, scored ?? a, !!scored);
      // Real evidence of how they make the sound: it counts toward their accent progress.
      if (scored ?? a) this.assessments.push((scored ?? a)!);
      const tally = (this.coach.tally[plan.target] ??= { sum: 0, n: 0, clear: 0, drills: 0, first: null, last: null, good: [], tricky: [] });
      tally.drills++;
      const result: PracticeResult = {
        target: p.target,
        said,
        score: drill.score,
        matched: drill.words.filter((w) => w.ok).length,
        total: drill.words.length,
        missed: drill.words.filter((w) => !w.ok).map((w) => w.word),
        clarity: a ? Math.round(a.accuracy) : null,
        fixes: [],
        sound: drill,
      };
      debug(`drill ${plan.target}: ${drill.words.map((w) => `${w.word} ${w.ok ? "ok" : "missed"}${w.score === null ? "" : ` ${w.score}`}`).join(", ")} (${drill.scripted ? "scored against the words" : "free recognition"})`);
      this.send({ type: "practiced", turn: p.turn, result });
      this.turns.push({ who: "you", text: said, practice: result });
      this.add("user", drillNote(drill));
      this.say(null, (onText, signal) => this.deps.reply(this.system, this.history, onText, signal));
      this.sendCoach();
    } finally {
      this.scoringDrill = false;
      // Anything said while it was being scored is the next answer.
      if (this.phase === "live" && this.pending.length && !this.endTimer) this.endTimer = setTimeout(() => this.commit(), this.timing.endOfTurnMs);
    }
  }

  /* ---------- practice: saying an answer again, better ---------- */

  private startPractice(turn: number) {
    const f = this.turns.find((t) => t.who === "you" && t.feedback?.turn === turn)?.feedback;
    const target = f ? (f.better ?? (f.fixes.length ? applyFixes(f.said, f.fixes) : null)) : null;
    if (!target) return;
    // The tutor's line has been heard: stop it; the conversation picks up after the attempt.
    if (this.line && this.line.audioAt !== null && this.tutorBusy()) this.stopLine(true);
    this.clearEndTimer();
    this.pending = [];
    this.partial = "";
    this.practice = { turn, target, fixes: f!.fixes, since: Date.now(), sound: null };
    this.lastSpeech = Date.now();
    this.send({ type: "practice", turn, target });
  }

  private stopPractice() {
    if (!this.practice) return;
    this.send({ type: "practiced", turn: this.practice.turn, result: null });
    this.practice = null;
  }

  /** The attempt is in: score it against the target, then the tutor reacts and carries on. */
  private finishPractice() {
    const p = this.practice!;
    this.practice = null;
    const segments = this.pending;
    this.pending = [];
    this.partial = "";
    if (p.sound) return void this.finishDrill(p, segments).catch((err) => console.warn("[tutor] drill failed:", (err as Error).message));
    const said = segments.map((s) => s.text).join(" ").trim();
    if (!said) return void this.send({ type: "practiced", turn: p.turn, result: null });
    const a = mergeAssessments(segments.map((s) => s.assessment).filter((x): x is Assessment => !!x));
    const result = scorePractice(p.target, said, a, p.fixes);
    this.send({ type: "practiced", turn: p.turn, result });
    this.turns.push({ who: "you", text: said, practice: result });
    this.add("user", practiceNote(result));
    this.send({ type: "thinking" });
    this.say(null, (onText, signal) => this.deps.reply(this.system, this.history, onText, signal));
  }

  /* ---------- the learner's controls ---------- */

  /** "I didn't get that": the last line again, in simpler words. */
  private simpler() {
    if (this.practice || !(this.line ?? this.lastLine)) return;
    if (this.tutorBusy()) {
      if (this.line?.audioAt === null) return; // still being written: nothing heard to simplify yet
      this.stopLine(true);
    }
    this.add("user", "(The learner didn't follow your last line. Say it again in simpler words: very short sentences, common words, the same question.)");
    this.send({ type: "thinking" });
    this.say(null, (onText, signal) => this.deps.reply(this.system, this.history, onText, signal));
  }

  /** New call settings, from the next line on (and remembered for next time). */
  private changePrefs(msg: { corrections?: TutorSettings["corrections"]; pace?: TutorSettings["pace"]; accent?: boolean }) {
    const p = this.prepared;
    if (!p) return;
    const accentWas = p.ctx.settings.accent;
    p.ctx.settings = {
      ...p.ctx.settings,
      ...(msg.corrections ? { corrections: msg.corrections } : {}),
      ...(msg.pace ? { pace: msg.pace } : {}),
      ...(typeof msg.accent === "boolean" ? { accent: msg.accent } : {}),
    };
    this.system = tutorSystem(p.ctx);
    if (p.ctx.settings.accent !== accentWas) {
      this.sendCoach();
      if (p.ctx.settings.accent && this.coach.targets.length)
        this.add("user", `(The learner just turned on accent coaching. In your next reply, say in a few words that you'll also help with their ${this.coach.targets.map((t) => t.name).join(" and ")}.)`);
    }
    if (this.userId && this.deps.saveSettings) void this.deps.saveSettings(this.userId, p.ctx.settings).catch((err) => console.warn("[tutor] saving settings failed:", (err as Error).message));
  }

  private priorTutorLine(turn: StoredTurn): string {
    const i = this.turns.indexOf(turn);
    for (let k = i - 1; k >= 0; k--) if (this.turns[k].who === "tutor") return this.turns[k].text;
    return "";
  }

  /** Samples [from, to) of the call's audio, from what's still kept. */
  private slice(from: number, to: number): Int16Array | null {
    if (to <= from) return null;
    const out = new Int16Array(to - from);
    let filled = false;
    for (const c of this.ring) {
      const a = Math.max(from, c.start);
      const b = Math.min(to, c.start + c.pcm.length);
      if (a >= b) continue;
      out.set(c.pcm.subarray(a - c.start, b - c.start), a - from);
      filled = true;
    }
    return filled ? out : null;
  }

  /* ---------- hints, time, ending ---------- */

  private async hint() {
    const line = this.line ?? this.lastLine;
    if (!line || !this.prepared || this.hintCount >= MAX_HINTS) return;
    this.hintCount++;
    const context = this.history
      .slice(-6)
      .map((m) => `${m.role === "user" ? "Learner" : "Tutor"}: ${m.content}`)
      .join("\n");
    try {
      const hints = await this.deps.hints({
        tutorLine: line.text,
        context,
        level: this.prepared.ctx.level,
        focus: this.prepared.ctx.plan.focus.label,
      });
      if (this.phase === "live") this.send({ type: "hints", id: line.id, hints });
    } catch (err) {
      console.warn("[tutor] hints failed:", (err as Error).message);
    }
  }

  private secondsLeft(): number {
    return this.prepared ? this.prepared.maxSeconds - (Date.now() - this.startedAt) / 1000 : 0;
  }

  private tick() {
    if (this.phase !== "live") return;
    const now = Date.now();
    if (this.secondsLeft() <= 0 && !this.closing) {
      this.closing = true;
      void this.goodbye();
      return;
    }
    if (now - this.lastSpeech > this.timing.idleMs) {
      void this.end("idle");
      return;
    }
    if (this.practice && now - this.practice.since > PRACTICE_MS && !this.pending.length && !this.partial) this.stopPractice();
    // A coaching line has finished playing: the learner's turn to say the words.
    if (this.line?.drill && this.line.done && !this.tutorAudibleLine(this.line)) this.beginLineDrill(this.line);
    // A long silence after the tutor finished: check in once.
    const l = this.line ?? this.lastLine;
    if (l && l.done && !l.nudged && !this.practice && !this.pending.length && !this.partial && !this.tutorBusy()) {
      const since = Math.max(this.lastSpeech, (l.audioAt ?? now) + l.audioSeconds * 1000);
      if (now - since > this.timing.nudgeMs) {
        l.nudged = true;
        this.add("user", "(The learner has been quiet for a while. Gently check in, and offer an easier way to answer.)");
        this.say(null, (onText, signal) => this.deps.reply(this.system, this.history, onText, signal));
        if (this.line) this.line.nudged = true;
      }
    }
  }

  /** Time's up: the tutor says goodbye, then the call ends. */
  private async goodbye() {
    this.clearEndTimer();
    const answer = this.takeAnswer();
    if (answer) {
      this.add("user", answer.text);
      this.measure(answer);
    }
    this.add("user", "(Time's up. Say a warm goodbye in one or two sentences and mention one thing they did well.)");
    this.say(null, (onText, signal) => this.deps.reply(this.system, this.history, onText, signal));
    const line = this.line!;
    const until = Date.now() + 25_000;
    while (this.phase === "live" && Date.now() < until && (!line.done || this.tutorAudibleLine(line))) await sleep(200);
    if (this.phase === "live") void this.end("time");
  }

  private tutorAudibleLine(l: Line): boolean {
    if (l.played) return false;
    if (l.audioAt === null) return !l.done;
    return Date.now() < l.audioAt + l.audioSeconds * 1000 + this.timing.playSlackMs;
  }

  private async end(reason: "you" | "time" | "idle" | "error") {
    if (this.phase !== "live") return;
    this.phase = "ending";
    this.clearEndTimer();
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
    this.stopLine(false);
    this.conversation?.close();
    this.conversation = null;
    // Azure reports the last words just after the audio stops: an answer the learner was
    // still giving when they hung up still counts.
    await sleep(700);
    const answer = this.takeAnswer();
    if (answer) this.measure(answer);
    await Promise.race([Promise.allSettled(this.analyses), sleep(this.timing.drainMs)]);
    const seconds = Math.max(1, Math.round((Date.now() - this.startedAt) / 1000));
    const answered = this.turns.filter((t) => t.who === "you" && t.measure).length;
    const report = answered > 0 && seconds >= TUTOR.minReportSeconds;
    const prepared = this.prepared!;
    this.send({ type: "ended", callId: prepared.callId, reason, report });
    const input: FinishInput = {
      userId: this.userId!,
      callId: prepared.callId,
      seconds,
      turns: this.turns,
      assessments: this.assessments,
      ctx: prepared.ctx,
    };
    this.finish();
    void this.deps.finish(input).catch((err) => console.error("[tutor] saving the call failed:", err));
  }

  private fail(error: TutorErrorCode, message?: string) {
    if (this.phase === "done") return;
    this.send({ type: "error", error, message: message ?? MESSAGES[error] });
    this.finish();
  }

  private ended() {
    return this.phase === "done";
  }

  /** Close the socket and let everything go (listener, timers, audio). */
  private finish() {
    if (this.phase === "done") return;
    this.phase = "done";
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.clearEndTimer();
    if (this.ticker) clearInterval(this.ticker);
    this.line?.abort.abort();
    this.conversation?.close();
    this.conversation = null;
    this.ring = [];
    if (this.userId) live.delete(this.userId);
    this.close();
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** TUTOR_DEBUG=1: timings of each step, for tuning. */
const debug = (msg: string) => {
  if (process.env.TUTOR_DEBUG) console.log(`[tutor] ${msg}`);
};

/** Bytes per second of learner audio (for tests). */
export const MIC_BYTES_PER_SECOND = BYTES_PER_SECOND;

/**
 * What the tutor is told about a practice attempt, so its reaction is specific and honest:
 * which corrections were used, whether the whole sentence was said, and how clearly.
 */
export function practiceNote(r: PracticeResult): string {
  const used = r.fixes.filter((f) => f.used).map((f) => `“${f.right}”`);
  const notUsed = r.fixes.filter((f) => !f.used).map((f) => `“${f.right}” (instead of “${f.wrong}”)`);
  const parts = [`Practice attempt. Target: “${r.target}” Heard: “${r.said}”`];
  if (used.length) parts.push(`They used the correction${used.length > 1 ? "s" : ""} ${used.join(", ")}.`);
  if (notUsed.length) parts.push(`They didn't use ${notUsed.join(", ")} yet.`);
  if (r.matched < r.total * 0.8) parts.push(`They said only part of the sentence (${r.matched} of ${r.total} words).`);
  else if (r.missed.length) parts.push(`They left out or changed: ${r.missed.join(", ")}.`);
  if (r.clarity !== null && r.clarity < 60) parts.push("Some words weren't clear.");
  parts.push(
    "React in one short, honest sentence about that (praise only what they got right; if they missed a correction, say the right form once). " +
      "It was practice, not news: don't respond to what it says. Then carry on where the conversation was, for example by asking your last question again.",
  );
  return `(${parts.join(" ")})`;
}

/**
 * What the tutor is told when its reply should coach a sound (accent coaching). The words and
 * the tip come from fixed rules; the tutor just says them warmly.
 */
export function coachNote(plan: DrillPlan, word: string, heard: string | null): string {
  return ` (Accent coaching: in “${word}” (${plan.name}) ${heard ? `it sounded like ${heard}` : "the sound wasn't clear"}. Reply to what they said in one short sentence. Then coach the sound in one short sentence, in your own words: ${plan.tip} Then ask them to say these words after you, and say them slowly and clearly: ${plan.words.join(", ")}. Keep the whole reply under 40 words, and end it there: the app listens for their try.)`;
}

/** What the tutor is told about a sound drill, word by word, so its reaction is honest. */
export function drillNote(d: DrillResult): string {
  const words = d.words.map((w) => `${w.word}: ${w.ok ? "clear" : w.score === null ? "not heard" : w.heard ? `sounded like ${w.heard}` : "not clear yet"}`).join("; ");
  const all = d.words.every((w) => w.ok);
  const none = d.words.every((w) => !w.ok);
  const react = all
    ? "they got every word, so say so warmly"
    : none
      ? "none came out clearly yet: encourage them, and say one of the words once more, slowly, with the tip"
      : "praise the clear ones, then say the missed word once more, slowly";
  return `(Sound practice for ${d.name}. ${words}. React in one short, honest sentence: ${react}. No scores. Then go back to the conversation with a question about what they were talking about.)`;
}
