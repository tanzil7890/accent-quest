import {
  SPEECH_MAX_SECONDS,
  SPEECH_SAMPLE_RATE,
  SPEECH_STREAM_PATH,
  SpeechClientMessageSchema,
  type Features,
  type SpeechErrorCode,
  type SpeechServerMessage,
  type SpeechTask,
} from "@accent-quest/core/contract";
import { createPitchTracker } from "@accent-quest/core/pitch";
import { pcm16ToFloat32 } from "@accent-quest/core/resample";
import type { Judge } from "@accent-quest/core/speaking";
import { isScripted, needsPitch, referenceText, scoreAccentTask, scoreSpokenAnswer, speakingMeasures } from "@accent-quest/core/speech-task";
import type { Authenticate } from "../auth";
import type { Recognition, RecognitionOutcome, Recognize } from "./azure";
import { wavFile } from "./wav";

/*
 * One recorded attempt over /v1/speech/stream: sign-in check, audio in, one result out.
 * Transport-free (the WebSocket glue lives in app.ts), so tests can drive it directly.
 *
 * Audio that arrives while the sign-in is still being checked is held and replayed, so the
 * client can start sending the moment the learner taps the mic and no speech is lost.
 * Nothing is kept after the result: the audio buffers go with the session.
 */

export interface SpeechDeps {
  authenticate: Authenticate;
  recognize: Recognize;
  features: () => Features;
  /** Rate limit: true when allowed. */
  allow: (key: string, perMinute: number) => boolean;
  /** Clear & Confident: word-for-word transcript of the recording (keeps "um" and "uh"). */
  transcribe: (wav: Blob) => Promise<string>;
  /** Clear & Confident answers: Claude's structure labels. */
  judge: (input: { prompt: string; transcript: string; seconds: number; limit: number; role: string | null }) => Promise<Judge>;
  /** The learner's role (founder, manager…), for the judge. */
  roleOf: (userId: string) => Promise<string | null>;
  /** How long the client has to send `start` (default 10 s). */
  startTimeoutMs?: number;
}

const BYTES_PER_SECOND = SPEECH_SAMPLE_RATE * 2;
/** How long the client has to send `start` after connecting. */
export const START_TIMEOUT_MS = 10_000;
/** Audio held while the sign-in is checked. */
const MAX_EARLY_BYTES = 10 * BYTES_PER_SECOND;
/** Attempts a learner can have open at once (two tabs, a retry racing a slow result…). */
const MAX_OPEN_PER_LEARNER = 3;
const open = new Map<string, number>();

const MESSAGES: Record<SpeechErrorCode, string> = {
  "bad-request": "The recording request wasn't understood.",
  unauthorized: "Please sign in.",
  "too-many": "Too many recordings at once — slow down a little.",
  "not-configured": "Speech scoring is not configured on this server.",
  "no-speech": "We didn't hear anything. Tap the mic and speak right away.",
  timeout: "The recording didn't start in time.",
  unavailable: "The speech service couldn't be reached. Please try again.",
};

type Phase = "waiting" | "starting" | "listening" | "processing" | "done";

