import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { cors } from "hono/cors";
import {
  API_VERSION,
  CoachRequestSchema,
  InterviewRequestSchema,
  MAX_TTS_CHARS,
  OnboardingSchema,
  ProfilePatchSchema,
  RECORD_SESSION_MAX_BYTES,
  RecordSessionSchema,
  RoleplayRequestSchema,
  SpeakingFieldsSchema,
} from "@accent-quest/core/contract";
import type { AuthInfo, Authenticate } from "./auth";
import { clerk } from "./auth";
import { openapiDocument } from "./openapi";
import { COACH_MODEL, CoachError, coachSession } from "@/server/coach";
import { config, features } from "@/server/config";
import { getDb, schema } from "@/server/db";
import { followUp } from "@/server/followups";
import { errorResponse, hasDatabase, noDatabase, readBody, requestTimezone } from "@/server/http";
import { nextQuestion } from "@/server/interviewer";
import {
  completeOnboarding,
  ensureUser,
  loadState,
  recordSession,
  resetProgress,
  saveCoachNotes,
  updateProfile,
} from "@/server/progress-repo";
import { allow, notConfigured, tooMany } from "@/server/rate-limit";
import { nextLine } from "@/server/roleplay";
import { judgeAnswer, MAX_AUDIO_BYTES, transcribeVerbatim } from "@/server/speaking";
import { teamSummary } from "@/server/team";
import { synthesizeChecked } from "@/server/voice";

/*
 * The Accent Quest API: one backend for the website and the iPhone app. Every route lives
 * under /v1; all except /v1/health and /v1/openapi.json need a signed-in learner (a Clerk
 * session token in `Authorization: Bearer …`). Request shapes are the contract in
 * @accent-quest/core/contract. Recordings and transcripts are never stored.
 */

type Env = { Variables: { auth: AuthInfo } };

export interface AppOptions {
  authenticate: Authenticate;
  /** Web origins allowed to call the API from a browser (CORS). Native apps don't need this. */
  origins: string[];
}

const noStore = { "Cache-Control": "no-store" } as const;

