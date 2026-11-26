/*
 * End-to-end check of every API route against the real database and AI services, with a
 * temporary learner (sign-in is replaced by a fixed test user; the row is deleted at the end).
 * Live speech scoring runs over a real WebSocket on a random local port, fed with speech
 * from the voice model, streamed in 100 ms chunks the way a phone or browser sends it.
 * Every JSON response is checked against the generated API description (strictly: no
 * missing or undocumented fields), so the iPhone app's Swift models match reality.
 *
 *   npm run smoke            (from the repo root)
 *
 * Costs a few cents (one short Claude call per AI route, a few voice clips, Azure scoring,
 * one transcription).
 */
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import { eq } from "drizzle-orm";
import OpenAI from "openai";
import WebSocket, { WebSocketServer } from "ws";
import { LEVELS } from "@accent-quest/core/curriculum";
import type { Lesson, LessonBlocked, LessonItem } from "@accent-quest/core/lessons";
import type { AppState } from "@accent-quest/core/types";
import type { HomeView } from "@accent-quest/core/views";
import { SPEECH_STREAM_PATH, TUTOR_CALL_PATH, type SpeechServerMessage, type SpeechTask, type TutorServerMessage } from "@accent-quest/core/contract";
import type { CallReport, PhraseList, TutorHomeView, TutorMemoryView } from "@accent-quest/core/tutor-views";
import { createPcm16Resampler } from "@accent-quest/core/resample";
import { createApp } from "../src/app";
import { getDb, schema } from "../src/server/db";
import { config } from "../src/server/config";
import { schemaErrors } from "./schema-check";

try {
  process.loadEnvFile(".env.local");
} catch {
  // Use the shell environment.
}

const userId = `smoke_${randomUUID()}`;
const TOKEN = "smoke-token";
const ORIGIN = "http://localhost:3457";
const signInsDeleted: string[] = [];
// Plain routes: always this learner. The speech stream checks the token it is sent.
const app = createApp({
  authenticate: async (req) =>
    !req.url.includes("speech.local") || req.headers.get("authorization") === `Bearer ${TOKEN}` ? { userId, orgId: null, orgRole: null } : null,
  origins: [ORIGIN],
  deleteSignIn: async (id) => void signInsDeleted.push(id),
});
const server = serve({ fetch: app.fetch, port: 0, websocket: { server: new WebSocketServer({ noServer: true }) } });
await new Promise((r) => server.once("listening", r));
const streamUrl = `ws://localhost:${(server.address() as AddressInfo).port}${SPEECH_STREAM_PATH}`;
const tutorUrl = `ws://localhost:${(server.address() as AddressInfo).port}${TUTOR_CALL_PATH}`;

/** Speech from the voice model as 16 kHz PCM (it returns 24 kHz). */
async function speech(text: string): Promise<Int16Array> {
  const res = await new OpenAI({ apiKey: config.openaiKey() }).audio.speech.create({
    model: "gpt-4o-mini-tts",
    voice: config.openaiVoice(),
    input: text,
    instructions: "Speak naturally, at a relaxed conversational pace.",
    response_format: "pcm",
  });
  const bytes = new Uint8Array(await res.arrayBuffer());
  const pcm24 = new Int16Array(bytes.buffer, 0, Math.floor(bytes.length / 2));
  const floats = Float32Array.from(pcm24, (v) => v / 0x8000);
  return createPcm16Resampler(24_000)(floats);
}
const silence = (seconds: number) => new Int16Array(Math.round(seconds * 16_000));

interface StreamRun {
  messages: SpeechServerMessage[];
  /** ms from the last audio chunk to the result (or error). */
  wait: number;
  status?: number;
}

/**
 * One attempt over the WebSocket. `pace`: 1 = real time (like a live mic), 0 = as fast as
 * possible. `stop`: send stop after the audio (free speech); scripted items end by themselves.
 */
