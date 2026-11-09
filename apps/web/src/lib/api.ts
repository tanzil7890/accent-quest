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

/**
 * fetch() against the API with the learner's session token and time zone. Waits (briefly)
 * for Clerk to load on first use, so calls made while the page is starting aren't anonymous.
 */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  await Promise.race([ready, new Promise((r) => setTimeout(r, 5000))]);
  const token = getToken ? await getToken().catch(() => null) : null;
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  headers.set("x-timezone", timezone());
  return fetch(apiUrl(path), { ...init, headers, cache: "no-store" });
}
