"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Ear, Lightbulb, MessageCircle, MoveDownRight, MoveUpRight, Timer, Volume2 } from "lucide-react";
import type {
  ChoiceExercise,
  IntonationExercise,
  ListenExercise,
  OddExercise,
  PhraseExercise,
  SessionMode,
  StressExercise,
  TalkExercise,
  WordExercise,
} from "@accent-quest/core/types";
import type { SessionItem } from "@accent-quest/core/session";
import {
  scoreIntonation,
  scoreLabel,
  scorePhrase,
  scoreWord,
  type SpeechScore,
} from "@accent-quest/core/scoring";
import { analyzeContour } from "@accent-quest/core/pitch";
import { assessIntonation, assessPhrase, assessTalk, assessWord } from "@accent-quest/core/assessment";
import type { ItemResult } from "@accent-quest/core/progress";

/**
 * Everything recorded about one exercise besides its score. `transcript` and `question`
 * (talk items) stay in the browser: they feed the AI interviewer's next question only.
 */
export type ItemMeta = Omit<ItemResult, "exerciseId" | "score"> & { transcript?: string; question?: string };
import { speak, stopSpeaking } from "@/lib/tts";
import {
  CAPTURE_ERROR_TEXT,
  type CaptureError,
  type useSpeechCapture,
} from "@/hooks/useSpeechCapture";
import { ListenButtons, MicButton, PlayYours } from "../audio";
import { Button, cx } from "../ui";
import { Footer, InlineError } from "./Footer";
import { Instruction, ScoreBadge, toneFor } from "./parts";
import { AnswerCard, DeliverCard, ReframeCard } from "./ConfidentCards";
import { SCENARIO_BY_ID } from "@accent-quest/core/roleplay";
import { PitchGraph } from "./PitchGraph";
import { apiFetch } from "@/lib/api";

export const RETRY_PENALTY = 10;

type Capture = ReturnType<typeof useSpeechCapture>;

export interface ExerciseProps {
  item: SessionItem;
  mode: SessionMode;
  capture: Capture;
  /** Earlier talk answers in this session (for the AI interviewer). */
  history?: { question: string; answer: string }[];
  /** Score plus what was measured (stored with the session; notes go to the AI coach). */
  onDone: (score: number, meta?: ItemMeta) => void;
}

export function ExerciseView(props: ExerciseProps) {
  switch (props.item.ex.kind) {
    case "listen":
      return <ListenCard {...props} ex={props.item.ex} />;
    case "choice":
      return <ChoiceCard {...props} ex={props.item.ex} />;
    case "stress":
      return <StressCard {...props} ex={props.item.ex} />;
    case "word":
    case "phrase":
    case "intonation":
      return <SpeakCard {...props} ex={props.item.ex} />;
    case "talk":
      // Clear & Confident role-plays are scored for how clearly and confidently you speak.
      if (props.item.roleplay && SCENARIO_BY_ID[props.item.roleplay]?.track === "confident") return <AnswerCard {...props} />;
      return <TalkCard {...props} ex={props.item.ex} />;
    case "odd":
      return <OddCard {...props} ex={props.item.ex} />;
    case "answer":
      return <AnswerCard {...props} />;
    case "deliver":
      return <DeliverCard {...props} ex={props.item.ex} />;
    case "reframe":
      return <ReframeCard {...props} ex={props.item.ex} />;
  }
}

/** Odd one out: tap each word to hear it, then pick the one with a different sound. */
function OddCard({ onDone, ex }: ExerciseProps & { ex: OddExercise }) {
  const flow = useCheckFlow(ex.answer);
  const [heard, setHeard] = useState<Set<number>>(new Set());
  const play = (i: number) => {
    speak(ex.words[i]);
    setHeard((h) => new Set(h).add(i));
  };
  return (
    <>
      <Instruction icon={<Ear className="size-7 text-sky-600" />}>Which one sounds different?</Instruction>
      <p className="-mt-3 mb-5 text-sm font-semibold text-muted">Tap each word to hear it. Two share a sound; one doesn&apos;t.</p>
      <div className="grid grid-cols-3 gap-3">
        {ex.words.map((w, i) => (
          <Option
            key={w}
            state={flow.stateOf(i)}
            onClick={() => {
              play(i);
              if (!flow.checked) flow.setPicked(i);
            }}
            className="flex flex-col items-center gap-2 py-5 text-center text-xl"
          >
            <Volume2 className={cx("size-6", heard.has(i) ? "text-sky-600" : "text-muted")} />
            {w}
          </Option>
        ))}
      </div>
      <CheckFooter
        flow={flow}
        onDone={onDone}
        detail={ex.explain}
        wrongNote={(picked) => `picked “${ex.words[picked]}” instead of “${ex.words[ex.answer]}” as the odd one out`}
      />
    </>
  );
}