function stream(task: SpeechTask | null, audio: Int16Array, opts: { token?: string; pace?: number; stop?: boolean; origin?: string; raw?: string } = {}) {
  return new Promise<StreamRun>((resolve) => {
    const ws = new WebSocket(streamUrl, { origin: opts.origin ?? ORIGIN });
    const messages: SpeechServerMessage[] = [];
    let sentAt = 0;
    let wait = 0;
    let listening = true;
    ws.on("unexpected-response", (_req, res) => resolve({ messages, wait, status: res.statusCode }));
    ws.on("open", async () => {
      if (opts.raw) ws.send(opts.raw);
      if (task) ws.send(JSON.stringify({ type: "start", token: opts.token ?? TOKEN, task }));
      const chunk = 1600; // 100 ms
      for (let i = 0; i < audio.length && listening && ws.readyState === WebSocket.OPEN; i += chunk) {
        ws.send(audio.slice(i, i + chunk).buffer);
        if (opts.pace) await new Promise((r) => setTimeout(r, 100 * opts.pace!));
      }
      sentAt = Date.now();
      if (opts.stop && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "stop" }));
    });
    ws.on("message", (data) => {
      const msg = JSON.parse(String(data)) as SpeechServerMessage;
      messages.push(msg);
      streamed.push(msg);
      if (msg.type === "processing") listening = false;
      if (msg.type === "result" || msg.type === "error") wait = sentAt ? Date.now() - sentAt : 0;
    });
    ws.on("close", () => resolve({ messages, wait }));
    ws.on("error", () => resolve({ messages, wait }));
  });
}
interface CallRun {
  msgs: TutorServerMessage[];
  /** ms from the end of each answer to the first audio of the tutor's reply. */
  replyWaits: number[];
  /** ms from start to the first audio of the opener. */
  firstAudio: number;
  audioSeconds: number;
}

/**
 * A whole tutor call, the way the phone does it: the microphone streams the whole time
 * (silence while listening), each tutor line "plays" for as long as its audio lasts, then
 * the next answer is spoken. Ends after `minSeconds` with `end`.
 */
function tutorCall(answers: Int16Array[], opts: { topic: string; details?: string; minSeconds: number; hint?: boolean }) {
  return new Promise<CallRun>((resolve) => {
    const ws = new WebSocket(tutorUrl, { origin: ORIGIN });
    const run: CallRun = { msgs: [], replyWaits: [], firstAudio: 0, audioSeconds: 0 };
    const started = Date.now();
    const audioOf = new Map<number, { first: number; seconds: number }>();
    const done = new Set<number>();
    let queue: Int16Array = new Int16Array(0);
    let answerEnd = 0;
    let open = true;
    const mic = setInterval(() => {
      if (!open || ws.readyState !== WebSocket.OPEN) return;
      const speaking = queue.length > 0;
      const chunk = speaking ? queue.slice(0, 1600) : new Int16Array(1600);
      queue = queue.slice(1600);
      if (speaking && !queue.length) answerEnd = Date.now();
      ws.send(chunk.buffer);
    }, 100);
    const waitFor = async (cond: () => boolean, ms: number) => {
      const until = Date.now() + ms;
      while (!cond() && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
      return cond();
    };
    const playLine = async (id: number) => {
      await waitFor(() => done.has(id), 30_000);
      const a = audioOf.get(id);
      // "Play" it: wait until its audio would have finished on the phone.
      if (a) await new Promise((r) => setTimeout(r, Math.max(0, a.first + a.seconds * 1000 + 300 - Date.now())));
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "played", id }));
    };
    ws.on("open", async () => {
      ws.send(JSON.stringify({ type: "start", token: TOKEN, topic: opts.topic, details: opts.details ?? null }));
      let line = 1;
      await playLine(line);
      for (const [i, answer] of answers.entries()) {
        if (opts.hint && i === 1) {
          ws.send(JSON.stringify({ type: "hint" }));
          await waitFor(() => run.msgs.some((m) => m.type === "hints"), 15_000);
        }
        answerEnd = 0;
        // The voice model pads its audio with silence: the answer ends at its last sound.
        let end = answer.length;
        while (end > 0 && Math.abs(answer[end - 1]) < 300) end--;
        queue = answer.slice(0, end);
        await waitFor(() => answerEnd > 0, 60_000);
        const replyId = line + 1;
        await waitFor(() => audioOf.has(replyId), 30_000);
        if (audioOf.has(replyId)) run.replyWaits.push(audioOf.get(replyId)!.first - answerEnd);
        line = replyId;
        await playLine(line);
      }
      await waitFor(() => Date.now() - started > opts.minSeconds * 1000, opts.minSeconds * 1000);
      ws.send(JSON.stringify({ type: "end" }));
    });
    ws.on("message", (data, isBinary) => {
      if (isBinary) {
        const buf = data as Buffer;
        const id = buf.readUInt32LE(0);
        const seconds = (buf.length - 4) / 48_000;
        run.audioSeconds += seconds;
        const a = audioOf.get(id) ?? { first: Date.now(), seconds: 0 };
        a.seconds += seconds;
        audioOf.set(id, a);
        if (!run.firstAudio) run.firstAudio = Date.now() - started;
        return;
      }
      const msg = JSON.parse(String(data)) as TutorServerMessage;
      run.msgs.push(msg);
      if (msg.type === "tutor" && msg.done) done.add(msg.id);
    });
    const finish = () => {
      open = false;
      clearInterval(mic);
      resolve(run);
    };
    ws.on("close", finish);
    ws.on("error", finish);
  });
}

