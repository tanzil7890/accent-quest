"use client";

import { useEffect, useState } from "react";
import type { Features } from "@accent-quest/core/contract";
import { apiFetch } from "./api";

export type { Features };

const NONE: Features = { voice: false, scoring: false, coach: false };
let pending: Promise<Features> | null = null;

/** Which AI features the server has keys for. Fetched once per page load. */
export function getFeatures(): Promise<Features> {
  if (!pending) {
    pending = apiFetch("/features")
      .then((r) => (r.ok ? (r.json() as Promise<Features>) : NONE))
      .catch(() => NONE);
  }
  return pending;
}

export function useFeatures(): Features | null {
  const [features, setFeatures] = useState<Features | null>(null);
  useEffect(() => {
    let live = true;
    void getFeatures().then((f) => live && setFeatures(f));
    return () => {
      live = false;
    };
  }, []);
  return features;
}
