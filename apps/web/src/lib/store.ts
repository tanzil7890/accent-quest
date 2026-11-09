"use client";

import { useSyncExternalStore } from "react";
import type { AppState, CheckupKind, SessionMode, Track } from "@accent-quest/core/types";
import type { ItemResult, SessionOutcome } from "@accent-quest/core/progress";
import { apiFetch } from "./api";

export { computeXp, liveStreak, sessionsToday, xpToday } from "@accent-quest/core/progress";
export type { ItemResult, SessionOutcome } from "@accent-quest/core/progress";

/*
 * The signed-in learner's progress, loaded from the server (Neon via /api/me) and kept in
 * memory for the page. Every change goes through the API, which computes XP, streaks and
 * graduation from the stored history and returns the new state.
 *
 * useAppState() returns null until the first load finishes (and during server rendering),
 * so pages show a skeleton until then.
 */

let cache: AppState | null = null;
let loadError: string | null = null;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await apiFetch(path, { ...init, headers: { "Content-Type": "application/json", ...init.headers } });
  if (res.status === 401) {
    // Session expired or signed out in another tab: full reload to sign-in clears in-memory state.
    window.location.replace(new URL("/sign-in", window.location.origin));
    throw new Error("Please sign in.");
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}

function load() {
  if (inflight) return inflight;
  loadError = null;
  inflight = api<AppState>("/me")
    .then((state) => {
      cache = state;
    })
    .catch((err: Error) => {
      loadError = err.message;
    })
    .finally(() => {
      inflight = null;
      emit();
    });
  return inflight;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  if (!cache && !inflight && !loadError) void load();
  return () => listeners.delete(cb);
}

const getSnapshot = () => cache;
const getServerSnapshot = () => null;
const getErrorSnapshot = () => loadError;

export function useAppState(): AppState | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** Why progress couldn't be loaded, if it couldn't. */
export function useLoadError(): string | null {
  return useSyncExternalStore(subscribe, getErrorSnapshot, () => null);
}

export function retryLoad() {
  void load();
}

/** Non-reactive read for event handlers (only call after the state has loaded). */
export function getAppState(): AppState {
  if (!cache) throw new Error("Progress hasn't loaded yet.");
  return cache;
}

function setState(state: AppState) {
  cache = state;
  emit();
}

/* ---------- actions (all saved to the learner's account) ---------- */

interface LearnerInfo {
  nativeLanguage?: string | null;
  englishGoal?: string | null;
  field?: string | null;
  orgSharing?: "shared" | "private";
  tracks?: Track[];
  mainTrack?: Track;
  role?: string | null;
}

export async function completeOnboarding(input: { name: string; dailyGoal: number } & LearnerInfo) {
  setState(await api<AppState>("/me/onboarding", { method: "POST", body: JSON.stringify(input) }));
}

export async function updateProfile(patch: { name?: string; dailyGoal?: number } & LearnerInfo) {
  setState(await api<AppState>("/me", { method: "PATCH", body: JSON.stringify(patch) }));
}

export async function resetProgress() {
  setState(await api<AppState>("/me/progress", { method: "DELETE" }));
}

export async function recordSession(input: {
  mode: SessionMode;
  levelId: string | null;
  results: ItemResult[];
  kind?: CheckupKind;
  target?: string;
}): Promise<SessionOutcome> {
  const { state, outcome } = await api<{ state: AppState; outcome: SessionOutcome }>("/sessions", {
    method: "POST",
    body: JSON.stringify(input),
  });
  setState(state);
  return outcome;
}