/** Every message the speech stream sent, checked against the description at the end. */
const streamed: SpeechServerMessage[] = [];
const final = (run: StreamRun) => run.messages.find((m) => m.type === "result" || m.type === "error");
const scoreOf = (m: SpeechServerMessage | undefined) => (m?.type === "result" && m.kind !== "speaking" ? m.score : null);
const answerOf = (m: SpeechServerMessage | undefined) => (m?.type === "result" && m.kind === "speaking" ? m.answer : null);

let fails = 0;
const ok = (cond: boolean, msg: string, extra?: unknown) => {
  console.log(cond ? "PASS" : "FAIL", msg, extra === undefined ? "" : JSON.stringify(extra).slice(0, 220));
  if (!cond) fails++;
};
const call = async (method: string, path: string, body?: unknown) => {
  const init: RequestInit = { method, headers: { "x-timezone": "America/New_York" } };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)["Content-Type"] = "application/json";
  }
  const res = await app.request(`/v1${path}`, init);
  const type = res.headers.get("content-type") ?? "";
  const data = type.includes("json") ? await res.json() : await res.arrayBuffer();
  return { status: res.status, data, type };
};

/** Does a response match the API description? Adds the problems to the check's output. */
const shape = (name: Parameters<typeof schemaErrors>[0], data: unknown) => {
  const errs = schemaErrors(name, data);
  if (errs.length) console.log(`  ${name} doesn't match the description:`, errs);
  return errs.length === 0;
};
const resultsFor = (items: LessonItem[], score = 80) => items.map((i) => ({ exerciseId: i.ex.id, score, tries: 1, engine: "azure" as const }));

