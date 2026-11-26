import { API_VERSION, MAX_TTS_CHARS, SPEECH_MAX_SECONDS, SPEECH_SAMPLE_RATE } from "@accent-quest/core/contract";
import { TUTOR } from "@accent-quest/core/tutor";
import schemas from "./generated/api-schemas.json";

/*
 * OpenAPI 3.1 description of the API (GET /v1/openapi.json), for generating the iPhone
 * app's Swift client (Apple's swift-openapi-generator).
 *
 * Every schema comes from src/generated/api-schemas.json, built by `npm run schemas` from
 * the same TypeScript types and zod schemas the server uses, so it can't drift (`npm test`
 * fails if the file is stale; `npm run smoke` checks real responses against it).
 *
 * Live speech scoring is a WebSocket, which OpenAPI can't describe as a conversation: its
 * path documents the handshake, and its messages are SpeechClientMessage / SpeechServerMessage.
 *
 * Published for Swift: swift-openapi-generator skips `anyOf: [X, {type: "null"}]`, so
 * nullable values are rewritten into forms it supports (see swiftNullables). The exact
 * schemas stay in api-schemas.json, which the tests check real responses against.
 */

type Json = Record<string, unknown>;

const isNull = (m: unknown) => !!m && typeof m === "object" && (m as Json).type === "null" && Object.keys(m as Json).length === 1;

/** Named schemas that are themselves `X | null` (CheckupDue): published as X, nullable where used. */
const nullableNames = new Set<string>();

/**
 * `X | null` written as anyOf → a form Swift's generator understands:
 *  - plain values: `type: [X, "null"]` (exact),
 *  - references (objects, enums): the reference alone, and the property becomes optional
 *    (Swift decodes JSON null as nil); the description says it may be null.
 */
function swiftNullables(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(swiftNullables);
  if (!node || typeof node !== "object") return node;
  const out: Json = {};
  for (const [k, v] of Object.entries(node as Json)) out[k] = swiftNullables(v);
  const props = out.properties as Record<string, Json> | undefined;
  if (props) {
    const nullable: string[] = [];
    for (const [name, prop] of Object.entries(props)) {
      const target = typeof prop.$ref === "string" ? prop.$ref.split("/").pop()! : null;
      if (target && nullableNames.has(target)) {
        props[name] = { ...prop, description: `${(prop.description as string | undefined) ?? ""}${prop.description ? " " : ""}May be null.` };
        nullable.push(name);
        continue;
      }
      const members = (prop.anyOf ?? prop.oneOf) as Json[] | undefined;
      if (!members?.some(isNull)) continue;
      const rest = members.filter((m) => !isNull(m));
      const { anyOf: _a, oneOf: _o, ...meta } = prop;
      void _a;
      void _o;
      if (rest.length === 1 && typeof rest[0].type === "string" && !rest[0].$ref) {
        props[name] = { ...meta, ...rest[0], type: [rest[0].type, "null"] };
      } else {
        const note = `${(meta.description as string | undefined) ?? ""}${meta.description ? " " : ""}May be null.`;
        props[name] = rest.length === 1 ? { ...meta, ...rest[0], description: note } : { ...meta, anyOf: rest, description: note };
        nullable.push(name);
      }
    }
    if (nullable.length && Array.isArray(out.required)) out.required = (out.required as string[]).filter((r) => !nullable.includes(r));
  }
  return out;
}

function publishSchemas(all: Record<string, Json>): Json {
  const roots: Record<string, Json> = {};
  for (const [name, schema] of Object.entries(all)) {
    const members = (schema.anyOf ?? schema.oneOf) as Json[] | undefined;
    const rest = members?.filter((m) => !isNull(m));
    if (members && rest && rest.length === 1 && rest.length < members.length) {
      const { anyOf: _a, oneOf: _o, ...meta } = schema;
      void _a;
      void _o;
      roots[name] = { ...meta, ...rest[0] };
      nullableNames.add(name);
    } else roots[name] = schema;
  }
  return swiftNullables(roots) as Json;
}

const published = publishSchemas(schemas as Record<string, Json>);

const ref = (name: keyof typeof schemas) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: Json, description = "OK") => ({ description, content: { "application/json": { schema } } });
const body = (name: keyof typeof schemas) => ({ required: true, content: { "application/json": { schema: ref(name) } } });

const ERROR = ref("ApiError");
const errors = {
  "400": json(ERROR, "Invalid request"),
  "401": json(ERROR, "Not signed in"),
  "429": json(ERROR, "Too many requests"),
  "503": json(ERROR, "Feature or database not configured"),
};
const needsProfile = { "409": json(ERROR, "Onboarding isn't finished") };