export class SpeechSession {
  private phase: Phase = "waiting";
  private task: SpeechTask | null = null;
  private userId: string | null = null;
  private recognition: Recognition | null = null;
  private early: ArrayBuffer[] = [];
  private earlyBytes = 0;
  private stopRequested = false;
  private carry: number | null = null;
  private received = 0;
  private maxBytes = 0;
  private pitch = createPitchTracker(SPEECH_SAMPLE_RATE);
  private audio: Uint8Array[] | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];

  constructor(
    private readonly send: (msg: SpeechServerMessage) => void,
    private readonly close: () => void,
    private readonly deps: SpeechDeps,
  ) {
    this.timers.push(setTimeout(() => this.phase === "waiting" && this.fail("timeout"), deps.startTimeoutMs ?? START_TIMEOUT_MS));
  }

  /** A text message from the client (JSON). */
  text(data: string) {
    if (this.phase === "done") return;
    let json: unknown;
    try {
      json = JSON.parse(data);
    } catch {
      return this.fail("bad-request");
    }
    const parsed = SpeechClientMessageSchema.safeParse(json);
    if (!parsed.success) return this.fail("bad-request");
    const msg = parsed.data;
    if (msg.type === "start") {
      if (this.phase !== "waiting") return this.fail("bad-request");
      void this.begin(msg.token, msg.task).catch((err) => {
        console.error("[speech] start failed:", err);
        this.fail("unavailable");
      });
      return;
    }
    if (this.phase === "waiting") return this.fail("bad-request");
    if (this.phase === "starting") this.stopRequested = true;
    else if (this.phase === "listening") this.stopListening();
  }

  /** A binary message from the client: PCM audio. */
  binary(data: ArrayBuffer) {
    if (this.phase === "waiting" || this.phase === "starting") {
      this.earlyBytes += data.byteLength;
      if (this.earlyBytes > MAX_EARLY_BYTES) return this.fail("bad-request");
      this.early.push(data);
    } else if (this.phase === "listening") {
      this.feed(data);
    }
    // After listening stops, late audio is ignored.
  }

  /** The client disconnected (or the socket failed). */
  disconnected() {
    this.finish();
  }

  private async begin(token: string, task: SpeechTask) {
    this.phase = "starting";
    this.task = task;
    const auth = await this.deps.authenticate(
      new Request(`http://speech.local${SPEECH_STREAM_PATH}`, { headers: { authorization: `Bearer ${token}` } }),
    );
    if (this.ended()) return; // the client left while we checked
    if (!auth) return this.fail("unauthorized");
    if (!this.deps.features().scoring) return this.fail("not-configured");
    const { userId } = auth;
    if ((open.get(userId) ?? 0) >= MAX_OPEN_PER_LEARNER) return this.fail("too-many");
    if (!this.deps.allow(`speech:${userId}`, 40)) return this.fail("too-many");
    if (task.kind === "speaking" && !this.deps.allow(`speaking:${userId}`, 12)) return this.fail("too-many");
    this.userId = userId;
    open.set(userId, (open.get(userId) ?? 0) + 1);

    const scripted = isScripted(task);
    const seconds = scripted ? SPEECH_MAX_SECONDS.scripted : SPEECH_MAX_SECONDS.free;
    this.maxBytes = seconds * BYTES_PER_SECOND;
    if (task.kind === "speaking") this.audio = [];
    this.recognition = this.deps.recognize({
      referenceText: referenceText(task),
      continuous: !scripted,
      onInterim: (text) => this.phase === "listening" && this.send({ type: "interim", text }),
    });
    // Any failure here (the scorer, a scoring bug) ends this attempt with an error; it must
    // never become an unhandled rejection, which would stop the whole server.
    this.recognition.result
      .then((outcome) => this.complete(outcome))
      .catch((err) => {
        console.error("[speech] scoring failed:", err);
        this.fail("unavailable");
      });
    this.phase = "listening";
    this.send({ type: "ready" });
    this.timers.push(setTimeout(() => this.stopListening(), seconds * 1000));

    for (const chunk of this.early) this.feed(chunk);
    this.early = [];
    if (this.stopRequested) this.stopListening();
  }

  /** Audio → scorer, pitch tracker and (Clear & Confident) the transcript recording. */
  private feed(data: ArrayBuffer) {
    if (this.phase !== "listening" || !this.recognition) return;
    let bytes = new Uint8Array(data);
    // Keep 16-bit samples whole across messages of odd length.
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
    if (!bytes.length) return;
    const pcm = bytes.slice(); // own, aligned copy
    this.recognition.write(pcm.buffer);
    if (this.task && needsPitch(this.task)) this.pitch.push(pcm16ToFloat32(new Int16Array(pcm.buffer)));
    this.audio?.push(pcm);
    this.received += pcm.length;
    if (this.received >= this.maxBytes) this.stopListening();
  }

  private stopListening() {
    if (this.phase !== "listening") return;
    this.phase = "processing";
    this.send({ type: "processing" });
    this.recognition?.end();
  }

  private async complete(outcome: RecognitionOutcome) {
    if (this.phase === "done") return;
    // Scripted items end by themselves when the learner stops talking.
    this.stopListening();
    const task = this.task!;
    const a = outcome.assessment;
    if (!a) return this.fail(outcome.error ?? "no-speech");

    if (task.kind !== "speaking") {
      const score = scoreAccentTask(task, a, this.pitch.points);
      this.send({ type: "result", kind: task.kind, score, transcript: outcome.text || a.text });
      return this.finish();
    }

    const measures = speakingMeasures(task, a, this.pitch.points);
    const on = this.deps.features();
    const audio = this.audio;
    this.audio = null;
    const transcribe = async () => {
      if (!on.voice || !audio?.length) return null;
      try {
        return await this.deps.transcribe(wavFile(audio, SPEECH_SAMPLE_RATE));
      } catch (err) {
        console.warn("[speech] transcription failed:", (err as Error).message);
        return null;
      }
    };
    const judge = async () => {
      if (task.exercise !== "answer" || !on.coach || !task.prompt || a.text.split(/\s+/).filter(Boolean).length < 5) return null;
      try {
        const role = await this.deps.roleOf(this.userId!).catch(() => null);
        return await this.deps.judge({
          prompt: task.prompt,
          transcript: a.text,
          seconds: measures.metrics?.seconds ?? 0,
          limit: task.limit ?? 60,
          role,
        });
      } catch (err) {
        console.warn("[speech] judge failed:", (err as Error).message);
        return null;
      }
    };
    const [transcript, labels] = await Promise.all([transcribe(), judge()]);
    if (this.ended()) return;
    this.send({ type: "result", kind: "speaking", answer: scoreSpokenAnswer(task, a, measures, { transcript, judge: labels }) });
    this.finish();
  }

  private fail(error: SpeechErrorCode) {
    if (this.phase === "done") return;
    this.send({ type: "error", error, message: MESSAGES[error] });
    this.finish();
  }

  /** (A method, so the compiler re-reads the phase after an await.) */
  private ended() {
    return this.phase === "done";
  }

  /** Close the socket and let everything go: the scorer, timers and the audio. */
  private finish() {
    if (this.phase === "done") return;
    this.phase = "done";
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.recognition?.abort();
    this.early = [];
    this.audio = null;
    if (this.userId) {
      const n = (open.get(this.userId) ?? 1) - 1;
      if (n > 0) open.set(this.userId, n);
      else open.delete(this.userId);
    }
    this.close();
  }
}