try {
  const options = await call("GET", "/options");
  ok(options.status === 200 && shape("Options", options.data), "GET /options");
  const audio = await call("GET", "/audio");
  const clips = audio.data as { base: string; clips: Record<string, string> };
  ok(audio.status === 200 && shape("AudioClips", audio.data) && Object.keys(clips.clips).length > 900 && clips.base.startsWith("http"), "GET /audio (voice clip list)", { base: clips.base, clips: Object.keys(clips.clips).length });

  const features = await call("GET", "/features");
  ok(features.status === 200 && shape("Features", features.data), "GET /features", features.data);

  const me = await call("GET", "/me");
  ok(me.status === 200 && (me.data as AppState).profile === null && shape("AppState", me.data), "GET /me creates the learner (not onboarded yet)");
  const early = await call("GET", "/home");
  ok(early.status === 409 && shape("ApiError", early.data), "GET /home before onboarding: 409", early.data);

  const onboard = await call("POST", "/me/onboarding", { name: "Smoke", dailyGoal: 50, englishGoal: "work", tracks: ["accent", "confident"], mainTrack: "confident", role: "founder" });
  const state = onboard.data as AppState;
  ok(onboard.status === 200 && state.profile?.mainTrack === "confident" && state.profile.tracks.length === 2 && shape("AppState", state), "POST /me/onboarding", state.profile);

  const patch = await call("PATCH", "/me", { role: "manager", dailyGoal: 100 });
  ok(patch.status === 200 && (patch.data as AppState).profile?.role === "manager" && shape("AppState", patch.data), "PATCH /me");
  const badPatch = await call("PATCH", "/me", { tracks: ["confident"], mainTrack: "accent" });
  ok(badPatch.status === 400 && shape("ApiError", badPatch.data), "PATCH /me rejects a main course that isn't taken", badPatch.data);

  /* ---- lessons built by the server, played, and saved ---- */
  const speakingLesson = await call("POST", "/lessons", { mode: "checkup", kind: "speaking" });
  const sl = speakingLesson.data as Lesson;
  ok(speakingLesson.status === 200 && shape("Lesson", sl) && sl.items.every((i) => i.speech?.kind === "speaking"), "POST /lessons (speaking check)", { items: sl.items?.length });
  const saved = await call("POST", "/sessions", { ...sl.record, results: sl.items.map((i) => ({ ...resultsFor([i], 70)[0], areas: { "cc-fillers": 60, "cc-hedges": 85 } })) });
  const after = saved.data as { state: AppState; outcome: { xpGained: number } };
  ok(saved.status === 200 && after.outcome.xpGained > 0 && after.state.checks.at(-1)?.kind === "speaking" && shape("SessionSaved", saved.data), "POST /sessions (the server-built speaking check)", after.outcome);

  const check = await call("POST", "/lessons", { mode: "checkup", kind: "auto" });
  const cl = check.data as Lesson;
  ok(check.status === 200 && shape("Lesson", cl) && cl.record.kind === "quick" && cl.adaptive, "POST /lessons (check-up: quick, adaptive)", { items: cl.items?.length, minutes: cl.minutes });
  const upTo = cl.items.findIndex((i) => i.adaptAfter) + 1 || cl.items.length;
  const adapt = await call("POST", "/lessons/adapt", { results: resultsFor(cl.items.slice(0, upTo), 55) });
  ok(adapt.status === 200 && shape("AdaptedItems", adapt.data), "POST /lessons/adapt (next items from the answers)", { items: (adapt.data as { items: LessonItem[] }).items?.length });

  const lesson = await call("POST", "/lessons", { mode: "practice", levelId: LEVELS[0].id });
  const pl = lesson.data as Lesson;
  ok(lesson.status === 200 && shape("Lesson", pl) && pl.level?.id === LEVELS[0].id && pl.items.some((i) => i.speech), "POST /lessons (practice)", { items: pl.items?.length, spoken: pl.items?.filter((i) => i.speech).length });
  const practice = await call("POST", "/sessions", { ...pl.record, results: resultsFor(pl.items) });
  ok(practice.status === 200 && (practice.data as { state: AppState }).state.levels[LEVELS[0].id]?.sessions.length === 1 && shape("SessionSaved", practice.data), "POST /sessions (the server-built lesson saves)");
  const exam = await call("POST", "/lessons", { mode: "exam", levelId: LEVELS[0].id });
  const blocked = exam.data as LessonBlocked;
  ok(exam.status === 409 && blocked.reason === "exam-locked" && !!blocked.mastery && shape("LessonBlocked", blocked), "POST /lessons (exam not unlocked yet: 409 + checklist)", blocked.message);
  const badLesson = await call("POST", "/lessons", { mode: "practice" });
  ok(badLesson.status === 400, "POST /lessons validates the request");
  const roleLesson = await call("POST", "/lessons", { mode: "roleplay", scenario: "investor-pitch" });
  ok(roleLesson.status === 200 && shape("Lesson", roleLesson.data) && (roleLesson.data as Lesson).items.some((i) => i.speech?.kind === "speaking"), "POST /lessons (role-play)");
  const locked = await call("POST", "/sessions", { mode: "practice", levelId: LEVELS[5].id, results: [{ exerciseId: LEVELS[5].pool[0].id, score: 90 }] });
  ok(locked.status === 400, "POST /sessions refuses a locked level", locked.data);

  /* ---- screens built by the server ---- */
  const home = await call("GET", "/home");
  const hv = home.data as HomeView;
  ok(home.status === 200 && shape("HomeView", hv) && hv.courses.length === 2 && hv.courses.every((c) => c.path.length > 0), "GET /home", { courses: hv.courses?.map((c) => `${c.track}: ${c.graduated}/${c.total}, next ${c.daily.cta.label}`) });
  for (const [path, name] of [["/progress", "ProgressView"], ["/plan", "PlanView"], ["/report/weekly", "WeeklyReport"], ["/roleplays", "RoleplayList"], ["/practice", "PracticeView"], [`/levels/${LEVELS[0].id}`, "LevelView"]] as const) {
    const r = await call("GET", path);
    ok(r.status === 200 && shape(name, r.data), `GET ${path}`);
  }
  const noLevel = await call("GET", "/levels/nope");
  ok(noLevel.status === 404, "GET /levels/:id 404 for an unknown level");

  const interview = await call("POST", "/interview", { turns: [{ question: "What do you do for work?", answer: "I run a small startup that helps clinics book patients." }] });
  ok(interview.status === 200 && shape("NextLine", interview.data), "POST /interview (Claude)", interview.data);

  const roleplay = await call("POST", "/roleplay", { scenario: "investor-pitch", turns: [{ ai: "What are you building?", learner: "We help small clinics fill empty appointments." }] });
  ok(roleplay.status === 200 && shape("NextLine", roleplay.data), "POST /roleplay (Claude)", roleplay.data);

  const coach = await call("POST", "/coach", {
    level: { title: LEVELS[0].title, skill: LEVELS[0].skill },
    mode: "practice",
    score: 78,
    items: [{ text: "sheep", score: 60, issues: ["“sheep”: long EE (/i/) sounded like short I (/ɪ/)"] }],
    weakSkills: [],
  });
  ok(coach.status === 200 && shape("CoachNotes", coach.data), "POST /coach (Claude)", coach.status);

  /* ---- live speech scoring over the WebSocket ---- */
  const [phraseAudio, wordAudio, riseAudio, talkAudio, answerAudio] = await Promise.all([
    speech("Clear, confident and to the point."),
    speech("Sheep."),
    speech("Are you coming tonight?"),
    speech(
      "I grew up in a small town, and on weekends I liked to walk by the river with my brother. These days I work in software, " +
        "and when I have free time I cook for friends or read about history.",
    ),
    speech("Um, so, we help small clinics, uh, book patients faster, and, like, we cut no-shows in half."),
  ]);

  // Real time, like a live mic; the scorer ends the sentence by itself on the silence after it.
  const phrase = await stream({ kind: "phrase", text: "Clear, confident and to the point." }, new Int16Array([...phraseAudio, ...silence(2)]), { pace: 1 });
  const pr = scoreOf(final(phrase));
  const types = [...new Set(phrase.messages.map((m) => m.type))];
  ok(
    !!pr && pr.score >= 60 && types[0] === "ready" && types.includes("interim") && types.includes("processing"),
    "speech stream: phrase (real time, ends by itself)",
    pr ? { score: pr.score, heard: pr.heard, messages: types.join(","), msAfterAudio: phrase.wait } : final(phrase),
  );

  const word = await stream({ kind: "word", text: "sheep", contrast: "ship" }, new Int16Array([...wordAudio, ...silence(2)]));
  const wr = scoreOf(final(word));
  ok(!!wr && typeof wr.score === "number", "speech stream: word", wr ? { score: wr.score, message: wr.message } : final(word));

  const rise = await stream({ kind: "intonation", text: "Are you coming tonight?", pattern: "rise" }, new Int16Array([...riseAudio, ...silence(2)]));
  const ir = scoreOf(final(rise));
  ok(
    !!ir?.intonation && ir.intonation.contour.length > 5,
    "speech stream: intonation (pitch measured on the server)",
    ir ? { score: ir.score, pattern: ir.intonation?.pattern, delta: ir.intonation?.delta, points: ir.intonation?.contour.length } : final(rise),
  );

  const talk = await stream({ kind: "talk" }, talkAudio, { stop: true, pace: 1 });
  const tr = scoreOf(final(talk));
  ok(!!tr?.speech && tr.speech.wpm > 60, "speech stream: free talk (stop)", tr ? { score: tr.score, speech: tr.speech, msAfterStop: talk.wait } : final(talk));

  const answer = await stream(
    { kind: "speaking", exercise: "answer", focus: "cc-fillers", prompt: "What does your company do?", limit: 30 },
    answerAudio,
    { stop: true, pace: 1 },
  );
  const ar = answerOf(final(answer));
  ok(
    !!ar && ar.verbatim && /\b(um|uh)\b/i.test(ar.transcript) && !!ar.judge,
    "speech stream: Clear & Confident answer (Whisper keeps fillers + Claude labels)",
    ar ? { msAfterStop: answer.wait, score: ar.result.score, point: ar.judge?.point, transcript: ar.transcript } : final(answer),
  );

  const deliver = await stream(
    { kind: "speaking", exercise: "deliver", focus: "cc-pace", script: "Clear, confident / and to the point." },
    phraseAudio,
    { stop: true },
  );
  const dr = answerOf(final(deliver));
  ok(!!dr && !dr.judge && dr.verbatim, "speech stream: delivery (no Claude call)", dr ? dr.result : final(deliver));

  const badToken = final(await stream({ kind: "phrase", text: "Hello there." }, phraseAudio, { token: "nope" }));
  ok(badToken?.type === "error" && badToken.error === "unauthorized", "speech stream: refuses a bad token", badToken);

  const stopFirst = final(await stream(null, new Int16Array(0), { raw: JSON.stringify({ type: "stop" }) }));
  ok(stopFirst?.type === "error" && stopFirst.error === "bad-request", "speech stream: stop before start is refused", stopFirst);

  const badTask = final(await stream({ kind: "phrase", text: "" } as SpeechTask, new Int16Array(0)));
  ok(badTask?.type === "error" && badTask.error === "bad-request", "speech stream: invalid task is refused", badTask);

  const quiet = final(await stream({ kind: "talk" }, silence(1), { stop: true }));
  ok(quiet?.type === "error" && quiet.error === "no-speech", "speech stream: silence → no-speech", quiet);

  const otherSite = await stream({ kind: "talk" }, new Int16Array(0), { origin: "https://evil.example" });
  ok(otherSite.status === 403, "speech stream: another website's page is refused", { status: otherSite.status });

  const tts = await call("GET", `/tts?text=${encodeURIComponent("Clear, confident and to the point.")}`);
  ok(tts.status === 200 && tts.type === "audio/mpeg" && (tts.data as ArrayBuffer).byteLength > 1000, "GET /tts (OpenAI voice)", { bytes: (tts.data as ArrayBuffer).byteLength });

  const badMessages = streamed.filter((m) => schemaErrors("SpeechServerMessage", m).length);
  ok(streamed.length > 20 && badMessages.length === 0, "every speech-stream message matches the description", { messages: streamed.length, bad: badMessages.slice(0, 2) });

  /* ---- the AI tutor: a real call (Azure listening, Claude, the voice, Whisper) ---- */
  const tutorHomeRes = await call("GET", "/tutor");
  const th = tutorHomeRes.data as TutorHomeView;
  ok(tutorHomeRes.status === 200 && shape("TutorHomeView", th) && th.available && th.minutes.left > 0 && th.level === null, "GET /tutor (before any call)", { plan: th.plan?.reason, left: th.minutes?.left });
  const goalRes = await call("PUT", "/tutor/goal", { text: "Investor pitch", date: "2026-12-01" });
  ok(goalRes.status === 200 && shape("TutorMemoryView", goalRes.data) && (goalRes.data as TutorMemoryView).goal?.text === "Investor pitch", "PUT /tutor/goal");
  const courseRes = await call("POST", "/tutor/course", { course: "present" });
  ok(courseRes.status === 200 && shape("TutorMemoryView", courseRes.data), "POST /tutor/course");
  const badCourse = await call("POST", "/tutor/course", { course: "nope" });
  ok(badCourse.status === 400, "POST /tutor/course refuses an unknown course");

  const answers = await Promise.all([
    speech("Yesterday I go to the office and I meet with my team about the new product launch. We discuss about the timeline and it was very good meeting."),
    speech("I think the biggest challenge is hiring good engineers, because there is not enough people with experience in our city."),
  ]);
  const t0 = Date.now();
  const callRun = await tutorCall(answers, { topic: "free", minSeconds: 50, hint: true });
  const cm = callRun.msgs;
  const ready = cm.find((m) => m.type === "ready");
  const lines = cm.filter((m) => m.type === "tutor" && m.done);
  // Feedback can come in two stages per answer (measured first, then the corrections): the last one counts.
  const allFeedback = cm.filter((m): m is Extract<TutorServerMessage, { type: "feedback" }> => m.type === "feedback");
  const feedback = [...new Map(allFeedback.map((f) => [f.feedback.turn, f])).values()];
  const ended = cm.find((m) => m.type === "ended");
  const badCallMsgs = cm.filter((m) => schemaErrors("TutorServerMessage", m).length);
  ok(!!ready && lines.length >= 3 && callRun.audioSeconds > 5, "tutor call: connects; the tutor opens and replies out loud", {
    firstAudioMs: callRun.firstAudio,
    lines: lines.map((l) => (l.type === "tutor" ? l.text : "")),
  });
  ok(callRun.replyWaits.length === 2 && callRun.replyWaits.every((w) => w > 0 && w < 6000), "tutor call: replies start within a few seconds of the learner stopping", callRun.replyWaits);
  ok(
    feedback.length === 2 && feedback.some((f) => f.feedback.fixes.length > 0) && feedback.every((f) => f.feedback.pronunciation !== null && !!f.feedback.better),
    "tutor call: each answer gets measured feedback with corrections and a better version",
    feedback.map((f) => ({ better: f.feedback.better, fixes: f.feedback.fixes.map((x) => `${x.wrong} → ${x.right}`), pron: f.feedback.pronunciation, tip: f.feedback.tip })),
  );
  ok(cm.some((m) => m.type === "hints" && m.hints.length > 0), "tutor call: Help gives ideas for what to say", cm.find((m) => m.type === "hints"));
  ok(ended?.type === "ended" && ended.report && badCallMsgs.length === 0, "tutor call: ends with a report on the way; every message matches the description", { ms: Date.now() - t0, bad: badCallMsgs.slice(0, 1) });

  if (ended?.type === "ended") {
    let report: CallReport | null = null;
    for (let i = 0; i < 60; i++) {
      const r = await call("GET", `/tutor/calls/${ended.callId}`);
      report = r.data as CallReport;
      if (r.status !== 200 || report.status !== "processing") break;
      await new Promise((res) => setTimeout(res, 2000));
    }
    ok(
      !!report && report.status === "ready" && shape("CallReport", report) && !!report.summary && report.overall !== null && report.skills.every((s) => s.id === "vocabulary" || s.score !== null || s.id === "confidence"),
      "GET /tutor/calls/{id}: the report (summary, skills, level, mistakes, phrases)",
      report && { overall: report.overall, level: report.level, skills: report.skills.map((s) => `${s.id}:${s.score}`), summary: report.summary, mistakes: report.mistakes.map((m) => m.pattern) },
    );
    const list = await call("GET", "/tutor/calls");
    ok(list.status === 200 && shape("CallList", list.data) && (list.data as { calls: unknown[] }).calls.length === 1, "GET /tutor/calls");
    const phrases = await call("GET", "/tutor/phrases");
    const pls = phrases.data as PhraseList;
    ok(phrases.status === 200 && shape("PhraseList", pls) && pls.all.length > 0, "GET /tutor/phrases (saved from the report)", pls.all?.map((p) => p.text));
    if (pls.all?.[0]) {
      const reviewed = await call("POST", `/tutor/phrases/${pls.all[0].id}/review`, { score: 90 });
      ok(reviewed.status === 200 && shape("PhraseView", reviewed.data) && (reviewed.data as { box: number }).box === 1, "POST /tutor/phrases/{id}/review (said clearly: next box)");
      const del = await call("DELETE", `/tutor/phrases/${pls.all[0].id}`);
      ok(del.status === 200 && shape("Deleted", del.data), "DELETE /tutor/phrases/{id}");
    }
    const memory = await call("GET", "/tutor/memory");
    const mv = memory.data as TutorMemoryView;
    ok(memory.status === 200 && shape("TutorMemoryView", mv), "GET /tutor/memory", mv.notes?.map((n) => n.text));
    const forget = await call("DELETE", "/tutor/memory/notes/all");
    ok(forget.status === 200 && (forget.data as TutorMemoryView).notes.length === 0, "DELETE /tutor/memory/notes/all forgets every note");
    const afterHome = await call("GET", "/tutor");
    const ah = afterHome.data as TutorHomeView;
    ok(afterHome.status === 200 && shape("TutorHomeView", ah) && ah.level !== null && ah.recent.length === 1 && ah.minutes.left < th.minutes.left, "GET /tutor after a call: level, recent call, less time left today", { level: ah.level, plan: ah.plan.reason, focus: ah.plan.focus });
    const meAfter = (await call("GET", "/me")).data as AppState;
    ok(Object.values(meAfter.days).some((d) => d.sessions > 0), "a call counts as a session (streak, XP)");
    const delCall = await call("DELETE", `/tutor/calls/${ended.callId}`);
    ok(delCall.status === 200 && (await call("GET", `/tutor/calls/${ended.callId}`)).status === 404, "DELETE /tutor/calls/{id}");
  }

  const team = await call("GET", "/team");
  ok(team.status === 400 && shape("ApiError", team.data), "GET /team needs a company workspace", team.data);

  const reset = await call("DELETE", "/me/progress");
  ok(reset.status === 200 && (reset.data as AppState).xp === 0 && !!(reset.data as AppState).profile && shape("AppState", reset.data), "DELETE /me/progress keeps the profile");

  const gone = await call("DELETE", "/me");
  const left = await getDb().select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, userId));
  ok(gone.status === 200 && shape("AccountDeleted", gone.data) && left.length === 0 && signInsDeleted.includes(userId), "DELETE /me deletes the account and the sign-in", gone.data);
} finally {
  await getDb().delete(schema.users).where(eq(schema.users.id, userId));
  const left = await getDb().select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, userId));
  console.log(left.length ? "cleanup FAILED" : "cleanup: temporary learner deleted");
  server.close();
}

console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
