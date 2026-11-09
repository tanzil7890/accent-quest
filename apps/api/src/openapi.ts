import { z } from "zod";
import {
  API_VERSION,
  CoachRequestSchema,
  InterviewRequestSchema,
  OnboardingSchema,
  ProfilePatchSchema,
  RecordSessionSchema,
  RoleplayRequestSchema,
  SpeakingFieldsSchema,
} from "@accent-quest/core/contract";

/*
 * OpenAPI 3.1 description of the API, generated from the same schemas the server validates
 * with, so it can't drift. Served at GET /v1/openapi.json; Apple's swift-openapi-generator
 * turns it into a typed Swift client for the iPhone app.
 *
 * Request bodies are complete. Large responses (the learner's full state) are described by
 * their top-level fields for now; their full schemas come with the iPhone app work, when the
 * backend also starts returning ready-made lesson and progress views.
 */

type Json = Record<string, unknown>;

const schemaOf = (s: z.ZodType): Json => z.toJSONSchema(s, { io: "input", unrepresentable: "any" }) as Json;

const ERROR: Json = { type: "object", properties: { error: { type: "string" } }, required: ["error"] };
const FREE_OBJECT = (description: string): Json => ({ type: "object", description, additionalProperties: true });
const APP_STATE = FREE_OBJECT(
  "The learner's full state (AppState in @accent-quest/core/types): profile, xp, streak, levels, sounds, checks, focus, events, content.",
);

const json = (schema: Json, description = "OK") => ({ description, content: { "application/json": { schema } } });
const body = (schema: Json) => ({ required: true, content: { "application/json": { schema } } });
const errors = {
  "400": json(ERROR, "Invalid request"),
  "401": json(ERROR, "Not signed in"),
  "429": json(ERROR, "Too many requests"),
  "503": json(ERROR, "Feature or database not configured"),
};

export function openapiDocument(): Json {
  const signedIn = [{ clerkSession: [] }];
  const op = (summary: string, extra: Json): Json => ({ summary, security: signedIn, responses: { ...errors }, ...extra });
  return {
    openapi: "3.1.0",
    info: {
      title: "Accent Quest API",
      version: API_VERSION,
      description:
        "One backend for the website and the iPhone app. Send the learner's Clerk session token as `Authorization: Bearer <token>`. " +
        "Optional header `x-timezone` (IANA name) makes streaks follow the learner's midnight. Recordings and transcripts are never stored.",
    },
    servers: [{ url: `/${API_VERSION}` }],
    components: {
      securitySchemes: { clerkSession: { type: "http", scheme: "bearer", bearerFormat: "Clerk session JWT" } },
    },
    paths: {
      "/health": { get: { summary: "Health check (no sign-in)", responses: { "200": json({ type: "object" }) } } },
      "/features": {
        get: op("Which AI features are switched on", {
          responses: {
            ...errors,
            "200": json({
              type: "object",
              properties: { voice: { type: "boolean" }, scoring: { type: "boolean" }, coach: { type: "boolean" } },
              required: ["voice", "scoring", "coach"],
            }),
          },
        }),
      },
      "/me": {
        get: op("The learner's full state (created on first visit)", { responses: { ...errors, "200": json(APP_STATE) } }),
        patch: op("Update profile and settings", { requestBody: body(schemaOf(ProfilePatchSchema)), responses: { ...errors, "200": json(APP_STATE) } }),
      },
      "/me/onboarding": {
        post: op("Finish onboarding", { requestBody: body(schemaOf(OnboardingSchema)), responses: { ...errors, "200": json(APP_STATE) } }),
      },
      "/me/progress": { delete: op("Erase all progress (keeps the profile)", { responses: { ...errors, "200": json(APP_STATE) } }) },
      "/sessions": {
        post: op("Save a finished session; the server computes score, XP, streak, graduation and plan changes", {
          requestBody: body(schemaOf(RecordSessionSchema)),
          responses: {
            ...errors,
            "200": json({
              type: "object",
              properties: { state: APP_STATE, outcome: FREE_OBJECT("SessionOutcome: record, xpGained, streak, graduated, events") },
              required: ["state", "outcome"],
            }),
          },
        }),
      },
      "/coach": {
        post: op("AI coach notes for a finished accent session", {
          requestBody: body(schemaOf(CoachRequestSchema)),
          responses: { ...errors, "200": json(FREE_OBJECT("CoachNotes: summary, focus, drills")), "502": json(ERROR, "Coach unavailable") },
        }),
      },
      "/interview": {
        post: op("Check-up interviewer: the next question", {
          requestBody: body(schemaOf(InterviewRequestSchema)),
          responses: { ...errors, "200": json({ type: "object", properties: { question: { type: "string" } }, required: ["question"] }) },
        }),
      },
      "/roleplay": {
        post: op("Role-play: the character's next line", {
          requestBody: body(schemaOf(RoleplayRequestSchema)),
          responses: { ...errors, "200": json({ type: "object", properties: { question: { type: "string" } }, required: ["question"] }) },
        }),
      },
      "/speaking": {
        post: op("Clear & Confident: word-for-word transcript and structure labels for one spoken answer", {
          requestBody: {
            required: true,
            content: {
              "multipart/form-data": {
                schema: {
                  ...schemaOf(SpeakingFieldsSchema),
                  properties: {
                    ...((schemaOf(SpeakingFieldsSchema).properties as Json) ?? {}),
                    audio: { type: "string", format: "binary", description: "The recording (webm, m4a, wav or ogg; max 4 MB)" },
                  },
                },
              },
            },
          },
          responses: {
            ...errors,
            "200": json({
              type: "object",
              properties: { transcript: { type: ["string", "null"] }, judge: { type: ["object", "null"] } },
              required: ["transcript", "judge"],
            }),
          },
        }),
      },
      "/speech/token": {
        post: op("A short-lived Azure Speech token for on-device scoring", {
          responses: {
            ...errors,
            "200": json({
              type: "object",
              properties: { token: { type: "string" }, region: { type: "string" }, expiresAt: { type: "number" } },
              required: ["token", "region", "expiresAt"],
            }),
          },
        }),
      },
      "/tts": {
        get: op("Natural-voice audio for a short text", {
          parameters: [{ name: "text", in: "query", required: true, schema: { type: "string", maxLength: 300 } }],
          responses: { ...errors, "200": { description: "MP3 audio", content: { "audio/mpeg": { schema: { type: "string", format: "binary" } } } } },
        }),
      },
      "/team": {
        get: op("Company dashboard (workspace admins only)", {
          responses: { ...errors, "200": json(FREE_OBJECT("TeamSummary")), "403": json(ERROR, "Not a workspace admin") },
        }),
      },
    },
  };
}
