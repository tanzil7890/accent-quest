"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  BookOpen,
  CalendarCheck,
  Copy,
  Ear,
  Headphones,
  MessageCircle,
  MoveUpRight,
  Sparkles,
  Stethoscope,
  Target,
  Type,
  Megaphone,
  Wand2,
  type LucideIcon,
} from "lucide-react";
import type { AppState, CheckupKind, SpeechProfile } from "@accent-quest/core/types";
import { celebrate } from "@/lib/celebrate";
import type { SessionItem } from "@accent-quest/core/session";
import { adaptCheckup, buildCheckup, checkupIntro } from "@accent-quest/core/checkups";
import { getAppState, recordSession, type ItemResult, type SessionOutcome } from "@/lib/store";
import { speechRecognitionSupported } from "@/hooks/useSpeechCapture";
import { useFeatures } from "@/lib/features";
import { TARGET_BY_ID, TARGETS } from "@accent-quest/core/targets";
import { useRequireProfile } from "../AppShell";
import { PlanChanges, SavingScreen, SessionPlayer } from "../session/SessionPage";
import { SpeakingResult } from "../confident/SpeakingResult";
import { InlineError } from "../session/Footer";
import { ButtonLink, Button, Card, cx, Skeleton } from "../ui";
import { CourseOrder, FocusAreas, HardestSounds, HearingGrid, SectionTitle, SpeechMetricsCard } from "../plan/PlanParts";

/** `kind` "auto": the quick check-up the first time, the full one after that. */
export function CheckupPage({ kind = "auto" }: { kind?: CheckupKind | "auto" }) {
  // A fresh check-up on every visit (Next.js keeps visited pages alive).
  const { bfcacheId } = useRouter();
  const state = useRequireProfile();
  const features = useFeatures();
  if (!state || !features) return <Skeleton />;
  const resolved: CheckupKind = kind === "auto" ? (state.speech ? "full" : "quick") : kind;
  // A weekly check-up needs a plan to measure against.
  const effective: CheckupKind = resolved === "weekly" && !state.speech ? "quick" : resolved;
  return <CheckupFlow key={`${bfcacheId}-${effective}`} state={state} kind={effective} canScore={features.scoring} />;
}

// The intro's words come from core (checkupIntro), the same as the iPhone app; the website adds icons.
const PART_ICONS: Record<string, LucideIcon> = {
  read: BookOpen,
  words: Type,
  stress: Ear,
  melody: MoveUpRight,
  conversation: MessageCircle,
  listen: Headphones,
  copy: Copy,
  reframe: Wand2,
  script: Megaphone,
  questions: Target,
};
const NOTE_ICONS: Record<string, LucideIcon> = { tries: Sparkles, privacy: MessageCircle, quiet: Headphones, ai: MessageCircle, kept: Sparkles };

