"use client";

import { CircleCheck, Lock, Repeat2 } from "lucide-react";
import { AppPage } from "@/components/AppShell";
import { SkillBars, skillStats } from "@/components/SkillBars";
import { ButtonLink, Card } from "@/components/ui";
import { currentLevel, reviewableLevels, stepNumber } from "@accent-quest/core/mastery";
import { dayKey } from "@accent-quest/core/dates";

export default function ReviewPage() {
  return (
    <AppPage>
      {(state) => {
        const graduated = reviewableLevels(state);
        const stats = skillStats(state, graduated).sort((a, b) => a.avg - b.avg);
        const today = dayKey();
        const reviewedToday = state.reviews.some((r) => r.day === today);
        const level = currentLevel(state, state.profile?.mainTrack ?? "accent");
        return (
          <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-8">
            <div className="flex items-center gap-4">
              <span className="flex size-14 items-center justify-center rounded-2xl bg-violet-500 text-white">
                <Repeat2 className="size-8" strokeWidth={2.4} />
              </span>
              <div>
                <h1 className="text-3xl font-black">Daily review</h1>
                <p className="font-semibold text-muted">Keep graduated skills sharp — focused on your weakest ones.</p>
              </div>
            </div>

            {graduated.length === 0 ? (
              <Card className="flex flex-col items-center gap-4 p-8 text-center">
                <span className="flex size-16 items-center justify-center rounded-3xl bg-line text-muted">
                  <Lock className="size-8" />
                </span>
                <p className="text-xl font-black">Unlocks after your first graduation</p>
                <p className="max-w-sm font-semibold text-muted">
                  Once you graduate a level, review mixes its exercises into a quick daily workout so you never lose
                  what you&apos;ve learned.
                </p>
                {level && (
                  <ButtonLink href={`/level/${level.id}`} size="lg">
                    Go to Level {stepNumber(state, level)}
                  </ButtonLink>
                )}
              </Card>
            ) : (
              <>
                <Card className="p-6">
                  {reviewedToday && (
                    <p className="mb-4 flex items-center gap-2 rounded-2xl bg-good-soft px-4 py-3 text-sm font-black text-good-dark">
                      <CircleCheck className="size-5" /> Today&apos;s review is done. Extra reps still earn XP!
                    </p>
                  )}
                  <h2 className="mb-1 text-lg font-black">What you&apos;ll review</h2>
                  <p className="mb-5 text-sm font-semibold text-muted">
                    8 exercises from {graduated.length} graduated level{graduated.length === 1 ? "" : "s"}. Weaker skills
                    show up more often.
                  </p>
                  <SkillBars stats={stats} />
                  <ButtonLink href="/review/session" size="lg" block className="mt-6">
                    {reviewedToday ? "Review again" : "Start review"}
                  </ButtonLink>
                </Card>
              </>
            )}
          </div>
        );
      }}
    </AppPage>
  );
}
