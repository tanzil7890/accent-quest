/*
 * Every shape the API returns, in one place. `npm run schemas` (apps/api) turns these
 * TypeScript types into JSON Schemas for the OpenAPI description, so the iPhone app's
 * generated Swift models always match what the server sends. Add a type here when a route
 * starts returning it.
 */

import type { AppState } from "./types";
import type { SessionOutcome } from "./progress";
import type { LessonItem } from "./lessons";

export type { AppState, SessionRecord } from "./types";
export type { SessionOutcome } from "./progress";
export type { CoachNotes } from "./coach-types";
export type { TeamSummary } from "./team";
export type { WeeklyReport } from "./report";
export type { SpeechScore } from "./scoring";
export type { ApiError, Features, NextLine, SpeechServerMessage, SpokenAnswer } from "./contract";
export type { Lesson, LessonBlocked, LessonItem } from "./lessons";
export type { HomeView, LevelView, Options, PlanView, PracticeView, ProgressView, RoleplayList } from "./views";
export type { TurnFeedback, TutorServerMessage } from "./contract";
export type { CallList, CallReport, Deleted, PhraseList, PhraseView, TutorHomeView, TutorMemoryView } from "./tutor-views";
export type { TutorSettings } from "./tutor";

/** POST /v1/sessions. */
export interface SessionSaved {
  state: AppState;
  outcome: SessionOutcome;
}

/** POST /v1/lessons/adapt. */
export interface AdaptedItems {
  items: LessonItem[];
}

/** GET /v1/audio: pre-generated model voice clips. */
export interface AudioClips {
  /** Where the clips are served (the website). Clip URL = base + path. */
  base: string;
  /** Playback rate for "slow" (pitch preserved). */
  slowRate: number;
  /** Text → path ("/audio/….mp3"). Texts not listed are read by GET /v1/tts. */
  clips: Record<string, string>;
}

/** DELETE /v1/me: the account and everything saved for it are gone. */
export interface AccountDeleted {
  deleted: true;
}

/** Health check (GET /v1/health). */
export interface Health {
  ok: boolean;
  version: string;
  database: boolean;
}

/** The types the OpenAPI description includes (components.schemas). */
export const API_TYPES = [
  "AppState",
  "SessionSaved",
  "SessionOutcome",
  "CoachNotes",
  "TeamSummary",
  "WeeklyReport",
  "SpeechScore",
  "SpokenAnswer",
  "SpeechServerMessage",
  "Features",
  "ApiError",
  "NextLine",
  "Lesson",
  "LessonBlocked",
  "AdaptedItems",
  "HomeView",
  "LevelView",
  "ProgressView",
  "PlanView",
  "RoleplayList",
  "PracticeView",
  "Options",
  "AudioClips",
  "AccountDeleted",
  "Health",
  "TutorHomeView",
  "CallList",
  "CallReport",
  "PhraseList",
  "PhraseView",
  "TutorMemoryView",
  "Deleted",
  "TurnFeedback",
  "TutorServerMessage",
  "TutorSettings",
] as const;
