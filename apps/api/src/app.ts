import { eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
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
  LessonAdaptSchema,
  LessonRequestSchema,
  RoleplayRequestSchema,
  SPEECH_STREAM_PATH,
} from "@accent-quest/core/contract";
import { allClips, SLOW_RATE } from "@accent-quest/core/audio";
import { adaptLesson, buildLesson } from "@accent-quest/core/lessons";
import { buildWeeklyReport } from "@accent-quest/core/report";
import type { AppState } from "@accent-quest/core/types";
import { homeView, levelView, options, planView, progressView, roleplayList } from "@accent-quest/core/views";
import { upgradeWebSocket } from "@hono/node-server";
import type { AuthInfo, Authenticate } from "./auth";
import { clerk } from "./auth";
import { openapiDocument } from "./openapi";
import { COACH_MODEL, CoachError, coachSession } from "@/server/coach";
import { features } from "@/server/config";
import { getDb, schema } from "@/server/db";
import { followUp } from "@/server/followups";
import { errorResponse, hasDatabase, noDatabase, readBody, requestTimezone } from "@/server/http";
import { nextQuestion } from "@/server/interviewer";
import {
  completeOnboarding,
  ensureUser,
  loadState,
  localDay,
  recordSession,
  resetProgress,
  saveCoachNotes,
  updateProfile,
} from "@/server/progress-repo";
import { allow, notConfigured, tooMany } from "@/server/rate-limit";
import { nextLine } from "@/server/roleplay";
import { judgeAnswer, transcribeVerbatim } from "@/server/speaking";
import { startAzureRecognition } from "@/speech/azure";
import { SpeechSession, type SpeechDeps } from "@/speech/session";
import { teamSummary } from "@/server/team";
import { synthesizeChecked } from "@/server/voice";

/*
 * The Accent Quest API: one backend for the website and the iPhone app. Every route lives
 * under /v1; all except /v1/health and /v1/openapi.json need a signed-in learner (a Clerk
 * session token in `Authorization: Bearer …`, or in the first message on the speech
 * stream). Request shapes are the contract in @accent-quest/core/contract. Recordings and
 * transcripts are never stored.
 */

type Env = { Variables: { auth: AuthInfo } };

export interface AppOptions {
  authenticate: Authenticate;
  /** Web origins allowed to call the API from a browser (CORS). Native apps don't need this. */
  origins: string[];
  /** Replace parts of live speech scoring (tests). */
  speech?: Partial<SpeechDeps>;
  /** Where the pre-generated voice clips are served (default: the first web origin). */
  audioBase?: string;
  /** Deletes the learner's sign-in (default: their Clerk user). Replaced in tests. */
  deleteSignIn?: (userId: string) => Promise<void>;
}

/** Delete the Clerk user; one that's already gone is fine. */
async function deleteClerkUser(userId: string) {
  try {
    await clerk().users.deleteUser(userId);
  } catch (err) {
    if ((err as { status?: number }).status !== 404) throw err;
  }
}

const noStore = { "Cache-Control": "no-store" } as const;

