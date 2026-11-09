"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, Check, CircleCheck, Lock } from "lucide-react";
import { ACCENTS, DAILY_GOALS, LANGUAGES } from "@accent-quest/core/curriculum";
import { ENGLISH_GOALS, FIELDS, NATIVE_LANGUAGES } from "@accent-quest/core/bank";
import { ROLES, TRACKS } from "@accent-quest/core/confident";
import type { Track } from "@accent-quest/core/types";
import { packFor } from "@accent-quest/core/packs";
import { completeOnboarding } from "@/lib/store";
import { scorePhrase } from "@accent-quest/core/scoring";
import { assessPhrase } from "@accent-quest/core/assessment";
import { useFeatures } from "@/lib/features";
import { MIC_CHECK_PHRASE as MIC_PHRASE } from "@accent-quest/core/phrases";
import { CAPTURE_ERROR_TEXT, speechRecognitionSupported, useSpeechCapture, type CaptureError } from "@/hooks/useSpeechCapture";
import { ListenButtons, MicButton } from "@/components/audio";
import { Button, cx, ProgressBar } from "@/components/ui";
import { InlineError } from "@/components/session/Footer";

type Choice = "accent" | "confident" | "both";
type Step = "course" | "language" | "accent" | "about" | "daily" | "mic";

/** Accent learners pick a language and accent; Clear & Confident learners skip straight to "About you". */
const stepsFor = (choice: Choice | null): Step[] =>
  choice === "confident" ? ["course", "about", "daily", "mic"] : ["course", "language", "accent", "about", "daily", "mic"];

export default function Onboarding() {
  const { bfcacheId } = useRouter();
  return <OnboardingFlow key={bfcacheId} />;
}

