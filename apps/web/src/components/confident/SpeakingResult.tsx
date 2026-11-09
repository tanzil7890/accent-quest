"use client";

import { useEffect } from "react";
import { TrendingDown, TrendingUp } from "lucide-react";
import type { AppState } from "@accent-quest/core/types";
import { celebrate } from "@/lib/celebrate";
import { CONFIDENT_AREAS, CONFIDENT_LEVELS } from "@accent-quest/core/confident";
import { currentLevel, evaluateLevel } from "@accent-quest/core/mastery";
import { METHOD_LABEL, speakingChecks } from "@accent-quest/core/rules";
import { CONFIDENT_FOCUS_BELOW } from "@accent-quest/core/session";
import { isMeasured } from "@accent-quest/core/targets";
import { ButtonLink, cx, ProgressBar, Skeleton } from "../ui";
import { SpeechMetricsCard } from "../plan/PlanParts";

const tone = (score: number) => (score >= 85 ? "good" : score >= 70 ? "ok" : "bad");
const BAR = { good: "bg-good", ok: "bg-gold", bad: "bg-bad" } as const;

/**
 * The seven Clear & Confident areas as bars: current estimate, and the change since the
 * previous speaking check when there is one.
 */
export function SpeakingProfile({ state, compact = false }: { state: AppState; compact?: boolean }) {
  const checks = speakingChecks(state);
  const previous = checks.length >= 2 ? checks[checks.length - 2] : null;
  const rows = CONFIDENT_AREAS.filter((a) => isMeasured(state.sounds[a.id]));
  if (!rows.length) return null;
  const weakest = [...rows].sort((a, b) => state.sounds[a.id].estimate - state.sounds[b.id].estimate)[0];
  return (
    <ul className="grid gap-2.5">
      {rows.map((a) => {
        const now = Math.round(state.sounds[a.id].estimate);
        const before = previous?.targets[a.id]?.score ?? null;
        const delta = before === null ? null : now - before;
        const t = tone(now);
        return (
          <li key={a.id} className="rounded-2xl bg-canvas px-4 py-3">
            <div className="flex items-center gap-3">
              <span className="min-w-0 flex-1 truncate text-sm font-black">{a.name}</span>
              {delta !== null && delta !== 0 && (
                <span className={cx("flex items-center gap-0.5 text-xs font-black", delta > 0 ? "text-good-dark" : "text-bad-dark")}>
                  {delta > 0 ? <TrendingUp className="size-4" /> : <TrendingDown className="size-4" />}
                  {delta > 0 ? "+" : ""}
                  {delta}
                </span>
              )}
              <span className="w-8 text-right text-sm font-black text-ink-soft">{now}</span>
            </div>
            <ProgressBar value={now / 100} className="mt-2 h-2.5" barClassName={BAR[t]} />
            {state.focus[a.id] && state.focus[a.id].method !== "standard" && (
              <p className="mt-2 inline-flex rounded-full bg-violet-50 px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wide text-violet-700">
                Now practising with: {METHOD_LABEL[state.focus[a.id].method]}
              </p>
            )}
            {!compact && a.id === weakest.id && now < CONFIDENT_FOCUS_BELOW && (
              <p className="mt-2 text-xs font-bold text-ink-soft">👉 {a.tip}</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Shown straight after a speaking check. */
export function SpeakingResult({ before, state }: { before: AppState; state: AppState }) {
  useEffect(() => {
    celebrate({ particleCount: 80, spread: 70, origin: { y: 0.3 } });
  }, []);
  const latest = speakingChecks(state).at(-1);
  if (!latest) return <Skeleton />;
  const first = !before.checks.some((c) => c.kind === "speaking");
  const start = currentLevel(state, "confident");
  const testOut = CONFIDENT_LEVELS.filter((l) => evaluateLevel(state, l).testOut);
  const measured = CONFIDENT_AREAS.filter((a) => latest.targets[a.id]);
  const strongest = [...measured].sort((a, b) => latest.targets[b.id].score - latest.targets[a.id].score)[0];
  const weakest = [...measured].sort((a, b) => latest.targets[a.id].score - latest.targets[b.id].score)[0];

  return (
    <div className="min-h-dvh bg-white">
      <main className="mx-auto flex max-w-xl flex-col gap-8 px-4 pt-10 pb-40">
        <div className="flex flex-col items-center text-center animate-rise">
          <span className="mb-4 flex size-24 items-center justify-center rounded-[2rem] bg-violet-600 text-3xl font-black text-white animate-pop">
            {latest.overall}
          </span>
          <h1 className="text-3xl font-black sm:text-4xl">{first ? "Your speaking profile" : "This week's speaking check"}</h1>
          <p className="mt-2 max-w-md font-semibold text-muted">
            {first
              ? "Your starting point in all seven areas. Your weakest area now gets extra practice in every Clear & Confident lesson."
              : "Measured on new questions, so this is real progress — not memory."}
          </p>
        </div>

        {latest.dropped ? (
          <p className="rounded-2xl bg-gold-soft p-3 text-sm font-bold text-gold-dark">
            {latest.dropped === 1 ? "One answer was" : `${latest.dropped} answers were`} too short or unclear to measure, so we left{" "}
            {latest.dropped === 1 ? "it" : "them"} out.
          </p>
        ) : null}

        {(strongest || weakest) && (
          <div className="grid gap-3 sm:grid-cols-2">
            {strongest && (
              <div className="rounded-3xl bg-good-soft p-4">
                <p className="text-xs font-black uppercase tracking-wide text-good-dark">Your strength</p>
                <p className="mt-1 font-black text-good-dark">{strongest.name}</p>
              </div>
            )}
            {weakest && weakest.id !== strongest?.id && (
              <div className="rounded-3xl bg-violet-50 p-4">
                <p className="text-xs font-black uppercase tracking-wide text-violet-700">Biggest win available</p>
                <p className="mt-1 font-black text-violet-900">{weakest.name}</p>
                <p className="mt-1 text-sm font-semibold text-ink-soft">{weakest.tip}</p>
              </div>
            )}
          </div>
        )}

        <section>
          <h2 className="mb-3 text-sm font-black uppercase tracking-wide text-muted">All seven areas</h2>
          <SpeakingProfile state={state} />
        </section>

        {testOut.length > 0 && (
          <section className="rounded-3xl bg-good-soft p-4">
            <p className="font-black text-good-dark">Already strong</p>
            <p className="text-sm font-semibold text-good-dark/90">
              You can test out of {testOut.map((l) => `“${l.title}”`).join(", ")} with one exam {testOut.length === 1 ? "" : "each"}.
            </p>
          </section>
        )}

        {latest.speech && (
          <section>
            <h2 className="mb-3 text-sm font-black uppercase tracking-wide text-muted">How you spoke</h2>
            <SpeechMetricsCard metrics={latest.speech} />
          </section>
        )}
      </main>

      <footer className="fixed inset-x-0 bottom-0 border-t-2 border-line bg-white">
        <div className="mx-auto flex max-w-xl flex-col-reverse gap-3 px-4 py-4 sm:flex-row [&>*]:flex-1">
          <ButtonLink href="/learn?track=confident" variant="outline" size="lg">
            Back to Learn
          </ButtonLink>
          {start && (
            <ButtonLink href={`/level/${start.id}`} size="lg">
              Start: {start.title}
            </ButtonLink>
          )}
        </div>
      </footer>
    </div>
  );
}