/* ---------------- shared bits ---------------- */


type OptionState = "idle" | "selected" | "correct" | "wrong" | "dim";

function Option({
  state,
  onClick,
  children,
  className,
}: {
  state: OptionState;
  onClick: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        "btn3d rounded-2xl border-2 px-4 py-4 text-left font-bold transition-colors",
        state === "idle" &&
          "border-line bg-white text-ink [--shade:var(--color-line)] hover:bg-canvas",
        state === "selected" &&
          "border-brand bg-brand-soft text-brand [--shade:var(--color-brand)]",
        state === "correct" &&
          "border-good bg-good-soft text-good-dark [--shade:var(--color-good)]",
        state === "wrong" &&
          "animate-shake border-bad bg-bad-soft text-bad-dark [--shade:var(--color-bad)]",
        state === "dim" &&
          "border-line bg-white text-muted opacity-60 [--shade:var(--color-line)]",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Select → Check → Continue flow shared by the non-speaking exercises. */
function useCheckFlow(correctIndex: number) {
  const [picked, setPicked] = useState<number | null>(null);
  const [checked, setChecked] = useState(false);
  const stateOf = (i: number): OptionState => {
    if (!checked) return picked === i ? "selected" : "idle";
    if (i === correctIndex) return "correct";
    if (i === picked) return "wrong";
    return "dim";
  };
  return {
    picked,
    setPicked,
    checked,
    setChecked,
    correct: picked === correctIndex,
    stateOf,
  };
}

function CheckFooter({
  flow,
  onDone,
  correctTitle = "Correct!",
  wrongTitle = "Not quite",
  detail,
  wrongNote,
}: {
  flow: ReturnType<typeof useCheckFlow>;
  onDone: (score: number, meta?: ItemMeta) => void;
  correctTitle?: string;
  wrongTitle?: string;
  detail?: ReactNode;
  /** What the learner got wrong, for the AI coach. */
  wrongNote?: (picked: number) => string;
}) {
  if (!flow.checked) {
    return (
      <Footer>
        <Button
          size="lg"
          disabled={flow.picked === null}
          onClick={() => flow.setChecked(true)}
        >
          Check
        </Button>
      </Footer>
    );
  }
  return (
    <Footer
      tone={flow.correct ? "good" : "bad"}
      title={flow.correct ? correctTitle : wrongTitle}
      detail={detail}
    >
      <Button
        size="lg"
        variant={flow.correct ? "good" : "bad"}
        onClick={() =>
          onDone(flow.correct ? 100 : 0, {
            tries: 1,
            engine: "none",
            notes:
              flow.correct || flow.picked === null || !wrongNote
                ? []
                : [wrongNote(flow.picked)],
          })
        }
        autoFocus
      >
        Continue
      </Button>
    </Footer>
  );
}

/* ---------------- listening: minimal pairs ---------------- */

function ListenCard({
  item,
  onDone,
  ex,
}: ExerciseProps & { ex: ListenExercise }) {
  const target = item.target ?? 0;
  const flow = useCheckFlow(target);
  return (
    <>
      <Instruction
        icon={<Ear className="size-8 text-sky-500" strokeWidth={2.6} />}
      >
        Which word do you hear?
      </Instruction>
      <div className="mb-8 flex justify-center">
        <ListenButtons text={ex.pair[target]} autoPlay />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        {ex.pair.map((w, i) => (
          <Option
            key={w}
            state={flow.stateOf(i)}
            onClick={() => (flow.checked ? speak(w) : flow.setPicked(i))}
            className="flex flex-col items-center gap-1 py-6 text-center"
          >
            <span className="text-3xl font-black">{w}</span>
            {ex.ipa && (
              <span className="ipa text-base font-semibold opacity-70">
                {ex.ipa[i]}
              </span>
            )}
          </Option>
        ))}
      </div>
      {flow.checked && (
        <p className="mt-4 text-center text-sm font-bold text-muted">
          Tap either word to hear the difference.
        </p>
      )}
      <CheckFooter
        flow={flow}
        onDone={onDone}
        wrongNote={(p) =>
          `listening: chose “${ex.pair[p]}” when the word was “${ex.pair[target]}”`
        }
        detail={
          <>
            You heard <b>&ldquo;{ex.pair[target]}&rdquo;</b>
            {ex.ipa && <span className="ipa"> {ex.ipa[target]}</span>}
          </>
        }
      />
    </>
  );
}

/* ---------------- quiz ---------------- */

function ChoiceCard({ onDone, ex }: ExerciseProps & { ex: ChoiceExercise }) {
  const flow = useCheckFlow(ex.answer);
  return (
    <>
      <Instruction>{ex.question}</Instruction>
      {ex.audioText && (
        <div className="mb-6">
          <ListenButtons text={ex.audioText} size="md" />
        </div>
      )}
      <div className="grid gap-3">
        {ex.options.map((o, i) => (
          <Option
            key={o}
            state={flow.stateOf(i)}
            onClick={() => !flow.checked && flow.setPicked(i)}
            className="flex items-center gap-3"
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border-2 border-current/25 text-sm font-black">
              {i + 1}
            </span>
            <span className="text-lg">{o}</span>
          </Option>
        ))}
      </div>
      <CheckFooter
        flow={flow}
        onDone={onDone}
        detail={ex.explain}
        wrongNote={(p) =>
          `quiz: answered “${ex.options[p]}”; correct is “${ex.options[ex.answer]}”`
        }
      />
    </>
  );
}

/* ---------------- word stress ---------------- */

function StressCard({
  item,
  onDone,
  ex,
}: ExerciseProps & { ex: StressExercise }) {
  const flow = useCheckFlow(ex.stressed);
  const display = ex.syllables
    .map((s, i) => (i === ex.stressed ? s.toUpperCase() : s))
    .join("·");
  return (
    <>
      <Instruction>Which syllable is stressed?</Instruction>
      <div className="mb-8 flex flex-col items-center gap-4">
        <ListenButtons key={item.key} text={ex.audioText ?? ex.word} autoPlay />
        {ex.label && (
          <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-amber-700">
            {ex.label}
          </span>
        )}
        {ex.audioText && (
          <p className="text-sm font-bold text-muted">
            &ldquo;{ex.audioText}&rdquo;
          </p>
        )}
      </div>
      <div className="flex flex-wrap justify-center gap-2 sm:gap-3">
        {ex.syllables.map((s, i) => (
          <Option
            key={i}
            state={flow.stateOf(i)}
            onClick={() => !flow.checked && flow.setPicked(i)}
            className="min-w-20 text-center text-2xl font-black"
          >
            {s}
          </Option>
        ))}
      </div>
      <CheckFooter
        flow={flow}
        onDone={onDone}
        wrongNote={(p) =>
          `word stress: stressed “${ex.syllables[p]}” instead of ${display}`
        }
        detail={
          <>
            It&apos;s <b className="tracking-wide">{display}</b>
          </>
        }
      />
    </>
  );
}

/* ---------------- speaking ---------------- */

interface Attempt {
  result: SpeechScore;
  audioUrl: string | null;
}


function SpeakCard({
  item,
  mode,
  capture,
  onDone,
  ex,
}: ExerciseProps & { ex: WordExercise | PhraseExercise | IntonationExercise }) {
  const text = ex.kind === "word" ? ex.word : ex.text;
  // Check-ups and quick checks measure where you are on new material: one try, your own
  // way of saying it (no model to copy), no coaching hints. "Copy it" items are the
  // exception: the model plays first and you copy it straight away.
  const shadow = !!item.shadow;
  const oneTry = mode === "checkup" || item.role === "check";
  const checkup = oneTry;
  const hideModel = oneTry && !shadow;
  const maxAttempts = oneTry ? 1 : mode === "exam" ? 2 : 3;
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [error, setError] = useState<CaptureError | null>(null);
  const last = attempts[attempts.length - 1];
  const counted = attempts.reduce(
    (best, a, i) => Math.max(best, a.result.score - RETRY_PENALTY * i),
    0,
  );
  const busy = capture.status !== "idle";
  const canRetry =
    last && attempts.length < maxAttempts && last.result.score < 95;

  async function record() {
    setError(null);
    stopSpeaking();
    const res = await capture.start(text);
    if (res.error) {
      setError(res.error);
      return;
    }
    const a = res.assessment;
    const result = a
      ? ex.kind === "word"
        ? assessWord(ex.word, ex.contrast, a)
        : ex.kind === "phrase"
          ? assessPhrase(ex.text, a)
          : assessIntonation(ex.text, ex.pattern, a, analyzeContour(res.pitch))
      : ex.kind === "word"
        ? scoreWord(ex.word, ex.contrast, res.alternatives)
        : ex.kind === "phrase"
          ? scorePhrase(ex.text, res.alternatives)
          : scoreIntonation(
              ex.text,
              ex.pattern,
              res.alternatives,
              analyzeContour(res.pitch),
            );
    setAttempts((a) => [...a, { result, audioUrl: res.audioUrl }]);
  }

  const instruction = shadow
    ? "Listen, then copy it exactly"
    : ex.kind === "word"
      ? "Say this word"
      : ex.kind === "phrase"
        ? checkup
          ? "Read this out loud"
          : "Repeat after the model"
        : checkup
          ? "Say it naturally, like you mean it"
          : "Say it with the right melody";

  return (
    <>
      <Instruction>{instruction}</Instruction>

      <div className="rounded-3xl border-2 border-line bg-white p-5 sm:p-7">
        <div className="flex items-start gap-4 sm:gap-6">
          {/* In a check-up we want your own pronunciation, not an imitation of the model. */}
          {!hideModel && (
            <ListenButtons text={text} size="md" autoPlay={shadow ? (mode === "checkup" ? true : "slow") : false} />
          )}
          <div className="min-w-0 flex-1 pt-1">
            {ex.kind === "word" ? (
              <>
                <p className="text-4xl font-black tracking-tight sm:text-5xl">
                  {ex.word}
                </p>
                {ex.ipa && (
                  <p className="ipa mt-1 text-lg text-muted">{ex.ipa}</p>
                )}
              </>
            ) : (
              <p className="text-2xl font-black leading-snug sm:text-3xl">
                {last?.result.words
                  ? last.result.words.map((w, i) => (
                      <span
                        key={i}
                        className={cx(
                          w.status === "ok" && "text-good-dark",
                          w.status !== "ok" &&
                            "text-bad underline decoration-wavy decoration-2 underline-offset-4",
                        )}
                        title={
                          w.note ??
                          (w.heard
                            ? `Heard: ${w.heard}`
                            : w.status === "missed"
                              ? "Missed"
                              : undefined)
                        }
                      >
                        {w.word}{" "}
                      </span>
                    ))
                  : text}
                {ex.kind === "intonation" &&
                  !checkup &&
                  (ex.pattern === "rise" ? (
                    <MoveUpRight
                      className="ml-1 inline size-8 text-brand"
                      strokeWidth={3}
                    />
                  ) : (
                    <MoveDownRight
                      className="ml-1 inline size-8 text-brand"
                      strokeWidth={3}
                    />
                  ))}
              </p>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2 empty:hidden">
          {!checkup && ex.kind !== "intonation" && ex.hint && (
            <span className="rounded-full bg-brand-soft px-3 py-1 text-sm font-bold text-brand">
              🗣 {ex.hint}
            </span>
          )}
          {!checkup && ex.kind === "word" && ex.contrast && (
            <span className="rounded-full bg-canvas px-3 py-1 text-sm font-bold text-muted">
              not &ldquo;{ex.contrast}&rdquo;
            </span>
          )}
          {!checkup && ex.kind === "intonation" && (
            <span className="rounded-full bg-brand-soft px-3 py-1 text-sm font-bold text-brand">
              {ex.pattern === "rise"
                ? "Voice goes UP at the end ↗"
                : "Voice goes DOWN at the end ↘"}
            </span>
          )}
        </div>
        {!checkup && ex.tip && (
          <p className="mt-3 flex items-start gap-2 text-sm font-semibold text-ink-soft">
            <Lightbulb className="mt-0.5 size-4 shrink-0 text-gold-dark" />{" "}
            {ex.tip}
          </p>
        )}
      </div>

      <div className="mt-6 flex flex-col items-center gap-2">
        <MicButton
          status={capture.status}
          level={capture.level}
          onStart={record}
          onStop={capture.stop}
          disabled={!!last && !canRetry}
        />
        <p className="min-h-6 max-w-md text-center text-base font-bold text-muted">
          {capture.status === "listening"
            ? capture.interim || "Listening…"
            : capture.status === "processing"
              ? "Scoring…"
              : capture.status === "starting"
                ? "Getting the mic ready…"
                : last
                  ? canRetry
                    ? `Attempt ${attempts.length} of ${maxAttempts} — tap to try again`
                    : ""
                  : "Tap the mic and speak"}
        </p>
      </div>

      {error && (
        <div className="mx-auto mt-2 max-w-md">
          <InlineError>{CAPTURE_ERROR_TEXT[error]}</InlineError>
        </div>
      )}

      {last && !busy && (
        <div className="mx-auto mt-4 flex max-w-xl flex-col gap-3 animate-rise">
          <div className="flex flex-wrap items-center justify-center gap-3">
            <ScoreBadge score={last.result.score} />
            {last.audioUrl && <PlayYours url={last.audioUrl} />}
          </div>
          {/* Azure scores against the target text and echoes it back, so "We heard" would mislead. */}
          {last.result.heard && last.result.engine !== "azure" && (
            <p className="text-center text-sm font-semibold text-muted">
              We heard:{" "}
              <span className="text-ink-soft">
                &ldquo;{last.result.heard.trim()}&rdquo;
              </span>
            </p>
          )}
          {last.result.subscores && <Subscores s={last.result.subscores} />}
          {last.result.details?.length ? (
            <ul className="grid gap-2">
              {last.result.details.map((d) => (
                <IssueCard key={d.what} detail={d} />
              ))}
            </ul>
          ) : (
            !!last.result.issues?.length && (
              <ul className="grid gap-1.5 rounded-2xl bg-canvas p-3">
                {last.result.issues.map((issue) => (
                  <li key={issue} className="flex items-start gap-2 text-sm font-bold text-ink-soft">
                    <span className="mt-1.5 size-2 shrink-0 rounded-full bg-bad" />
                    <span>{issue}</span>
                  </li>
                ))}
              </ul>
            )
          )}
          {last.result.intonation && (
            <PitchGraph
              analysis={last.result.intonation}
              expected={last.result.intonation.expected}
            />
          )}
        </div>
      )}

      {!last ? (
        <Footer
          detail={
            shadow
              ? "Listen to the model, then copy it straight away: same speed, same melody."
              : checkup
                ? "Tap the mic and say it your usual way. One try, no pressure."
                : "Listen first, then tap the mic and say it out loud."
          }
        >
          <Button
            variant="outline"
            size="lg"
            disabled={busy}
            onClick={() => onDone(0, { tries: 0, engine: "none", notes: ["skipped"] })}
          >
            Skip
          </Button>
        </Footer>
      ) : (
        <Footer
          tone={busy ? "neutral" : toneFor(last.result.score)}
          title={busy ? undefined : `${scoreLabel(last.result.score).label}!`}
          detail={
            busy ? undefined : (
              <>
                {last.result.message}
                {attempts.length > 1 && (
                  <span className="opacity-80"> · counts as {counted}</span>
                )}
              </>
            )
          }
        >
          {canRetry && (
            <Button
              variant="outline"
              size="lg"
              disabled={busy}
              onClick={record}
            >
              Retry
            </Button>
          )}
          <Button
            size="lg"
            variant={
              busy
                ? "primary"
                : toneFor(last.result.score) === "bad"
                  ? "bad"
                  : toneFor(last.result.score) === "ok"
                    ? "gold"
                    : "good"
            }
            disabled={busy}
            onClick={() => onDone(counted, metaFor(attempts))}
          >
            Continue
          </Button>
        </Footer>
      )}
    </>
  );
}

/** One problem, explained so a learner can act on it: what happened, how to fix it, hear it right. */
function IssueCard({ detail }: { detail: NonNullable<SpeechScore["details"]>[number] }) {
  return (
    <li className="rounded-2xl border-2 border-bad/15 bg-bad-soft/40 p-3 text-left">
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={() => speak(detail.word)}
          aria-label={`Hear “${detail.word}” said correctly`}
          title={`Hear “${detail.word}”`}
          className="btn3d flex size-9 shrink-0 items-center justify-center rounded-xl bg-sky-500 text-white [--shade:var(--color-sky-700)]"
        >
          <Volume2 className="size-5" strokeWidth={2.4} />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-black text-ink">{detail.what}</p>
          {detail.fix && (
            <p className="mt-1.5 flex items-start gap-1.5 text-sm font-semibold text-ink-soft">
              <Lightbulb className="mt-0.5 size-4 shrink-0 text-gold-dark" />
              <span>{detail.fix}</span>
            </p>
          )}
        </div>
        {detail.ipa && <span className="ipa shrink-0 pt-0.5 text-xs text-muted">{detail.ipa}</span>}
      </div>
    </li>
  );
}

const SUBSCORE_LABELS = [
  ["accuracy", "Sounds"],
  ["fluency", "Fluency"],
  ["prosody", "Rhythm & melody"],
  ["completeness", "Complete"],
] as const;

/** Azure's breakdown: which part of speaking needs work. */
function Subscores({ s }: { s: NonNullable<SpeechScore["subscores"]> }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {SUBSCORE_LABELS.map(([key, label]) => {
        const v = s[key];
        if (v === null) return null;
        return (
          <div key={key} className="rounded-xl bg-canvas px-3 py-2">
            <div className="flex items-baseline justify-between gap-1">
              <span className="text-[11px] font-black uppercase tracking-wide text-muted">
                {label}
              </span>
              <span className="text-sm font-black text-ink">{v}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line">
              <div
                className={cx(
                  "h-full rounded-full",
                  v >= 85 ? "bg-good" : v >= 60 ? "bg-gold" : "bg-bad",
                )}
                style={{ width: `${v}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** What gets stored for a speaking exercise: the attempt that counted, and how many tries it took. */
function metaFor(attempts: Attempt[]): ItemMeta {
  let best = 0;
  attempts.forEach((a, i) => {
    if (a.result.score - RETRY_PENALTY * i > attempts[best].result.score - RETRY_PENALTY * best) best = i;
  });
  const r = attempts[best].result;
  return {
    tries: attempts.length,
    engine: r.engine ?? "browser",
    notes: r.issues ?? [],
    subscores: r.subscores,
    issues: r.found,
    phonemes: r.phonemes,
    rhythm: r.rhythm,
    speech: r.speech,
    quality: r.quality,
  };
}

/* ---------------- free talk ---------------- */

const TALK_TARGET_SECONDS = 30;

/**
 * Answer a question in your own words (free speech). Azure scores it without a script:
 * sounds, fluency, rhythm and melody in real speech. In the full check-up the AI
 * interviewer asks a follow-up based on what you said before.
 */
function TalkCard({ item, capture, onDone, ex, history }: ExerciseProps & { ex: TalkExercise }) {
  // Role-play lines and interview follow-ups come from the AI; the written line is the fallback.
  const fallback = item.prompt ?? ex.prompt;
  const live = (item.interview || item.roleplay) && !!history?.length;
  const [question, setQuestion] = useState<string | null>(live ? null : fallback);
  const [result, setResult] = useState<{ score: SpeechScore; audioUrl: string | null; transcript: string } | null>(null);
  const [error, setError] = useState<CaptureError | null>(null);
  const [seconds, setSeconds] = useState(0);
  const busy = capture.status !== "idle";

  // The interviewer's follow-up, or the written question if it's unavailable.
  useEffect(() => {
    if (question !== null) return;
    let active = true;
    const timer = window.setTimeout(() => active && setQuestion(fallback), 8000);
    const request = item.roleplay
      ? { url: "/roleplay", body: { scenario: item.roleplay, turns: history!.map((h) => ({ ai: h.question, learner: h.answer })) } }
      : { url: "/interview", body: { turns: history!.slice(-3) } };
    apiFetch(request.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request.body) })
      .then((r) => (r.ok ? (r.json() as Promise<{ question: string }>) : Promise.reject()))
      .then((d) => active && setQuestion(d.question))
      .catch(() => active && setQuestion(fallback))
      .finally(() => window.clearTimeout(timer));
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [question, fallback, history, item.roleplay]);

  useEffect(() => {
    if (capture.status !== "listening") return;
    const t = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [capture.status]);

  async function record() {
    setError(null);
    setSeconds(0);
    stopSpeaking();
    const res = await capture.start(undefined, { freeSpeech: true });
    if (res.error || !res.assessment) {
      setError(res.error ?? "other");
      return;
    }
    setResult({ score: assessTalk(res.assessment, res.pitch), audioUrl: res.audioUrl, transcript: res.assessment.text });
  }

  const done = () => {
    if (!result) return;
    const r = result.score;
    onDone(r.score, {
      tries: 1,
      engine: "azure",
      notes: r.issues ?? [],
      subscores: r.subscores,
      issues: r.found,
      phonemes: r.phonemes,
      rhythm: r.rhythm,
      speech: r.speech,
      quality: r.quality,
      transcript: result.transcript.slice(0, 1200),
      question: question ?? fallback,
    });
  };

  const m = result?.score.speech;
  return (
    <>
      <Instruction icon={<MessageCircle className="size-7 text-violet-600" />}>{item.section && item.ex.id.includes("roleplay") ? "Your turn" : "Answer out loud"}</Instruction>
      <div className="rounded-3xl border-2 border-violet-200 bg-violet-50 p-5 sm:p-7">
        {question === null ? (
          <p className="animate-pulse text-xl font-black text-violet-700">Thinking of a question…</p>
        ) : (
          <div className="flex items-start gap-4">
            <ListenButtons text={question} size="md" autoPlay />
            <p className="min-w-0 flex-1 pt-1 text-2xl font-black leading-snug text-ink sm:text-3xl">{question}</p>
          </div>
        )}
        <p className="mt-4 text-sm font-bold text-violet-800">
          Talk for 30 seconds to a minute, in your own words. There are no wrong answers — we&apos;re listening to how you
          speak, not what you say.
        </p>
      </div>

      <div className="mt-6 flex flex-col items-center gap-2">
        <MicButton
          status={capture.status}
          level={capture.level}
          onStart={record}
          onStop={capture.stop}
          disabled={!!result || question === null}
        />
        <p className="min-h-6 max-w-md text-center text-base font-bold text-muted">
          {capture.status === "listening" ? (
            <span className="inline-flex items-center gap-1.5">
              <Timer className="size-4" /> {seconds}s
              {seconds < TALK_TARGET_SECONDS ? " — keep going…" : " — tap stop when you're done"}
            </span>
          ) : capture.status === "processing" ? (
            "Scoring…"
          ) : capture.status === "starting" ? (
            "Getting the mic ready…"
          ) : result ? (
            ""
          ) : (
            "Tap the mic and start talking"
          )}
        </p>
        {capture.status === "listening" && capture.interim && (
          <p className="max-w-lg text-center text-sm font-semibold text-ink-soft">“…{capture.interim.slice(-140)}”</p>
        )}
      </div>

      {error && (
        <div className="mx-auto mt-2 max-w-md">
          <InlineError>
            {error === "unsupported" ? "Free-speech scoring needs the Azure scoring service, which isn't available right now." : CAPTURE_ERROR_TEXT[error]}
          </InlineError>
        </div>
      )}

      {result && !busy && (
        <div className="mx-auto mt-4 flex max-w-xl flex-col gap-3 animate-rise">
          <div className="flex flex-wrap items-center justify-center gap-3">
            <ScoreBadge score={result.score.score} />
            {result.audioUrl && <PlayYours url={result.audioUrl} />}
          </div>
          {m && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                ["Pace", `${m.wpm} wpm`],
                ["Pauses", `${m.pausesPerMin}/min`],
                ["Clear words", `${m.clarity}%`],
                ["Rhythm", m.rhythm === null ? "–" : `${m.rhythm}`],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl bg-canvas px-3 py-2">
                  <p className="text-[11px] font-black uppercase tracking-wide text-muted">{label}</p>
                  <p className="text-sm font-black text-ink">{value}</p>
                </div>
              ))}
            </div>
          )}
          {result.score.details?.length ? (
            <ul className="grid gap-2">
              {result.score.details.map((d) => (
                <IssueCard key={d.what} detail={d} />
              ))}
            </ul>
          ) : null}
        </div>
      )}

      {!result ? (
        <Footer detail="Answer naturally. Tap stop when you're done.">
          <Button variant="outline" size="lg" disabled={busy} onClick={() => onDone(0, { tries: 0, engine: "none", notes: ["skipped"] })}>
            Skip
          </Button>
        </Footer>
      ) : (
        <Footer tone={toneFor(result.score.score)} title={`${scoreLabel(result.score.score).label}!`} detail={result.score.message}>
          <Button size="lg" variant="good" onClick={done}>
            Continue
          </Button>
        </Footer>
      )}
    </>
  );
}