export function createApp({ authenticate, origins }: AppOptions) {
  const app = new Hono<Env>();

  app.use(
    "*",
    cors({
      origin: origins,
      allowHeaders: ["Authorization", "Content-Type", "x-timezone"],
      allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      maxAge: 600,
    }),
  );
  app.onError((err, c) => {
    console.error("[api]", err);
    return c.json({ error: "Something went wrong." }, 500);
  });
  app.notFound((c) => c.json({ error: "Not found." }, 404));

  /* ---------- public ---------- */

  app.get(`/${API_VERSION}/health`, (c) => c.json({ ok: true, version: API_VERSION, database: hasDatabase() }));
  app.get(`/${API_VERSION}/openapi.json`, (c) => c.json(openapiDocument()));

  /* ---------- signed in ---------- */

  const v1 = new Hono<Env>();
  v1.use("*", async (c, next) => {
    const auth = await authenticate(c.req.raw);
    if (!auth) return c.json({ error: "Please sign in." }, 401);
    c.set("auth", auth);
    await next();
  });

  /** Which AI features are switched on (keys present). Never the keys themselves. */
  v1.get("/features", (c) => c.json(features(), 200, noStore));

  /** The learner's full state. Creates their row on first visit. */
  v1.get("/me", async (c) => {
    if (!hasDatabase()) return noDatabase();
    const { userId } = c.get("auth");
    try {
      let loaded = await loadState(userId);
      if (!loaded) {
        const user = await clerk().users.getUser(userId).catch(() => null);
        await ensureUser(userId, { email: user?.primaryEmailAddress?.emailAddress ?? null, name: user?.firstName ?? "" });
        loaded = await loadState(userId);
      }
      return c.json(loaded!.state, 200, noStore);
    } catch (err) {
      return errorResponse(err, "me");
    }
  });

  v1.patch("/me", async (c) => {
    if (!hasDatabase()) return noDatabase();
    const { userId } = c.get("auth");
    const body = await readBody(c.req.raw, ProfilePatchSchema, 2_000);
    if (!body.ok) return body.response;
    try {
      await updateProfile(userId, { ...body.data, timezone: requestTimezone(c.req.raw) });
      return c.json((await loadState(userId))!.state, 200, noStore);
    } catch (err) {
      return errorResponse(err, "me:patch");
    }
  });

  v1.post("/me/onboarding", async (c) => {
    if (!hasDatabase()) return noDatabase();
    const { userId } = c.get("auth");
    const body = await readBody(c.req.raw, OnboardingSchema, 2_000);
    if (!body.ok) return body.response;
    try {
      await completeOnboarding(userId, { ...body.data, timezone: requestTimezone(c.req.raw) });
      return c.json((await loadState(userId))!.state, 200, noStore);
    } catch (err) {
      return errorResponse(err, "onboarding");
    }
  });

  /** Erase all progress (keeps the profile). */
  v1.delete("/me/progress", async (c) => {
    if (!hasDatabase()) return noDatabase();
    const { userId } = c.get("auth");
    try {
      await resetProgress(userId);
      return c.json((await loadState(userId))!.state, 200, noStore);
    } catch (err) {
      return errorResponse(err, "reset");
    }
  });

  /** Save a finished session. The server computes score, XP, streak, graduation and plan changes. */
  v1.post("/sessions", async (c) => {
    if (!hasDatabase()) return noDatabase();
    const { userId } = c.get("auth");
    if (!allow(`sessions:${userId}`, 20)) return tooMany();
    const body = await readBody(c.req.raw, RecordSessionSchema, RECORD_SESSION_MAX_BYTES);
    if (!body.ok) return body.response;
    try {
      const { state, outcome, effects } = await recordSession(userId, body.data, requestTimezone(c.req.raw));
      // Fresh practice sentences, new tips and check-up summaries: after the learner has their result.
      void followUp(userId, state, effects).catch((err) => console.warn("[follow-up]", err));
      return c.json({ state, outcome }, 200, noStore);
    } catch (err) {
      return errorResponse(err, "sessions");
    }
  });

  /** The AI coach's notes on a finished accent session (text and scores only). */
  v1.post("/coach", async (c) => {
    const { userId } = c.get("auth");
    if (!features().coach) return notConfigured("AI coach");
    if (!allow(`coach:${userId}`, 8)) return tooMany();
    const body = await readBody(c.req.raw, CoachRequestSchema, 16_000);
    if (!body.ok) return body.response;
    try {
      const notes = await coachSession(body.data);
      // Keep a record of the advice with the session it reviewed.
      if (body.data.sessionId && hasDatabase()) {
        await saveCoachNotes(userId, body.data.sessionId, notes, COACH_MODEL).catch((e) => console.error("[coach:save]", e));
      }
      return c.json(notes, 200, noStore);
    } catch (err) {
      if (err instanceof CoachError) return Response.json({ error: err.message }, { status: err.status });
      console.error("[coach]", err);
      return c.json({ error: "Coach unavailable" }, 502);
    }
  });

  const learnerInfo = async (userId: string) => {
    const [user] = await getDb()
      .select({ englishGoal: schema.users.englishGoal, field: schema.users.field })
      .from(schema.users)
      .where(eq(schema.users.id, userId));
    return user ?? { englishGoal: null, field: null };
  };

  /** The check-up's AI interviewer: one follow-up question from what the learner said (text only). */
  v1.post("/interview", async (c) => {
    const { userId } = c.get("auth");
    if (!features().coach) return notConfigured("AI interviewer");
    if (!allow(`interview:${userId}`, 10)) return tooMany();
    const body = await readBody(c.req.raw, InterviewRequestSchema, 8_000);
    if (!body.ok) return body.response;
    try {
      return c.json({ question: await nextQuestion(body.data.turns, await learnerInfo(userId)) }, 200, noStore);
    } catch (err) {
      console.warn("[interview]", (err as Error).message);
      return c.json({ error: "The interviewer is unavailable." }, 502);
    }
  });

  /** The role-play character's next line. */
  v1.post("/roleplay", async (c) => {
    const { userId } = c.get("auth");
    if (!features().coach) return notConfigured("Role-play");
    if (!allow(`roleplay:${userId}`, 20)) return tooMany();
    const body = await readBody(c.req.raw, RoleplayRequestSchema, 12_000);
    if (!body.ok) return body.response;
    try {
      const line = await nextLine(body.data.scenario, body.data.turns, await learnerInfo(userId));
      return c.json({ question: line }, 200, noStore);
    } catch (err) {
      console.warn("[roleplay]", (err as Error).message);
      return c.json({ error: "The role-play partner is unavailable." }, 502);
    }
  });

  /**
   * Clear & Confident: one spoken answer in (multipart: `audio` file + fields), the
   * word-for-word transcript and Claude's structure labels out. Both run at once; either
   * may be null. Neither the recording nor the transcript is stored.
   */
  v1.post("/speaking", async (c) => {
    const { userId } = c.get("auth");
    if (!allow(`speaking:${userId}`, 12)) return tooMany();
    if (Number(c.req.header("content-length") ?? 0) > MAX_AUDIO_BYTES + 20_000) return c.json({ error: "Recording too large" }, 413);
    let form: FormData;
    try {
      form = await c.req.raw.formData();
    } catch {
      return c.json({ error: "Invalid request" }, 400);
    }
    const parsed = SpeakingFieldsSchema.safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string")));
    if (!parsed.success) return c.json({ error: "Invalid request" }, 400);
    const { kind, prompt, fallback, seconds, limit } = parsed.data;
    const audio = form.get("audio");
    const on = features();

    const transcribe = async (): Promise<string | null> => {
      if (!on.voice || !(audio instanceof Blob) || audio.size === 0 || audio.size > MAX_AUDIO_BYTES) return null;
      try {
        return await transcribeVerbatim(audio);
      } catch (err) {
        console.warn("[speaking] transcription failed:", (err as Error).message);
        return null;
      }
    };
    const judge = async () => {
      const text = fallback ?? "";
      if (kind !== "answer" || !on.coach || !prompt || text.split(/\s+/).filter(Boolean).length < 5) return null;
      try {
        const role = hasDatabase()
          ? ((await getDb().select({ role: schema.users.role }).from(schema.users).where(eq(schema.users.id, userId)))[0]?.role ?? null)
          : null;
        return await judgeAnswer({ prompt, transcript: text, seconds, limit: limit ?? 60, role });
      } catch (err) {
        console.warn("[speaking] judge failed:", (err as Error).message);
        return null;
      }
    };
    const [transcript, labels] = await Promise.all([transcribe(), judge()]);
    return c.json({ transcript, judge: labels }, 200, noStore);
  });

  /**
   * A short-lived Azure Speech token so the device can run pronunciation scoring directly
   * against Azure (the key stays here). Tokens last 10 minutes; one is reused for 9.
   */
  let speechToken: { token: string; region: string; expiresAt: number } | null = null;
  v1.post("/speech/token", async (c) => {
    const { userId } = c.get("auth");
    if (!features().scoring) return notConfigured("Pronunciation scoring");
    if (!allow(`token:${userId}`, 20)) return tooMany();
    const now = Date.now();
    if (!speechToken || speechToken.expiresAt - now < 60_000) {
      const region = config.azureRegion()!;
      const res = await fetch(`https://${region}.api.cognitive.microsoft.com/sts/v1.0/issueToken`, {
        method: "POST",
        headers: { "Ocp-Apim-Subscription-Key": config.azureKey()! },
      });
      if (!res.ok) {
        console.error("[speech-token] Azure returned", res.status);
        return c.json({ error: res.status === 401 ? "Azure Speech key or region is wrong." : "Azure Speech is unavailable." }, 502);
      }
      speechToken = { token: await res.text(), region, expiresAt: now + 9 * 60_000 };
    }
    return c.json(speechToken, 200, noStore);
  });

  /** Natural-voice audio for text that isn't pre-generated (lesson audio is static files on the website). */
  const ttsCache = new Map<string, Uint8Array>();
  v1.get("/tts", async (c) => {
    const { userId } = c.get("auth");
    if (!features().voice) return notConfigured("Natural voice");
    const text = (c.req.query("text") ?? "").trim();
    if (!text || text.length > MAX_TTS_CHARS) return c.json({ error: `text must be 1-${MAX_TTS_CHARS} characters` }, 400);
    let audio = ttsCache.get(text);
    if (!audio) {
      if (!allow(`tts:${userId}`, 30)) return tooMany();
      try {
        audio = new Uint8Array(await synthesizeChecked(text));
      } catch (err) {
        console.error("[tts]", err);
        return c.json({ error: "Voice service unavailable" }, 502);
      }
      if (ttsCache.size >= 300) ttsCache.delete(ttsCache.keys().next().value!);
      ttsCache.set(text, audio);
    }
    return new Response(audio as Uint8Array<ArrayBuffer>, {
      // Same text always produces the same clip, so clients can keep it.
      headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=604800" },
    });
  });

  /** Company dashboard: organization admins only, sharing members only. */
  v1.get("/team", async (c) => {
    const { orgId, orgRole } = c.get("auth");
    if (!orgId) return c.json({ error: "Choose your company workspace first." }, 400);
    if (orgRole !== "org:admin") return c.json({ error: "Only workspace admins can see the team dashboard." }, 403);
    if (!hasDatabase()) return noDatabase();
    try {
      return c.json(await teamSummary(orgId), 200, noStore);
    } catch (err) {
      console.error("[team]", err);
      return c.json({ error: "Couldn't load the team dashboard." }, 500);
    }
  });

  app.route(`/${API_VERSION}`, v1);
  return app;
}
