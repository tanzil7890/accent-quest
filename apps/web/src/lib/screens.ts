"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Action } from "@accent-quest/core/views";
import { apiFetch } from "./api";
import { useAppState } from "./store";

/*
 * Screens built on the server (GET /v1/home, /practice, /progress, /tutor, …): the same JSON the
 * iPhone app shows, so the website and the app always agree, calls with the tutor included.
 * Each is kept per path so going back to a page shows it at once, then refreshed. They reload
 * whenever the learner's progress changes (after a lesson or a call).
 */

const cache = new Map<string, unknown>();
/** Requests in flight, so a page and the app shell asking for the same screen share one. */
const inflight = new Map<string, Promise<unknown>>();

export class ScreenError extends Error {}

export async function getJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await apiFetch(path, { ...init, headers: { "Content-Type": "application/json", ...init.headers } });
  if (res.status === 401) {
    window.location.replace(new URL("/sign-in", window.location.origin));
    throw new ScreenError("Please sign in.");
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new ScreenError(data.error ?? `Request failed (${res.status})`);
  return data;
}

/** A server-built screen, refreshed on mount and whenever progress changes. */
export function useScreen<T>(path: string | null): { data: T | null; error: string | null; reload: () => Promise<void> } {
  const state = useAppState();
  const [data, setData] = useState<T | null>(() => (path ? ((cache.get(path) as T | undefined) ?? null) : null));
  const [error, setError] = useState<string | null>(null);
  const current = useRef(path);
  current.current = path;

  const reload = useCallback(async () => {
    if (!path) return;
    try {
      let request = inflight.get(path) as Promise<T> | undefined;
      if (!request) {
        request = getJson<T>(path).finally(() => inflight.delete(path));
        inflight.set(path, request);
      }
      const fresh = await request;
      cache.set(path, fresh);
      if (current.current === path) {
        setData(fresh);
        setError(null);
      }
    } catch (err) {
      if (current.current === path) setError((err as Error).message);
    }
  }, [path]);

  useEffect(() => {
    if (path) setData((cache.get(path) as T | undefined) ?? null);
    void reload();
    // `state` changes after every saved lesson or call: screens follow.
  }, [path, reload, state]);

  return { data, error, reload };
}

/** Forget cached screens (e.g. after changing settings) so the next visit loads fresh. */
export function clearScreens() {
  cache.clear();
}

/** The website's address for a button's action (the server sends actions, like for the app). */
export function hrefFor(action: Action): string {
  switch (action.type) {
    case "lesson":
      return `/level/${action.levelId}/${action.mode}`;
    case "review":
      return "/review/session";
    case "booster":
      return `/booster/${action.target}`;
    case "story":
      return "/story";
    case "roleplay":
      return `/roleplay/${action.scenario}`;
    case "checkup":
      return action.kind === "speaking" ? "/speaking-check" : action.kind === "full" || action.kind === "weekly" ? `/checkup/${action.kind}` : "/checkup";
    case "level":
      return `/level/${action.levelId}`;
    case "call":
      return `/tutor/call?topic=${encodeURIComponent(action.topic)}`;
    case "screen":
      switch (action.screen) {
        case "learn":
          return "/learn";
        case "plan":
          return "/plan";
        case "progress":
          return "/progress";
        case "report":
          return "/report";
        case "roleplays":
          return "/practice";
        case "settings":
          return "/settings";
        case "tutor":
          return "/tutor";
        case "phrases":
          return "/tutor/phrases";
        case "calls":
          return "/tutor/calls";
      }
  }
}
