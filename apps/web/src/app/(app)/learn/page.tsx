"use client";

import { useOrganization } from "@clerk/nextjs";
import { ArrowRight, GraduationCap, Phone, Play, Stethoscope, Waves } from "lucide-react";
import Link from "next/link";
import type { AppState } from "@accent-quest/core/types";
import type { CourseView, HomeView } from "@accent-quest/core/views";
import { AppPage } from "@/components/AppShell";
import { DailyQuests, StreakCard } from "@/components/DailyPanel";
import { SuggestionCard } from "@/components/kit";
import { LevelPath } from "@/components/LevelPath";
import { Pip, PipSays } from "@/components/Pip";
import { SharingCard } from "@/components/team/SharingCard";
import { ButtonLink, Card, cx, ProgressBar, Skeleton } from "@/components/ui";
import { useScreen } from "@/lib/screens";

/*
 * Learn: your day and the accent course (GET /v1/home, the same screen as the iPhone app's
 * Learn tab). "Up next" with today's main button, today's quests (lessons, review and a call
 * with Pip), then the level trail. Clear & Confident lives in the Tutor tab, with the calls;
 * everything else to practise is in Practice, and progress in Progress.
 */

export default function LearnPage() {
  return <AppPage>{(state) => <LearnView state={state} />}</AppPage>;
}

/** Asks once whether to share progress with the learner's company workspace. */
function CompanyPrompt({ state }: { state: AppState }) {
  const { organization } = useOrganization();
  if (!organization || state.profile?.orgSharing) return null;
  return <SharingCard orgName={organization.name} sharing={null} />;
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function LearnView({ state }: { state: AppState }) {
  const { data: home } = useScreen<HomeView>("/home");
  if (!home) return <Skeleton />;
  const course = home.courses.find((c) => c.track === "accent");

  if (!course) {
    // Clear & Confident only: that course lives in the Tutor tab.
    const accent = home.addable.find((a) => a.track === "accent");
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-8">
        <PipSays text="Your Clear & Confident course is in the Tutor tab, with your calls." />
        <SuggestionCard title="Open the Tutor" text="Calls, your skills and the Clear & Confident path." icon={Phone} tint="flame" href="/tutor" />
        {accent && <SuggestionCard title={`Add the ${accent.name} course`} text={accent.tagline} icon={Waves} tint="brand" href="/settings" />}
      </div>
    );
  }

  return (
    <div className="mx-auto grid max-w-6xl gap-8 px-4 py-6 sm:py-8 lg:grid-cols-[1fr_360px]">
      <aside className="flex flex-col gap-5 lg:sticky lg:top-24 lg:order-2 lg:self-start">
        <div>
          <p className="text-sm font-extrabold text-muted">
            {greeting()}
            {home.name ? `, ${home.name}` : ""} 👋
          </p>
          <h1 className="text-2xl font-black">{course.name}</h1>
          <div className="mt-2 flex items-center gap-3">
            <ProgressBar value={course.total ? course.graduated / course.total : 0} className="h-3 flex-1" barClassName="bg-gold" />
            <span className="text-xs font-black text-muted">
              {course.graduated}/{course.total} levels
            </span>
          </div>
        </div>
        <UpNext course={course} />
        {home.suggestCheckup && (
          <SuggestionCard
            title="Personalize your course"
            text="A 6-minute check-up finds the sounds that matter most for you and orders your levels around them."
            icon={Stethoscope}
            tint="violet"
            href="/checkup"
          />
        )}
        <CompanyPrompt state={state} />
        {course.steps.slice(0, 3).map((step) => (
          <Link
            key={step.href}
            href={step.href}
            className={cx(
              "flex items-start gap-3 rounded-3xl border-2 p-4 transition hover:brightness-[0.98]",
              step.tone === "flame" && "border-flame/30 bg-flame-soft",
              step.tone === "violet" && "border-violet/30 bg-violet-soft",
              step.tone === "brand" && "border-brand/20 bg-brand-soft",
            )}
          >
            <span className="min-w-0 flex-1">
              <span className="block font-black">{step.title}</span>
              <span className="block text-sm font-semibold text-ink-soft">{step.body}</span>
            </span>
            <ArrowRight className="mt-1 size-5 shrink-0 text-muted" />
          </Link>
        ))}
        <DailyQuests state={state} plan={course.daily} />
        <StreakCard state={state} />
      </aside>
      <div className="lg:order-1">
        {course.personalOrder && (
          <p className="mb-2 text-center text-xs font-black uppercase tracking-widest text-violet">Your trail is ordered from your check-up</p>
        )}
        <LevelPath state={state} track="accent" />
      </div>
    </div>
  );
}

/** The one thing to do now: today's lesson and button, with how today's quests are going. */
function UpNext({ course }: { course: CourseView }) {
  const done = course.daily.quests.filter((q) => q.done).length;
  const total = course.daily.quests.length;
  const cta = course.daily.cta;
  return (
    <Card className="flex flex-col gap-4 border-brand/30 p-5 shadow-[0_4px_0_rgba(79,91,255,0.25)]">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-black uppercase tracking-widest text-brand">Up next</p>
          <p className="text-2xl font-black leading-tight">{course.current?.title ?? "Keep your skills fresh"}</p>
          {course.current?.skill && <p className="text-sm font-semibold text-muted">{course.current.skill}</p>}
        </div>
        <Pip mood={done === total && total > 0 ? "excited" : "happy"} size={54} />
      </div>
      <p className="text-sm font-bold text-ink-soft">
        {done} of {total} daily quests done
      </p>
      <ButtonLink href={cta.href} variant={cta.style} size="lg" block>
        {cta.style === "gold" ? <GraduationCap className="size-5" /> : <Play className="size-5 fill-current" />}
        {cta.label}
      </ButtonLink>
    </Card>
  );
}