export function createApp({ authenticate, origins, speech, audioBase, deleteSignIn = deleteClerkUser }: AppOptions) {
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

  /** Onboarding and settings choices (static, so they can be shown before sign-in). */
  app.get(`/${API_VERSION}/options`, (c) => c.json(options(), 200, { "Cache-Control": "public, max-age=3600" }));

  /** The pre-generated model voice: text → clip on the website (anything else: /v1/tts). */
  const clips = { base: (audioBase ?? origins[0] ?? "").replace(/\/+$/, ""), slowRate: SLOW_RATE, clips: allClips() };
  app.get(`/${API_VERSION}/audio`, (c) => c.json(clips, 200, { "Cache-Control": "public, max-age=3600" }));

  /**
   * Live speech scoring: one WebSocket per recorded attempt (protocol in
   * docs/SPEECH_STREAM.md). Browsers can't put a token in a WebSocket's headers, so the
   * sign-in check happens on the first message instead of in the middleware below.
   */
  const speechDeps: SpeechDeps = {
    authenticate,
    recognize: startAzureRecognition,
    features,
    allow,
    transcribe: transcribeVerbatim,
    judge: judgeAnswer,
    roleOf: async (userId) =>
      hasDatabase()
        ? ((await getDb().select({ role: schema.users.role }).from(schema.users).where(eq(schema.users.id, userId)))[0]?.role ?? null)
        : null,
    ...speech,
  };
  app.get(
    SPEECH_STREAM_PATH,
    async (c, next) => {
      // A web page may only open the stream from our own website (native apps send no Origin).
      const origin = c.req.header("origin");
      if (origin && !origins.includes(origin)) return c.json({ error: "Origin not allowed." }, 403);
      await next();
    },
    upgradeWebSocket(() => {
      let session: SpeechSession | null = null;
      return {
        onOpen(_event, ws) {
          session = new SpeechSession(
            (msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg)),
            () => ws.close(1000),
            speechDeps,
          );
        },
        onMessage(event, _ws) {
          if (typeof event.data === "string") session?.text(event.data);
          else if (event.data instanceof ArrayBuffer) session?.binary(event.data);
        },
        onClose() {
          session?.disconnected();
        },
        onError() {
          session?.disconnected();
        },
      };
    }),
    (c) => c.json({ error: "Open this address as a WebSocket." }, 426),
  );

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

  /**
   * Delete the account: every saved row (profile, progress, check-ups, coach notes), then the
   * sign-in itself. Can't be undone. (App Store rule: apps that create accounts must offer this.)
   */
  v1.delete("/me", async (c) => {
    if (!hasDatabase()) return noDatabase();
    const { userId } = c.get("auth");
    if (!allow(`delete:${userId}`, 3)) return tooMany();
    try {
      await getDb().delete(schema.users).where(eq(schema.users.id, userId));
      await deleteSignIn(userId);
      return c.json({ deleted: true }, 200, noStore);
    } catch (err) {
      console.error("[delete-account]", err);
      return c.json({ error: "Couldn't delete your account. Please try again." }, 500);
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

  /* ---------- lessons and screens, built on the server (the iPhone app shows them as they are) ---------- */

  type At = { today: string; now: Date };
  /** Load the learner, work out their local day, and build one screen. */
  const screen =
    (build: (state: AppState, at: At, c: Context<Env>) => unknown) =>
    async (c: Context<Env>) => {
      if (!hasDatabase()) return noDatabase();
      try {
        const loaded = await loadState(c.get("auth").userId);
        if (!loaded?.state.profile) return c.json({ error: "Finish setting up your profile first." }, 409);
        const now = new Date();
        const today = localDay(requestTimezone(c.req.raw) ?? loaded.user.timezone, now);
        const body = build(loaded.state, { today, now }, c);
        return body === null ? c.json({ error: "Not found." }, 404) : c.json(body as object, 200, noStore);
      } catch (err) {
        return errorResponse(err, "screen");
      }
    };

  v1.get("/home", screen((state, at) => homeView(state, at)));
  v1.get("/levels/:id", screen((state, _at, c) => levelView(state, c.req.param("id") ?? "")));
  v1.get("/progress", screen((state, at) => progressView(state, at.today)));
  v1.get("/plan", screen((state, at) => planView(state, at.now)));
  v1.get("/report/weekly", screen((state, at) => buildWeeklyReport(state, at.now)));
  v1.get("/roleplays", screen((state) => roleplayList(state)));

  /**
   * Build a lesson (practice, exam, review, booster, story, role-play or check-up). 409 with
   * the reason when it can't start (locked level, exam not unlocked yet…).
   */
  v1.post("/lessons", async (c) => {
    if (!hasDatabase()) return noDatabase();
    const { userId } = c.get("auth");
    if (!allow(`lessons:${userId}`, 60)) return tooMany();
    const body = await readBody(c.req.raw, LessonRequestSchema, 2_000);
    if (!body.ok) return body.response;
    try {
      const loaded = await loadState(userId);
      if (!loaded?.state.profile) return c.json({ error: "Finish setting up your profile first." }, 409);
      const out = buildLesson(loaded.state, body.data, { canScore: features().scoring });
      return "blocked" in out ? c.json(out.blocked, 409) : c.json(out.lesson, 200, noStore);
    } catch (err) {
      return errorResponse(err, "lessons");
    }
  });

  /** Check-ups: the next items, chosen from the answers so far. */
  v1.post("/lessons/adapt", async (c) => {
    if (!hasDatabase()) return noDatabase();
    const { userId } = c.get("auth");
    if (!allow(`lessons:${userId}`, 60)) return tooMany();
    const body = await readBody(c.req.raw, LessonAdaptSchema, RECORD_SESSION_MAX_BYTES);
    if (!body.ok) return body.response;
    try {
      const loaded = await loadState(userId);
      if (!loaded?.state.profile) return c.json({ error: "Finish setting up your profile first." }, 409);
      return c.json({ items: adaptLesson(loaded.state, body.data.results) }, 200, noStore);
    } catch (err) {
      return errorResponse(err, "adapt");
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