function CheckupFlow({ state, kind, canScore }: { state: AppState; kind: CheckupKind; canScore: boolean }) {
  const nativeLanguage = state.profile?.nativeLanguage ?? null;
  const speaking = kind === "speaking";
  const retake = speaking ? state.checks.some((c) => c.kind === "speaking") : !!state.speech;
  const [stage, setStage] = useState<"intro" | "run" | "done">("intro");
  const [items] = useState<SessionItem[]>(() => buildCheckup(kind, state, { canTalk: canScore }));
  const [saving, setSaving] = useState<{ results: ItemResult[]; error?: string } | null>(null);
  const [outcome, setOutcome] = useState<SessionOutcome | null>(null);
  const [before] = useState(state);
  // Speaking checks need Azure's free-speech scoring; the others can fall back to the browser.
  const [unsupported] = useState(() => (speaking ? !canScore : !canScore && !speechRecognitionSupported()));
  const back = retake && !speaking ? "/plan" : "/learn";
  const intro = checkupIntro(kind, { retake, canScore });

  const finish = async (results: ItemResult[]) => {
    setSaving({ results });
    try {
      setOutcome(await recordSession({ mode: "checkup", levelId: null, results, kind }));
      setSaving(null);
      setStage("done");
    } catch (err) {
      setSaving({ results, error: (err as Error).message });
    }
  };

  if (saving) return <SavingScreen error={saving.error} onRetry={() => void finish(saving.results)} />;
  if (stage === "done") {
    return speaking ? (
      <SpeakingResult before={before} state={getAppState()} />
    ) : kind === "weekly" ? (
      <WeeklyResult before={before} state={getAppState()} outcome={outcome} />
    ) : (
      <CheckupResult state={getAppState()} outcome={outcome} />
    );
  }
  if (stage === "run") {
    return (
      <SessionPlayer
        mode="checkup"
        level={null}
        items={items}
        backHref={back}
        onFinish={(r) => void finish(r)}
        adapt={kind === "weekly" || speaking ? undefined : (results) => adaptCheckup(results, nativeLanguage)}
      />
    );
  }

  return (
    <div className="min-h-dvh bg-white">
      <main className="mx-auto flex max-w-xl flex-col gap-6 px-4 pt-12 pb-40 animate-rise">
        <div className="flex flex-col items-center text-center">
          <span className="mb-4 flex size-20 items-center justify-center rounded-[1.75rem] bg-violet-600 text-white">
            {speaking ? (
              <Target className="size-10" strokeWidth={2.3} />
            ) : kind === "weekly" ? (
              <CalendarCheck className="size-10" strokeWidth={2.3} />
            ) : (
              <Stethoscope className="size-10" strokeWidth={2.3} />
            )}
          </span>
          <h1 className="text-3xl font-black tracking-tight">{intro.title}</h1>
          <p className="mt-2 max-w-md font-semibold text-muted">
            About {intro.minutes} minutes. {intro.summary}
          </p>
        </div>

        <ol className="grid gap-3 sm:grid-cols-2">
          {intro.parts.map(({ icon, title, body }, i) => {
            const Icon = PART_ICONS[icon] ?? Sparkles;
            return (
              <li key={title} className="flex items-start gap-3 rounded-2xl bg-canvas p-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white text-violet-700">
                  <Icon className="size-5" strokeWidth={2.4} />
                </span>
                <span>
                  <span className="block text-xs font-black uppercase tracking-wide text-muted">Part {i + 1}</span>
                  <span className="block font-black">{title}</span>
                  <span className="block text-sm font-semibold text-muted">{body}</span>
                </span>
              </li>
            );
          })}
        </ol>

        <Card className="grid gap-2 p-4 text-sm font-semibold text-ink-soft">
          {intro.notes.map(({ icon, text }) => {
            const Icon = NOTE_ICONS[icon] ?? Sparkles;
            return (
              <p key={text} className="flex items-start gap-2">
                <Icon className="mt-0.5 size-4 shrink-0 text-violet-600" />
                {text}
              </p>
            );
          })}
        </Card>

        {unsupported && (
          <InlineError>
            {speaking
              ? "The speaking check needs the speech scoring service, which isn't available right now."
              : "Speech scoring isn't available in this browser. Please use Chrome, Edge or Safari."}
          </InlineError>
        )}
        {!canScore && !unsupported && (
          <p className="rounded-2xl bg-gold-soft p-3 text-sm font-bold text-gold-dark">
            Detailed sound scoring is off right now, so results will be less precise and the conversation part is skipped.
          </p>
        )}
      </main>

      <footer className="fixed inset-x-0 bottom-0 border-t-2 border-line bg-white">
        <div className="mx-auto flex max-w-xl flex-col-reverse gap-3 px-4 py-4 sm:flex-row [&>*]:flex-1">
          <ButtonLink href={back} variant="ghost" size="lg">
            {retake ? "Not now" : "Skip for now"}
          </ButtonLink>
          <Button size="lg" disabled={unsupported || !items.length} onClick={() => setStage("run")}>
            {speaking ? "Start speaking check" : "Start check-up"}
          </Button>
        </div>
      </footer>
    </div>
  );
}

function DroppedNote({ profile }: { profile: SpeechProfile }) {
  if (!profile.dropped) return null;
  return (
    <p className="rounded-2xl bg-gold-soft p-3 text-sm font-bold text-gold-dark">
      {profile.dropped === 1 ? "One answer was" : `${profile.dropped} answers were`} too noisy or unclear to measure, so we
      left {profile.dropped === 1 ? "it" : "them"} out. A quieter room helps next time.
    </p>
  );
}

