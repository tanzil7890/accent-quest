import Link from "next/link";
import { Crosshair, Crown, GraduationCap, Lock, Mic } from "lucide-react";
import type { AppState, Track } from "@accent-quest/core/types";
import { phasesOf } from "@accent-quest/core/curriculum";
import { evaluateLevel, planOrder } from "@accent-quest/core/mastery";
import { confidentFocus } from "@accent-quest/core/session";
import { focusTargets } from "@accent-quest/core/targets";
import { GoalRing } from "./GoalRing";
import { cx, PHASE_STYLES } from "./ui";

// Gentle zig-zag so the path reads like a trail, not a list.
const OFFSETS = [0, 1, 1.5, 1, 0, -1, -1.5, -1];

export function LevelPath({ state, track = "accent" }: { state: AppState; track?: Track }) {
  // The learner's own order (from their check-up), still grouped by phase.
  const order = planOrder(state, track);
  const focus = new Set((track === "confident" ? confidentFocus(state) : focusTargets(state)).map((t) => t.id));
  return (
    <div className="flex flex-col gap-10">
      {track === "accent" && state.speech && (
        <p className="-mb-4 text-center text-xs font-black uppercase tracking-widest text-violet-700">
          Ordered for you from your check-up
        </p>
      )}
      {phasesOf(track).map((phase) => {
        const levels = order.filter((l) => l.phaseId === phase.id);
        const style = PHASE_STYLES[phase.color];
        const graduated = levels.filter((l) => state.levels[l.id]?.graduatedAt).length;
        // A finished phase can still have sounds that slip in real speech: say so.
        const stillWorking =
          graduated === levels.length ? levels.filter((l) => focus.has(l.id)).map((l) => l.title) : [];
        return (
          <section key={phase.id} aria-labelledby={`phase-${phase.id}`}>
            <div className={cx("btn3d mb-8 flex items-center justify-between gap-4 rounded-3xl px-5 py-4 text-white", style.solid, style.shade)}>
              <div>
                <p className="text-xs font-black uppercase tracking-widest text-white/80">Phase {phase.number}</p>
                <h2 id={`phase-${phase.id}`} className="text-xl font-black">
                  {phase.title}
                </h2>
                <p className="text-sm font-semibold text-white/85">{phase.description}</p>
                {stillWorking.length > 0 && (
                  <p className="mt-1 text-xs font-black text-white">Still working on: {stillWorking.join(", ")}</p>
                )}
              </div>
              <div className="shrink-0 rounded-2xl bg-white/20 px-3 py-2 text-center">
                <p className="text-lg font-black leading-none">
                  {graduated}/{levels.length}
                </p>
                <p className="text-[10px] font-black uppercase tracking-wide text-white/85">done</p>
              </div>
            </div>

            <ol className="flex flex-col items-center gap-5">
              {levels.map((level) => {
                const step = order.indexOf(level) + 1;
                const offset = OFFSETS[(step - 1) % OFFSETS.length];
                const report = evaluateLevel(state, level);
                const { status } = report;
                return (
                  <li
                    key={level.id}
                    // Room for the "Start / Test out?" bubble so it never covers the title above.
                    className={cx("relative", status === "active" && levels.indexOf(level) > 0 && "mt-9")}
                    style={{ transform: `translateX(${offset * 52}px)` }}
                  >
                    <Link
                      href={`/level/${level.id}`}
                      className="group relative flex flex-col items-center"
                      aria-label={`Level ${step}: ${level.title} (${report.testOut ? "can test out" : status})`}
                    >
                      {status === "active" && (
                        <span
                          className={cx(
                            "absolute -top-11 left-1/2 z-10 whitespace-nowrap rounded-xl border-2 bg-white px-3 py-1.5 text-xs font-black uppercase tracking-wide animate-bob",
                            report.examUnlocked ? "border-gold text-gold-dark" : "border-line text-brand",
                          )}
                        >
                          {report.testOut ? "Test out?" : report.examUnlocked ? "Exam ready!" : report.practiceCount ? "Continue" : "Start"}
                          <span className="absolute -bottom-[7px] left-1/2 size-3 -translate-x-1/2 rotate-45 border-r-2 border-b-2 border-inherit bg-white" />
                        </span>
                      )}
                      <span className="relative">
                        {status === "active" && (
                          <span className="absolute -inset-2.5">
                            <GoalRing value={report.checksMet / report.checks.length} size={96} stroke={7} color="var(--color-brand)" done="var(--color-gold)" />
                          </span>
                        )}
                        <span
                          className={cx(
                            "btn3d relative flex size-[76px] items-center justify-center rounded-full text-white",
                            status === "graduated" && "bg-gold [--shade:var(--color-gold-dark)]",
                            status === "active" && cx(style.solid, style.shade),
                            status === "locked" && "bg-line text-muted [--shade:#cfd2e0]",
                          )}
                        >
                          {status === "graduated" ? (
                            <Crown className="size-9 fill-white/30" strokeWidth={2.4} />
                          ) : status === "locked" ? (
                            <Lock className="size-8" strokeWidth={2.6} />
                          ) : report.examUnlocked ? (
                            <GraduationCap className="size-9" strokeWidth={2.4} />
                          ) : (
                            <Mic className="size-9" strokeWidth={2.4} />
                          )}
                        </span>
                      </span>
                      <span
                        className={cx(
                          "mt-3 max-w-40 text-center text-sm leading-tight font-black",
                          status === "locked" ? "text-muted" : "text-ink",
                        )}
                      >
                        <span className="block text-[11px] uppercase tracking-wider text-muted">Level {step}</span>
                        {level.title}
                        {focus.has(level.id) && status !== "locked" && (
                          <span className="mx-auto mt-1 flex w-fit items-center gap-0.5 rounded-full bg-flame/10 px-2 py-0.5 text-[10px] font-black uppercase text-flame">
                            <Crosshair className="size-3" /> Focus
                          </span>
                        )}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
