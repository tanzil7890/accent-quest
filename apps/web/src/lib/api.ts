"use client";

import { API_VERSION } from "@accent-quest/core/contract";

/*
 * Every call from the website to the backend goes through here. The backend is a separate
 * service (apps/api); the website proves who the learner is with their Clerk session token
 * in `Authorization: Bearer …` — the same way the iPhone app will.
 *
 *   NEXT_PUBLIC_API_URL   where the backend runs (default http://localhost:4000)
 */

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/+$/, "");

/**
 * Development only: the token of a local test API (`npm run test-server`), so every page works
 * without signing in, like the iPhone app's AQ_TEST_TOKEN. Never set in production builds.
 */
const TEST_TOKEN = process.env.NODE_ENV === "development" ? process.env.NEXT_PUBLIC_TEST_TOKEN || null : null;
export const testMode = !!TEST_TOKEN;

type TokenGetter = () => Promise<string | null>;

let getToken: TokenGetter | null = null;
let markReady: () => void = () => {};
const ready = new Promise<void>((resolve) => (markReady = resolve));

/** Called once Clerk has loaded (see ApiAuth in the root layout). */
export function setTokenGetter(fn: TokenGetter) {
  getToken = fn;
  markReady();
}

function timezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
}

/** The full URL of an API path ("/me" → "http://localhost:4000/v1/me"). */
export const apiUrl = (path: string) => `${API_URL}/${API_VERSION}${path}`;

/** The WebSocket URL of a full API path ("/v1/speech/stream" → "ws://localhost:4000/v1/speech/stream"). */
export const apiSocketUrl = (fullPath: string) => `${API_URL.replace(/^http/, "ws")}${fullPath}`;

/**
 * The learner's current session token, or null when signed out. Waits (briefly) for Clerk
 * to load on first use, so calls made while the page is starting aren't anonymous.
 */
export async function sessionToken(): Promise<string | null> {
  if (TEST_TOKEN) return TEST_TOKEN;
  await Promise.race([ready, new Promise((r) => setTimeout(r, 5000))]);
  return getToken ? await getToken().catch(() => null) : null;
}

/** fetch() against the API with the learner's session token and time zone. */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await sessionToken();
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  headers.set("x-timezone", timezone());
  return fetch(apiUrl(path), { ...init, headers, cache: "no-store" });
}
