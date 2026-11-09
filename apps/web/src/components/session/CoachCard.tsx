"use client";

import { useEffect, useState } from "react";
import { Lightbulb, Sparkles } from "lucide-react";
import type { CoachNotes, CoachRequest } from "@accent-quest/core/coach-types";
import { useFeatures } from "@/lib/features";
import { ListenButtons } from "../audio";
import { Card, Pill } from "../ui";
import { apiFetch } from "@/lib/api";

type CoachState = { status: "loading" } | { status: "done"; notes: CoachNotes } | { status: "error" };

/** Claude's notes on this session: what to fix, how, and three fresh sentences to practice. */
export function CoachCard({ request }: { request: CoachRequest }) {
  const features = useFeatures();
  const enabled = !!features?.coach;
  const body = JSON.stringify(request);
  const [state, setState] = useState<CoachState>({ status: "loading" });

  useEffect(() => {
    if (!enabled) return;
    const ctrl = new AbortController();
    apiFetch("/coach", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal: ctrl.signal,
    })
      .then(async (r) => {
        const data = (await r.json().catch(() => ({}))) as CoachNotes & { error?: string };
        if (!r.ok) throw new Error(data.error ?? "Coach unavailable");
        return data;
      })
      .then((notes) => setState({ status: "done", notes }))
      .catch((err: Error) => {
        if (ctrl.signal.aborted) return;
        console.warn("[coach]", err.message); // operator detail stays out of the learner's view
        setState({ status: "error" });
      });
    return () => ctrl.abort();
  }, [enabled, body]);

  if (!enabled) return null;

  return (
    <Card className="border-violet-200 bg-violet-50/60 p-5 animate-rise">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex size-9 items-center justify-center rounded-xl bg-violet-500 text-white">
          <Sparkles className="size-5" strokeWidth={2.4} />
        </span>
        <h2 className="text-lg font-black">Coach&apos;s notes</h2>
        <Pill className="ml-auto bg-violet-100 text-violet-700">AI</Pill>
      </div>

      {state.status === "loading" && (
        <div className="grid gap-2" aria-live="polite">
          <p className="text-sm font-bold text-violet-700">Your coach is reviewing this session…</p>
          <div className="h-3 w-full animate-pulse rounded-full bg-violet-100" />
          <div className="h-3 w-4/5 animate-pulse rounded-full bg-violet-100" />
          <div className="h-3 w-3/5 animate-pulse rounded-full bg-violet-100" />
        </div>
      )}

      {state.status === "error" && (
        <p className="text-sm font-bold text-muted">Coach notes aren&apos;t available right now. Your scores above are saved.</p>
      )}

      {state.status === "done" && (
        <div className="grid gap-4">
          <p className="font-semibold text-ink">{state.notes.summary}</p>

          {state.notes.focus.map((f) => (
            <div key={f.sound} className="rounded-2xl bg-white p-4">
              <p className="font-black text-violet-700">{f.sound}</p>
              <p className="mt-1 text-sm font-semibold text-ink-soft">{f.problem}</p>
              <p className="mt-2 flex items-start gap-2 text-sm font-bold text-ink">
                <Lightbulb className="mt-0.5 size-4 shrink-0 text-gold-dark" />
                {f.fix}
              </p>
            </div>
          ))}

          {state.notes.drills.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-black uppercase tracking-wide text-muted">Practice these out loud</p>
              <ul className="grid gap-2">
                {state.notes.drills.map((d) => (
                  <li key={d} className="flex items-center gap-3 rounded-2xl bg-white p-3">
                    <ListenButtons text={d} size="md" />
                    <span className="font-bold text-ink">{d}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