export function openapiDocument(): Json {
  const signedIn = [{ clerkSession: [] }];
  // operationId: the method name in generated clients (Swift: `client.buildLesson(…)`).
  const op = (operationId: string, summary: string, ok: Json, extra: Json = {}, more: Json = {}): Json => ({
    operationId,
    summary,
    security: signedIn,
    ...extra,
    responses: { ...errors, ...more, "200": ok },
  });
  const pub = (operationId: string, summary: string, ok: Json): Json => ({ operationId, summary, responses: { "200": ok } });
  const idParam = { name: "id", in: "path", required: true, schema: { type: "string" } };

  return {
    openapi: "3.1.0",
    info: {
      title: "Accent Quest API",
      version: API_VERSION,
      description:
        "One backend for the website and the iPhone app. Send the learner's Clerk session token as `Authorization: Bearer <token>`. " +
        "Optional header `x-timezone` (IANA name) makes streaks and \"today\" follow the learner's midnight. " +
        "Lessons and screens are built on the server, so a client only displays them. Recordings and transcripts are never stored.",
    },
    servers: [{ url: `/${API_VERSION}` }],
    components: {
      securitySchemes: { clerkSession: { type: "http", scheme: "bearer", bearerFormat: "Clerk session JWT" } },
      schemas: published,
    },
    paths: {
      "/health": { get: pub("health", "Health check (no sign-in)", json(ref("Health"))) },
      "/options": { get: pub("getOptions", "Onboarding and settings choices (no sign-in)", json(ref("Options"))) },
      "/audio": {
        get: pub("getAudioClips", "Pre-generated model voice clips: text → clip URL (no sign-in). Other text: GET /tts.", json(ref("AudioClips"))),
      },
      "/features": { get: op("getFeatures", "Which AI features are switched on", json(ref("Features"))) },

      "/me": {
        get: op("getMe", "The learner's full state (created on first visit)", json(ref("AppState"))),
        patch: op("updateMe", "Update profile and settings", json(ref("AppState")), { requestBody: body("ProfilePatch") }),
        delete: op("deleteAccount", "Delete the account and everything saved for it (can't be undone)", json(ref("AccountDeleted"))),
      },
      "/me/onboarding": { post: op("completeOnboarding", "Finish onboarding", json(ref("AppState")), { requestBody: body("OnboardingRequest") }) },
      "/me/progress": { delete: op("resetProgress", "Erase all progress (keeps the profile)", json(ref("AppState"))) },

      "/home": { get: op("getHome", "Home screen: courses, level path, daily quests, streak, suggestions", json(ref("HomeView")), {}, needsProfile) },
      "/levels/{id}": {
        get: op(
          "getLevel",
          "One level: what it teaches, mastery checklist, sessions",
          json(ref("LevelView")),
          { parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }] },
          { ...needsProfile, "404": json(ERROR, "No such level") },
        ),
      },
      "/progress": { get: op("getProgress", "Progress screen: stats, courses, skills, scores, activity, badges", json(ref("ProgressView")), {}, needsProfile) },
      "/plan": { get: op("getPlan", "Accent plan: focus sounds, every sound area, course order, plan changes", json(ref("PlanView")), {}, needsProfile) },
      "/report/weekly": { get: op("getWeeklyReport", "The weekly report", json(ref("WeeklyReport")), {}, needsProfile) },
      "/roleplays": { get: op("getRoleplays", "Role-plays for each course, best fit first", json(ref("RoleplayList")), {}, needsProfile) },
      "/practice": { get: op("getPractice", "Every way to practise besides the level path: recommended now, then by course", json(ref("PracticeView")), {}, needsProfile) },

      "/lessons": {
        post: op(
          "buildLesson",
          "Build a lesson. Play its items, score spoken ones on /speech/stream, then POST /sessions with `record` and the results.",
          json(ref("Lesson")),
          { requestBody: body("LessonRequest") },
          { "409": json(ref("LessonBlocked"), "The lesson can't start (locked level, exam not unlocked yet…) or onboarding isn't finished") },
        ),
      },
      "/lessons/adapt": {
        post: op("adaptLesson", "Check-ups: the next items, chosen from the answers so far", json(ref("AdaptedItems")), { requestBody: body("LessonAdapt") }, needsProfile),
      },
      "/sessions": {
        post: op(
          "saveSession",
          "Save a finished lesson; the server computes score, XP, streak, graduation and plan changes",
          json(ref("SessionSaved")),
          { requestBody: body("RecordSession") },
        ),
      },

      "/coach": {
        post: op("getCoachNotes", "AI coach notes for a finished accent session", json(ref("CoachNotes")), { requestBody: body("CoachRequest") }, {
          "502": json(ERROR, "Coach unavailable"),
        }),
      },
      "/interview": { post: op("nextInterviewQuestion", "Check-up interviewer: the next question", json(ref("NextLine")), { requestBody: body("InterviewRequest") }) },
      "/roleplay": { post: op("nextRoleplayLine", "Role-play: the character's next line", json(ref("NextLine")), { requestBody: body("RoleplayRequest") }) },

      "/speech/stream": {
        get: {
          operationId: "openSpeechStream",
          summary: "Live speech scoring (WebSocket)",
          description:
            "Open as a WebSocket, one per recorded attempt. Send `SpeechStart` (JSON, with the session token), then the microphone audio as binary " +
            `messages (${SPEECH_SAMPLE_RATE / 1000} kHz, 16-bit signed little-endian, mono PCM), then \`{"type":"stop"}\`. The server sends ` +
            "`SpeechServerMessage`s: `ready`, `interim`, `processing`, then one `result` or `error`, and closes. " +
            `It listens at most ${SPEECH_MAX_SECONDS.scripted} s for a word or sentence and ${SPEECH_MAX_SECONDS.free} s for free speech. ` +
            "Full protocol: docs/SPEECH_STREAM.md.",
          responses: {
            "101": { description: "Switching to the WebSocket protocol" },
            "403": json(ERROR, "A web page from another site"),
            "426": json(ERROR, "Not a WebSocket request"),
          },
        },
      },
      "/tutor": { get: op("getTutor", "Tutor tab: today's planned call, level, skills, courses, topics, recent calls", json(ref("TutorHomeView")), {}, needsProfile) },
      "/tutor/calls": { get: op("getTutorCalls", "Every tutor call, newest first", json(ref("CallList")), {}, needsProfile) },
      "/tutor/calls/{id}": {
        get: op("getTutorCall", "One call's report (status `processing` while it's being written)", json(ref("CallReport")), { parameters: [idParam] }, {
          ...needsProfile,
          "404": json(ERROR, "No such call"),
        }),
        delete: op("deleteTutorCall", "Delete a call and its report", json(ref("Deleted")), { parameters: [idParam] }, { "404": json(ERROR, "No such call") }),
      },
      "/tutor/phrases": { get: op("getTutorPhrases", "Saved phrases: due for review, and all", json(ref("PhraseList")), {}, needsProfile) },
      "/tutor/phrases/{id}/review": {
        post: op("reviewTutorPhrase", "Record how clearly a saved phrase was said; schedules the next review", json(ref("PhraseView")), {
          parameters: [idParam],
          requestBody: body("PhraseReview"),
        }, { ...needsProfile, "404": json(ERROR, "No such phrase") }),
      },
      "/tutor/phrases/{id}": {
        delete: op("deleteTutorPhrase", "Delete a saved phrase", json(ref("Deleted")), { parameters: [idParam] }, { "404": json(ERROR, "No such phrase") }),
      },
      "/tutor/memory": { get: op("getTutorMemory", "What the tutor remembers, and the goal", json(ref("TutorMemoryView")), {}, needsProfile) },
      "/tutor/memory/notes/{id}": {
        delete: op("forgetTutorNote", "Forget one note (`all`: every note)", json(ref("TutorMemoryView")), { parameters: [idParam] }, needsProfile),
      },
      "/tutor/goal": { put: op("setTutorGoal", "Set what the learner is practising for (empty text clears it)", json(ref("TutorMemoryView")), { requestBody: body("TutorGoal") }, needsProfile) },
      "/tutor/settings": {
        put: op("setTutorSettings", "How calls go: corrections style, tutor pace, live feedback (fields left out stay as they are)", json(ref("TutorSettings")), {
          requestBody: body("TutorSettingsUpdate"),
        }, needsProfile),
      },
      "/tutor/course": { post: op("setTutorCourse", "Follow a tutor course (empty: stop following)", json(ref("TutorMemoryView")), { requestBody: body("TutorCourse") }, needsProfile) },
      "/tutor/call": {
        get: {
          operationId: "openTutorCall",
          summary: "A live call with the AI tutor (WebSocket)",
          description:
            "Open as a WebSocket, one per call. Send `TutorStart` (JSON, with the session token and topic), then stream the microphone the whole call as binary " +
            `messages (${SPEECH_SAMPLE_RATE / 1000} kHz, 16-bit signed little-endian, mono PCM). Other client messages: \`TutorClientMessage\` (hint, played, interrupt, end). ` +
            "The server sends `TutorServerMessage`s, and the tutor's voice as binary messages: a 4-byte little-endian line id, then " +
            `${TUTOR.voiceSampleRate / 1000} kHz 16-bit mono PCM. Full protocol: docs/TUTOR_CALL.md.`,
          responses: {
            "101": { description: "Switching to the WebSocket protocol" },
            "403": json(ERROR, "A web page from another site"),
            "426": json(ERROR, "Not a WebSocket request"),
          },
        },
      },
      "/tts": {
        get: {
          operationId: "speak",
          summary: "Natural-voice audio for a short text (lesson texts have pre-made clips: GET /audio)",
          security: signedIn,
          parameters: [{ name: "text", in: "query", required: true, schema: { type: "string", maxLength: MAX_TTS_CHARS } }],
          responses: { ...errors, "200": { description: "MP3 audio", content: { "audio/mpeg": { schema: { type: "string", format: "binary" } } } } },
        },
      },
      "/team": {
        get: op("getTeam", "Company dashboard (workspace admins only)", json(ref("TeamSummary")), {}, { "403": json(ERROR, "Not a workspace admin") }),
      },
    },
  };
}