export function CheckupResult({ state, outcome }: { state: AppState; outcome?: SessionOutcome | null }) {
  const speech = state.speech;
  useEffect(() => {
    celebrate({ particleCount: 90, spread: 70, origin: { y: 0.3 } });
  }, []);
  if (!speech) return <Skeleton />;
  const { profile, plan } = speech;
  const focus = plan.focus.map((id) => TARGET_BY_ID[id]).filter(Boolean);
  const strong = Object.entries(profile.targets)
    .filter(([id, m]) => TARGET_BY_ID[id] && m.score >= 85)
    .sort((a, b) => b[1].score - a[1].score)
    .map(([id]) => TARGET_BY_ID[id].name);

  return (
    <div className="min-h-dvh bg-white">
      <main className="mx-auto flex max-w-xl flex-col gap-8 px-4 pt-10 pb-40">
        <div className="flex flex-col items-center text-center animate-rise">
          <span className="mb-4 flex size-24 items-center justify-center rounded-[2rem] bg-violet-600 text-3xl font-black text-white animate-pop">
            {profile.overall}
          </span>
          <h1 className="text-3xl font-black sm:text-4xl">Your plan is ready</h1>
          <p className="mt-2 max-w-md font-semibold text-muted">
            That&apos;s your score today. Your course is ordered around what will help you most, and your focus areas
            will show up in every lesson until they&apos;re fixed.
          </p>
        </div>

        <DroppedNote profile={profile} />

        <section>
          <SectionTitle sub="Biggest wins first. These come into every lesson from day one, whatever level you're on.">
            What to work on first
          </SectionTitle>
          <FocusAreas state={state} targets={focus} />
        </section>

        {strong.length > 0 && (
          <section className="rounded-3xl bg-good-soft p-4">
            <p className="font-black text-good-dark">Already strong</p>
            <p className="text-sm font-semibold text-good-dark/90">{strong.join(" · ")}</p>
            {plan.testOut.length > 0 && (
              <p className="mt-1 text-sm font-semibold text-good-dark/90">
                {plan.testOut.length === 1
                  ? "You can test out of that level with one exam."
                  : `You can test out of ${plan.testOut.length} levels with one exam each.`}
              </p>
            )}
          </section>
        )}

        {profile.speech && (
          <section>
            <SectionTitle sub="From your conversation answers.">How you speak freely</SectionTitle>
            <SpeechMetricsCard metrics={profile.speech} />
          </section>
        )}

        {profile.hearing && (
          <section>
            <SectionTitle sub="Can you hear each difference, and can you say it? If you can't hear it yet, we train your ear first.">
              Hearing vs. saying
            </SectionTitle>
            <HearingGrid profile={profile} />
          </section>
        )}

        {profile.sounds.length > 0 && (
          <section>
            <SectionTitle sub="Tap to hear each one said clearly.">Sounds to watch</SectionTitle>
            <HardestSounds sounds={profile.sounds} />
          </section>
        )}

        {outcome?.events.length ? <PlanChanges events={outcome.events} /> : null}

        <section>
          <SectionTitle sub="Your first levels, in your order.">Your course</SectionTitle>
          <CourseOrder state={state} limit={4} />
        </section>
      </main>

      <footer className="fixed inset-x-0 bottom-0 border-t-2 border-line bg-white">
        <div className="mx-auto flex max-w-xl gap-3 px-4 py-4 [&>*]:flex-1">
          <ButtonLink href="/plan" variant="outline" size="lg">
            Full profile
          </ButtonLink>
          <ButtonLink href="/learn" size="lg">
            Start my plan
          </ButtonLink>
        </div>
      </footer>
    </div>
  );
}

/** Weekly check-up results: this week against the last check-up, and what changed. */
export function WeeklyResult({ before, state, outcome }: { before: AppState; state: AppState; outcome: SessionOutcome | null }) {
  const latest = state.checks.at(-1);
  const previous = before.checks.at(-1);
  const rows = latest
    ? TARGETS.filter((t) => latest.targets[t.id]).map((t) => ({
        t,
        now: latest.targets[t.id].score,
        then: previous?.targets[t.id]?.score ?? null,
      }))
    : [];
  const up = rows.filter((r) => r.then !== null && r.now - r.then >= 3).length;
  useEffect(() => {
    if (up) celebrate({ particleCount: 70, spread: 70, origin: { y: 0.3 } });
  }, [up]);
  if (!latest) return <Skeleton />;

  return (
    <div className="min-h-dvh bg-white">
      <main className="mx-auto flex max-w-xl flex-col gap-8 px-4 pt-10 pb-40">
        <div className="flex flex-col items-center text-center animate-rise">
          <span className="mb-4 flex size-24 items-center justify-center rounded-[2rem] bg-violet-600 text-3xl font-black text-white animate-pop">
            {latest.overall}
          </span>
          <h1 className="text-3xl font-black sm:text-4xl">Weekly check-up done</h1>
          <p className="mt-2 max-w-md font-semibold text-muted">
            {up ? `${up} ${up === 1 ? "area" : "areas"} went up since last time. ` : ""}Your plan has been adjusted from these
            results.
          </p>
        </div>

        <DroppedNote profile={latest} />

        <section>
          <SectionTitle sub="Compared with your last check-up.">This week</SectionTitle>
          <ul className="grid gap-2">
            {rows.map(({ t, now, then }) => {
              const d = then === null ? null : now - then;
              return (
                <li key={t.id} className="flex items-center gap-3 rounded-2xl bg-canvas px-4 py-3">
                  <span className="min-w-0 flex-1 text-sm font-black">{t.name}</span>
                  <span className="text-sm font-bold text-muted">{then === null ? "" : `${then} → `}</span>
                  <span className="text-lg font-black">{now}</span>
                  {d !== null && d !== 0 && (
                    <span className={cx("w-10 text-right text-xs font-black", d > 0 ? "text-good-dark" : "text-bad-dark")}>
                      {d > 0 ? "+" : ""}
                      {d}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        {latest.speech && (
          <section>
            <SectionTitle sub="From your answer to this week's question.">How you spoke</SectionTitle>
            <SpeechMetricsCard metrics={latest.speech} />
          </section>
        )}

        {outcome?.events.length ? <PlanChanges events={outcome.events} /> : null}
      </main>

      <footer className="fixed inset-x-0 bottom-0 border-t-2 border-line bg-white">
        <div className="mx-auto flex max-w-xl gap-3 px-4 py-4 [&>*]:flex-1">
          <ButtonLink href="/report" variant="outline" size="lg">
            Weekly report
          </ButtonLink>
          <ButtonLink href="/learn" size="lg">
            Continue
          </ButtonLink>
        </div>
      </footer>
    </div>
  );
}
