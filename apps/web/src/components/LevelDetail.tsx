"use client";

import { notFound } from "next/navigation";
import { CalendarDays, Compass, Crown, Dumbbell, GraduationCap, Lightbulb, Lock, Mic, Trophy } from "lucide-react";
import { LEVEL_BY_ID, phaseOf } from "@accent-quest/core/curriculum";
import { blockingLevel, evaluateLevel, MASTERY, stepNumber } from "@accent-quest/core/mastery";
import { AppPage } from "./AppShell";
import { MasteryChecklist } from "./MasteryChecklist";
import { ScoreChart } from "./ScoreChart";
import { BackLink } from "./session/SessionPage";
import { ButtonLink, Card, cx, PHASE_STYLES, Pill } from "./ui";

export function LevelDetail({ id }: { id: string }) {
  const level = LEVEL_BY_ID[id];
  if (!level) notFound();
  const phase = phaseOf(level);
  const style = PHASE_STYLES[phase.color];

  return (
    <AppPage>
      {(state) => {
        const report = evaluateLevel(state, level);
        const lp = state.levels[level.id];
        const sessions = lp?.sessions ?? [];
        const prev = blockingLevel(state, level);
        const reason = state.speech?.plan.reasons[level.id];
        const testedOut = report.status === "graduated" && report.practiceCount === 0;
        const best = sessions.length ? Math.max(...sessions.map((s) => s.score)) : null;

        return (
          <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6">
            <BackLink href={level.track === "confident" ? "/tutor/confident" : "/learn"}>All levels</BackLink>

            <section className={cx("btn3d relative overflow-hidden rounded-[2rem] p-6 text-white sm:p-8", style.solid, style.shade)}>
              <div className="absolute -top-10 -right-10 size-48 rounded-full bg-white/10" />
              <div className="absolute -right-4 -bottom-16 size-40 rounded-full bg-white/10" />
              <p className="relative text-xs font-black uppercase tracking-widest text-white/80">
                Level {stepNumber(state, level)} · Phase {phase.number}: {phase.title}
              </p>
              <h1 className="relative mt-1 text-3xl font-black sm:text-4xl">{level.title}</h1>
              <p className="relative mt-1 text-lg font-bold text-white/90">{level.subtitle}</p>
              <div className="relative mt-4 flex flex-wrap gap-2">
                {report.status === "graduated" && (
                  <Pill className="bg-gold text-ink">
                    <Crown className="size-3.5" /> {testedOut ? "Tested out" : "Graduated"}
                  </Pill>
                )}
                {report.status === "active" && <Pill className="bg-white/25 text-white">In progress</Pill>}
                {report.status === "locked" && (
                  <Pill className="bg-black/20 text-white">
                    <Lock className="size-3.5" /> Locked
                  </Pill>
                )}
                <Pill className="bg-white/25 text-white">Skill: {level.skill}</Pill>
              </div>

              <div className="relative mt-6 flex flex-col gap-3 sm:flex-row">
                {report.status === "locked" ? (
                  <p className="rounded-2xl bg-black/15 px-4 py-3 text-sm font-bold">
                    {prev
                      ? `Graduate Level ${stepNumber(state, prev)}: ${prev.title} to unlock this level.`
                      : "Graduate the levels before this one to unlock it."}
                  </p>
                ) : (
                  <>
                    <ButtonLink href={`/level/${level.id}/practice`} size="lg" variant="white">
                      <Mic className="size-5" />
                      {report.practiceCount ? "Practice" : "Start level"}
                    </ButtonLink>
                    {report.status === "active" &&
                      (report.examUnlocked ? (
                        <ButtonLink href={`/level/${level.id}/exam`} variant="gold" size="lg">
                          <GraduationCap className="size-5" /> {report.testOut ? "Test out" : "Graduation exam"}
                        </ButtonLink>
                      ) : (
                        <span className="inline-flex h-14 items-center justify-center gap-2 rounded-2xl bg-black/15 px-6 text-sm font-extrabold uppercase tracking-wide text-white/80">
                          <Lock className="size-4" /> Exam locked
                        </span>
                      ))}
                  </>
                )}
              </div>
            </section>

            {reason && (
              <p className="flex items-start gap-2 rounded-2xl bg-violet-50 px-4 py-3 text-sm font-bold text-violet-800">
                <Compass className="mt-0.5 size-4 shrink-0" />
                <span>
                  <span className="font-black">In your plan: </span>
                  {reason}
                </span>
              </p>
            )}

            {report.testOut && (
              <Card className="flex flex-col gap-3 border-gold bg-gold-soft p-5 sm:flex-row sm:items-center">
                <GraduationCap className="size-10 shrink-0 text-gold-dark" />
                <div className="flex-1">
                  <p className="font-black text-gold-dark">You can test out of this level</p>
                  <p className="text-sm font-semibold text-ink-soft">
                    Your check-up says you already do this well. Score {report.examPassScore}%+ on the exam to skip it. One
                    try: after that, it&apos;s the normal road below.
                  </p>
                </div>
                <ButtonLink href={`/level/${level.id}/exam`} variant="gold" size="md">
                  Take the exam
                </ButtonLink>
              </Card>
            )}

            {report.status !== "locked" && report.status !== "graduated" && (
              <Card className="p-5 sm:p-6">
                <div className="mb-4">
                  <h2 className="text-lg font-black">Road to graduation</h2>
                  <p className="text-sm font-semibold text-muted">
                    We only graduate you when we can see you improving. Meet all four, then pass the exam with{" "}
                    {report.examPassScore}%+.
                  </p>
                </div>
                <MasteryChecklist checks={report.checks} />
                {report.needsPracticeBeforeRetake && report.lastExam && (
                  <p className="mt-4 rounded-2xl bg-bad-soft px-4 py-3 text-sm font-bold text-bad-dark">
                    Last exam: {report.lastExam.score}% (needed {report.examPassScore}%). Do one more practice session
                    to unlock a retake.
                  </p>
                )}
              </Card>
            )}

            {report.status === "graduated" && lp?.graduatedAt && (
              <Card className="flex items-center gap-4 border-gold bg-gold-soft p-5">
                <Trophy className="size-10 shrink-0 text-gold-dark" />
                <div>
                  <p className="font-black text-gold-dark">
                    Graduated on {new Date(lp.graduatedAt).toLocaleDateString("en-US", { month: "long", day: "numeric" })}
                  </p>
                  <p className="text-sm font-semibold text-ink-soft">
                    This level now appears in your daily review so the skill stays sharp.
                  </p>
                </div>
              </Card>
            )}

            <Card className="p-5 sm:p-6">
              <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
                <h2 className="text-lg font-black">Your progress</h2>
                <div className="flex gap-4 text-xs font-black uppercase tracking-wide text-muted">
                  <span className="flex items-center gap-1">
                    <Dumbbell className="size-4" /> {report.practiceCount} sessions
                  </span>
                  <span className="flex items-center gap-1">
                    <CalendarDays className="size-4" /> {report.daysPracticed} days
                  </span>
                  {best !== null && <span>Best {best}%</span>}
                </div>
              </div>
              <ScoreChart sessions={sessions} passScore={level.passScore} baseline={report.baseline} />
              <p className="mt-2 text-xs font-semibold text-muted">
                Your first session is your baseline. Graduation needs your recent average {MASTERY.MIN_IMPROVEMENT}+
                points above it (never more than {MASTERY.STRONG_START}% — if you started higher, just hold your level).
              </p>
            </Card>

            <Card className="p-5 sm:p-6">
              <h2 className="mb-2 text-lg font-black">How to make this sound</h2>
              <p className="font-semibold text-ink-soft">{level.intro}</p>
              <ul className="mt-4 grid gap-3">
                {level.tips.map((t) => (
                  <li key={t} className="flex gap-3 rounded-2xl bg-canvas p-3 text-sm font-semibold text-ink-soft">
                    <Lightbulb className="mt-0.5 size-5 shrink-0 text-gold-dark" />
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        );
      }}
    </AppPage>
  );
}