function OnboardingFlow() {
  const router = useRouter();
  const [index, setIndex] = useState(0);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [main, setMain] = useState<Track>("accent");
  const [language, setLanguage] = useState<string | null>(null);
  const [accent, setAccent] = useState<string | null>(null);
  const [nativeLanguage, setNativeLanguage] = useState<string>("");
  const [englishGoal, setEnglishGoal] = useState<string | null>(null);
  const [field, setField] = useState<string>("");
  const [role, setRole] = useState<string>("");
  const [goal, setGoal] = useState<number>(100);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const steps = stepsFor(choice);
  const step = steps[index];
  const tracks: Track[] = choice === "both" ? ["accent", "confident"] : choice === "confident" ? ["confident"] : ["accent"];
  const mainTrack: Track = choice === "both" ? main : tracks[0];
  const learnsAccent = tracks.includes("accent");
  const learnsConfident = tracks.includes("confident");

  const finish = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await completeOnboarding({
        name,
        dailyGoal: goal,
        nativeLanguage: nativeLanguage || null,
        englishGoal,
        field: field || null,
        role: role || null,
        tracks,
        mainTrack,
      });
      // Next: the check that measures their starting point in their main course.
      router.push(mainTrack === "confident" ? "/speaking-check" : "/checkup");
    } catch (err) {
      setSaveError((err as Error).message);
      setSaving(false);
    }
  };

  const canNext =
    step === "course"
      ? !!choice
      : step === "language"
        ? language === "en"
        : step === "accent"
          ? accent === "en-US"
          : step === "about"
            ? !!englishGoal && (!learnsAccent || !!nativeLanguage) && (!learnsConfident || !!role)
            : true;

  return (
    <div className="flex min-h-dvh flex-col bg-white">
      <header className="mx-auto flex w-full max-w-2xl items-center gap-4 px-4 pt-6">
        <button
          type="button"
          onClick={() => (index === 0 ? router.push("/") : setIndex(index - 1))}
          className="rounded-xl p-1.5 text-muted hover:bg-canvas hover:text-ink"
          aria-label="Back"
        >
          <ArrowLeft className="size-6" strokeWidth={2.6} />
        </button>
        <ProgressBar value={(index + 1) / steps.length} className="flex-1" barClassName="bg-brand" />
      </header>

      <main key={step} className="mx-auto w-full max-w-2xl flex-1 px-4 pt-8 pb-36 animate-rise">
        {step === "course" && (
          <>
            <StepTitle title="What do you want to work on?" sub="You can switch or add the other one any time in Settings." />
            <div className="grid gap-3">
              <ChoiceCard
                selected={choice === "accent"}
                onClick={() => setChoice("accent")}
                badge={<span className="text-4xl leading-none">🇺🇸</span>}
                title="My accent"
                sub="Sound natural in American English: vowels, R, TH, rhythm and melody."
              />
              <ChoiceCard
                selected={choice === "confident"}
                onClick={() => setChoice("confident")}
                badge={<span className="text-4xl leading-none">🎯</span>}
                title="Clear & Confident"
                sub="Speak clearly, concisely and with authority — like a founder in a pitch or a leader in a meeting."
              />
              <ChoiceCard
                selected={choice === "both"}
                onClick={() => setChoice("both")}
                badge={<span className="text-4xl leading-none">✨</span>}
                title="Both"
                sub="Two separate courses with their own levels. Pick one to start with."
              />
            </div>
            {choice === "both" && (
              <div className="mt-6 animate-rise">
                <p className="mb-3 text-sm font-black uppercase tracking-wide text-muted">Your main focus</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {TRACKS.map((t) => (
                    <ChoiceCard key={t.id} selected={main === t.id} onClick={() => setMain(t.id)} title={`${t.emoji} ${t.name}`} sub={t.tagline} />
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {step === "language" && (
          <>
            <StepTitle title="Which language's accent?" sub="Pick a language to start your accent journey." />
            <div className="grid gap-3 sm:grid-cols-2">
              {LANGUAGES.map((l) => (
                <ChoiceCard
                  key={l.id}
                  selected={language === l.id}
                  disabled={!l.available}
                  onClick={() => setLanguage(l.id)}
                  badge={<span className="flex size-12 items-center justify-center rounded-2xl bg-brand-soft text-lg font-black text-brand">{l.code}</span>}
                  title={l.name}
                  sub={l.available ? l.native : "Coming soon"}
                />
              ))}
            </div>
          </>
        )}

        {step === "accent" && (
          <>
            <StepTitle title="Which accent?" sub="Choose the accent you want to sound like." />
            <div className="grid gap-3">
              {ACCENTS.map((a) => (
                <ChoiceCard
                  key={a.id}
                  selected={accent === a.id}
                  disabled={!a.available}
                  onClick={() => setAccent(a.id)}
                  badge={<span className="text-4xl leading-none">{a.flag}</span>}
                  title={`${a.name} English`}
                  sub={a.available ? `${a.region} — ${a.description}` : "Coming soon"}
                />
              ))}
            </div>
          </>
        )}

        {step === "about" && (
          <>
            <StepTitle
              title="Tell us about you"
              sub={
                learnsAccent
                  ? "This helps us decide what to check first. Your check-up results always decide your plan."
                  : "This decides which situations you practise first — pitches, meetings, interviews or client calls."
              }
            />
            {learnsConfident && (
              <>
                <p className="mb-3 text-sm font-black uppercase tracking-wide text-muted">Which describes you best?</p>
                <div className="mb-8 grid gap-3 sm:grid-cols-2">
                  {ROLES.map((r) => (
                    <ChoiceCard key={r.id} selected={role === r.id} onClick={() => setRole(r.id)} title={r.label} />
                  ))}
                </div>
              </>
            )}
            {learnsAccent && (
              <>
                <label className="block">
                  <span className="text-sm font-black uppercase tracking-wide text-muted">Your first language</span>
                  <select
                    value={nativeLanguage}
                    onChange={(e) => setNativeLanguage(e.target.value)}
                    className="mt-2 h-14 w-full rounded-2xl border-2 border-line bg-canvas px-4 text-lg font-bold outline-none transition focus:border-brand focus:bg-white"
                  >
                    <option value="" disabled>
                      Choose a language
                    </option>
                    {NATIVE_LANGUAGES.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>
                {packFor(nativeLanguage) && (
                  <p className="mt-3 flex items-start gap-2 rounded-2xl bg-good-soft px-4 py-3 text-sm font-bold text-good-dark">
                    <CircleCheck className="mt-0.5 size-4 shrink-0" />
                    {packFor(nativeLanguage)!.intro}
                  </p>
                )}
              </>
            )}
            <p className={cx("mb-3 text-sm font-black uppercase tracking-wide text-muted", learnsAccent && "mt-8")}>
              {learnsAccent ? "What do you need English for most?" : "Where do you most need to speak well?"}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {ENGLISH_GOALS.map((g) => (
                <ChoiceCard key={g.id} selected={englishGoal === g.id} onClick={() => setEnglishGoal(g.id)} title={g.label} />
              ))}
            </div>
            <label className="mt-8 block">
              <span className="text-sm font-black uppercase tracking-wide text-muted">What field are you in? (optional)</span>
              <select
                value={field}
                onChange={(e) => setField(e.target.value)}
                className="mt-2 h-14 w-full rounded-2xl border-2 border-line bg-canvas px-4 text-lg font-bold outline-none transition focus:border-brand focus:bg-white"
              >
                <option value="">Prefer not to say</option>
                {FIELDS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}

        {step === "daily" && (
          <>
            <StepTitle title="Set your daily goal" sub="Short, daily practice beats long, rare sessions. You can change this later." />
            <div className="grid gap-3">
              {DAILY_GOALS.map((g) => (
                <ChoiceCard
                  key={g.xp}
                  selected={goal === g.xp}
                  onClick={() => setGoal(g.xp)}
                  title={g.label}
                  sub={g.detail}
                  trailing={<span className="text-sm font-black text-muted">{g.xp} XP/day</span>}
                />
              ))}
            </div>
            <label className="mt-8 block">
              <span className="text-sm font-black uppercase tracking-wide text-muted">What should we call you? (optional)</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value.slice(0, 40))}
                placeholder="Your first name"
                className="mt-2 h-14 w-full rounded-2xl border-2 border-line bg-canvas px-4 text-lg font-bold outline-none transition focus:border-brand focus:bg-white"
              />
            </label>
          </>
        )}

        {step === "mic" && <MicCheck />}
      </main>

      <footer className="fixed inset-x-0 bottom-0 border-t-2 border-line bg-white">
        {saveError && (
          <p role="alert" className="mx-auto max-w-2xl px-4 pt-3 text-sm font-bold text-bad-dark">
            Couldn&apos;t save: {saveError}
          </p>
        )}
        <div className="mx-auto flex max-w-2xl justify-end px-4 py-4">
          {index < steps.length - 1 ? (
            <Button size="lg" disabled={!canNext} onClick={() => setIndex(index + 1)} className="w-full sm:w-auto">
              Continue
            </Button>
          ) : (
            <Button size="lg" variant="good" onClick={() => void finish()} disabled={saving} className="w-full sm:w-auto">
              {saving ? "Saving…" : mainTrack === "confident" ? "Continue to your speaking check" : "Continue to your check-up"}
            </Button>
          )}
        </div>
      </footer>
    </div>
  );
}

function StepTitle({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="mb-8">
      <h1 className="text-3xl font-black tracking-tight">{title}</h1>
      <p className="mt-2 font-semibold text-muted">{sub}</p>
    </div>
  );
}

function ChoiceCard({
  selected,
  disabled,
  onClick,
  badge,
  title,
  sub,
  trailing,
}: {
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
  badge?: React.ReactNode;
  title: string;
  sub?: string;
  trailing?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={selected}
      className={cx(
        "btn3d flex items-center gap-4 rounded-2xl border-2 p-4 text-left transition-colors",
        selected ? "border-brand bg-brand-soft [--shade:var(--color-brand)]" : "border-line bg-white [--shade:var(--color-line)] hover:bg-canvas",
        disabled && "cursor-not-allowed opacity-55 grayscale",
      )}
    >
      {badge}
      <span className="min-w-0 flex-1">
        <span className={cx("block text-lg font-black", selected ? "text-brand" : "text-ink")}>{title}</span>
        {sub && <span className="block text-sm font-semibold text-muted">{sub}</span>}
      </span>
      {trailing}
      {disabled ? (
        <Lock className="size-5 text-muted" />
      ) : (
        <span
          className={cx(
            "flex size-7 shrink-0 items-center justify-center rounded-full border-2",
            selected ? "border-brand bg-brand text-white" : "border-line",
          )}
        >
          {selected && <Check className="size-4" strokeWidth={3.5} />}
        </span>
      )}
    </button>
  );
}

function MicCheck() {
  const capture = useSpeechCapture();
  const features = useFeatures();
  const [browserRecognition] = useState(speechRecognitionSupported);
  // Azure scoring works in any modern browser; otherwise we need built-in recognition.
  const supported = browserRecognition || features === null || features.scoring;
  const [heard, setHeard] = useState<{ text: string; score: number } | null>(null);
  const [error, setError] = useState<CaptureError | null>(null);

  const run = async () => {
    setError(null);
    const res = await capture.start(MIC_PHRASE);
    if (res.error) {
      setError(res.error);
      return;
    }
    const s = res.assessment ? assessPhrase(MIC_PHRASE, res.assessment) : scorePhrase(MIC_PHRASE, res.alternatives);
    setHeard({ text: s.heard, score: s.score });
  };

  return (
    <>
      <StepTitle title="Let's check your mic" sub="Accent Quest listens to you speak. Say the sentence below out loud." />
      {!supported ? (
        <InlineError>{CAPTURE_ERROR_TEXT.unsupported} You can still look around, but lessons need speech recognition.</InlineError>
      ) : (
        <div className="flex flex-col items-center gap-6 rounded-3xl border-2 border-line p-6 text-center">
          <div className="flex items-center gap-4">
            <ListenButtons text={MIC_PHRASE} size="md" />
            <p className="text-left text-2xl font-black">&ldquo;{MIC_PHRASE}&rdquo;</p>
          </div>
          <MicButton status={capture.status} level={capture.level} onStart={run} onStop={capture.stop} />
          <p className="min-h-6 font-bold text-muted">
            {capture.status === "listening"
              ? capture.interim || "Listening…"
              : capture.status === "starting"
                ? "Allow microphone access when your browser asks."
                : heard
                  ? ""
                  : "Tap the mic and speak"}
          </p>
          {error && <InlineError>{CAPTURE_ERROR_TEXT[error]}</InlineError>}
          {heard && capture.status === "idle" && (
            <div className="flex w-full items-center gap-3 rounded-2xl bg-good-soft p-4 text-left animate-rise">
              <CircleCheck className="size-8 shrink-0 text-good" />
              <div>
                <p className="font-black text-good-dark">Your mic works! First score: {heard.score}%</p>
                <p className="text-sm font-semibold text-good-dark/80">We heard &ldquo;{heard.text}&rdquo;</p>
              </div>
            </div>
          )}
          <p className="text-xs font-semibold text-muted">
            Tip: use headphones with a mic in a quiet room for the most accurate scores.
          </p>
        </div>
      )}
    </>
  );
}
