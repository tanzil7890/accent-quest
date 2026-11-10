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
import { SPEECH_STREAM_PATH, type SpeechServerMessage, type SpeechTask } from "@accent-quest/core/contract";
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
  for (const [path, name] of [["/progress", "ProgressView"], ["/plan", "PlanView"], ["/report/weekly", "WeeklyReport"], ["/roleplays", "RoleplayList"], [`/levels/${LEVELS[0].id}`, "LevelView"]] as const) {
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
