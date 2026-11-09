/*
 * End-to-end check of every API route against the real database and AI services, with a
 * temporary learner (sign-in is replaced by a fixed test user; the row is deleted at the end).
 *
 *   npm run smoke            (from the repo root)
 *
 * Costs a few cents (one short Claude call per AI route, one voice clip, one transcription).
 */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { buildSpeakingCheck } from "@accent-quest/core/checkups";
import { LEVELS } from "@accent-quest/core/curriculum";
import { buildLevelSession } from "@accent-quest/core/session";
import type { AppState } from "@accent-quest/core/types";
import { createApp } from "../src/app";
import { getDb, schema } from "../src/server/db";
import { synthesize } from "../src/server/voice";

try {
  process.loadEnvFile(".env.local");
} catch {
  // Use the shell environment.
}

const userId = `smoke_${randomUUID()}`;
const app = createApp({ authenticate: async () => ({ userId, orgId: null, orgRole: null }), origins: ["http://localhost:3457"] });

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

try {
  const features = await call("GET", "/features");
  ok(features.status === 200 && typeof (features.data as { voice: boolean }).voice === "boolean", "GET /features", features.data);

  const me = await call("GET", "/me");
  ok(me.status === 200 && (me.data as AppState).profile === null, "GET /me creates the learner (not onboarded yet)");

  const onboard = await call("POST", "/me/onboarding", { name: "Smoke", dailyGoal: 50, englishGoal: "work", tracks: ["accent", "confident"], mainTrack: "confident", role: "founder" });
  const state = onboard.data as AppState;
  ok(onboard.status === 200 && state.profile?.mainTrack === "confident" && state.profile.tracks.length === 2, "POST /me/onboarding", state.profile);

  const patch = await call("PATCH", "/me", { role: "manager", dailyGoal: 100 });
  ok(patch.status === 200 && (patch.data as AppState).profile?.role === "manager", "PATCH /me");
  const badPatch = await call("PATCH", "/me", { tracks: ["confident"], mainTrack: "accent" });
  ok(badPatch.status === 400, "PATCH /me rejects a main course that isn't taken", badPatch.data);

  const check = buildSpeakingCheck(state);
  const saved = await call("POST", "/sessions", {
    mode: "checkup",
    kind: "speaking",
    levelId: null,
    results: check.map((i) => ({ exerciseId: i.ex.id, score: 70, tries: 1, engine: "azure", areas: { "cc-fillers": 60, "cc-hedges": 85 } })),
  });
  const after = saved.data as { state: AppState; outcome: { xpGained: number } };
  ok(saved.status === 200 && after.outcome.xpGained > 0 && after.state.checks.at(-1)?.kind === "speaking", "POST /sessions (speaking check)", after.outcome);

  const lesson = buildLevelSession(LEVELS[0], "practice", after.state);
  const practice = await call("POST", "/sessions", { mode: "practice", levelId: LEVELS[0].id, results: lesson.map((i) => ({ exerciseId: i.ex.id, score: 80, tries: 1, engine: "azure" })) });
  ok(practice.status === 200 && (practice.data as { state: AppState }).state.levels[LEVELS[0].id]?.sessions.length === 1, "POST /sessions (accent lesson)");
  const locked = await call("POST", "/sessions", { mode: "practice", levelId: LEVELS[5].id, results: [{ exerciseId: LEVELS[5].pool[0].id, score: 90 }] });
  ok(locked.status === 400, "POST /sessions refuses a locked level", locked.data);

  const interview = await call("POST", "/interview", { turns: [{ question: "What do you do for work?", answer: "I run a small startup that helps clinics book patients." }] });
  ok(interview.status === 200 && typeof (interview.data as { question: string }).question === "string", "POST /interview (Claude)", interview.data);

  const roleplay = await call("POST", "/roleplay", { scenario: "investor-pitch", turns: [{ ai: "What are you building?", learner: "We help small clinics fill empty appointments." }] });
  ok(roleplay.status === 200 && typeof (roleplay.data as { question: string }).question === "string", "POST /roleplay (Claude)", roleplay.data);

  const coach = await call("POST", "/coach", {
    level: { title: LEVELS[0].title, skill: LEVELS[0].skill },
    mode: "practice",
    score: 78,
    items: [{ text: "sheep", score: 60, issues: ["“sheep”: long EE (/i/) sounded like short I (/ɪ/)"] }],
    weakSkills: [],
  });
  ok(coach.status === 200 && typeof (coach.data as { summary: string }).summary === "string", "POST /coach (Claude)", coach.status);

  const clip = await synthesize("Um, so, we help clinics, uh, book patients faster.");
  const form = new FormData();
  form.append("audio", new Blob([new Uint8Array(clip)], { type: "audio/mpeg" }), "answer.mp3");
  form.append("kind", "answer");
  form.append("prompt", "What does your company do?");
  form.append("fallback", "So we help clinics book patients faster.");
  form.append("seconds", "5");
  form.append("limit", "30");
  const speaking = await call("POST", "/speaking", form);
  const sp = speaking.data as { transcript: string | null; judge: { point: string } | null };
  ok(speaking.status === 200 && !!sp.transcript && !!sp.judge, "POST /speaking (multipart: Whisper + Claude in parallel)", sp);

  const token = await call("POST", "/speech/token");
  const t = token.data as { token?: string; region?: string };
  ok(token.status === 200 && !!t.token && !!t.region, "POST /speech/token (Azure)", { region: t.region, tokenLength: t.token?.length });

  const tts = await call("GET", `/tts?text=${encodeURIComponent("Clear, confident and to the point.")}`);
  ok(tts.status === 200 && tts.type === "audio/mpeg" && (tts.data as ArrayBuffer).byteLength > 1000, "GET /tts (OpenAI voice)", { bytes: (tts.data as ArrayBuffer).byteLength });

  const team = await call("GET", "/team");
  ok(team.status === 400, "GET /team needs a company workspace", team.data);

  const reset = await call("DELETE", "/me/progress");
  ok(reset.status === 200 && (reset.data as AppState).xp === 0 && !!(reset.data as AppState).profile, "DELETE /me/progress keeps the profile");
} finally {
  await getDb().delete(schema.users).where(eq(schema.users.id, userId));
  const left = await getDb().select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, userId));
  console.log(left.length ? "cleanup FAILED" : "cleanup: temporary learner deleted");
}

console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
