"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Lightbulb, Megaphone, MessageSquareQuote, Scissors, Target, Timer, Wand2 } from "lucide-react";
import type { AnswerExercise, DeliverExercise, ReframeExercise } from "@accent-quest/core/types";
import { speechMetrics } from "@accent-quest/core/assessment";
import {
  AREA,
  AREA_LABEL,
  endingsOf,
  markTranscript,
  pausesAtMarks,
  scoreSpeaking,
  type Judge,
  type SpeakingKind,
  type SpeakingResult,
} from "@accent-quest/core/speaking";
import { scoreLabel } from "@accent-quest/core/scoring";
import { spokenText } from "@accent-quest/core/confident";
import { stopSpeaking } from "@/lib/tts";
import { CAPTURE_ERROR_TEXT, FREE_SPEECH_MAX_MS, type CaptureError, type CaptureResult } from "@/hooks/useSpeechCapture";
import { ListenButtons, MicButton, PlayYours } from "../audio";
import { Button, cx } from "../ui";
import { Footer, InlineError } from "./Footer";
import { Instruction, ScoreBadge, toneFor } from "./parts";
import { RETRY_PENALTY, type ExerciseProps } from "./exercises";
import { apiFetch } from "@/lib/api";

/*
 * Clear & Confident exercises. Each records free speech (Azure: timing, pace, melody), then
 * asks the server for a word-for-word transcript (so "um" and "uh" count) and, for questions,
 * Claude's structure labels. The score itself is computed here by fixed rules
 * (lib/speaking.ts), so it's instant once the transcript is back.
 */

interface Attempt {
  result: SpeakingResult;
  transcript: string;
  verbatim: boolean;
  judge: Judge | null;
  audioUrl: string | null;
  speech: ReturnType<typeof speechMetrics>;
}

/** The voice service reads at most this many characters at once. */
const MAX_TTS_CHARS = 300;

const AREA_ORDER = [AREA.point, AREA.concise, AREA.hedges, AREA.fillers, AREA.pace, AREA.endings, AREA.variety];
const MAX_TRIES = 3;

/** Record, transcribe and score one attempt. */
function useSpeakingAttempt(
  props: ExerciseProps,
  opts: { kind: SpeakingKind; focus: string | null; prompt?: string; limit?: number; weak?: string; model?: string; script?: string },
) {
  const { capture } = props;
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [error, setError] = useState<CaptureError | null>(null);
  const [reading, setReading] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const maxMs = Math.min(FREE_SPEECH_MAX_MS, opts.limit ? (opts.limit + 20) * 1000 : 45_000);

  // Count up while recording; stop on our own well past the limit.
  const { status, stop } = capture;
  useEffect(() => {
    if (status !== "listening") return;
    const started = Date.now();
    const t = window.setInterval(() => {
      const ms = Date.now() - started;
      setSeconds(Math.floor(ms / 1000));
      if (ms >= maxMs) stop();
    }, 250);
    return () => window.clearInterval(t);
  }, [status, stop, maxMs]);

  async function analyse(res: CaptureResult): Promise<Attempt> {
    const a = res.assessment!;
    const metrics = speechMetrics(a, res.pitch);
    const endings = endingsOf(a.words, res.pitch);
    const marks = opts.script?.includes(" / ") ? pausesAtMarks(opts.script, a.words) : null;
    let server: { transcript: string | null; judge: Judge | null } | null = null;
    try {
      const form = new FormData();
      if (res.audioUrl) form.append("audio", await fetch(res.audioUrl).then((r) => r.blob()), "answer");
      form.append("kind", opts.kind);
      form.append("seconds", String(metrics?.seconds ?? 0));
      form.append("fallback", a.text.slice(0, 2000));
      if (opts.prompt) form.append("prompt", opts.prompt.slice(0, 400));
      if (opts.limit) form.append("limit", String(opts.limit));
      const r = await apiFetch("/speaking", { method: "POST", body: form });
      if (r.ok) server = (await r.json()) as { transcript: string | null; judge: Judge | null };
    } catch {
      // Score with what we have.
    }
    const transcript = server?.transcript || a.text;
    const result = scoreSpeaking({
      kind: opts.kind,
      focus: opts.focus,
      transcript,
      verbatim: !!server?.transcript,
      metrics,
      endings,
      judge: server?.judge ?? null,
      limit: opts.limit,
      weak: opts.weak,
      model: opts.model,
      marks,
    });
    if (isLowAudio(a)) result.quality = "low";
    return { result, transcript, verbatim: !!server?.transcript, judge: server?.judge ?? null, audioUrl: res.audioUrl, speech: metrics };
  }

  async function record() {
    setError(null);
    setSeconds(0);
    stopSpeaking();
    const res = await capture.start(undefined, { freeSpeech: true });
    if (res.error || !res.assessment) {
      setError(res.error ?? "other");
      return;
    }
    setReading(true);
    try {
      const attempt = await analyse(res);
      setAttempts((xs) => [...xs, attempt]);
    } finally {
      setReading(false);
    }
  }

  const busy = capture.status !== "idle" || reading;
  const last = attempts.at(-1) ?? null;
  // The attempt that counts: best score after the retry penalty.
  const best = attempts.reduce<{ i: number; v: number } | null>((acc, at, i) => {
    const v = at.result.score - RETRY_PENALTY * i;
    return !acc || v > acc.v ? { i, v } : acc;
  }, null);

  const finish = (question?: string) => {
    if (!best) return;
    const at = attempts[best.i];
    const r = at.result;
    props.onDone(Math.max(0, best.v), {
      tries: attempts.length,
      engine: "azure",
      notes: [r.message, ...(at.judge ? [at.judge.tip] : [])].slice(0, 4),
      speech: at.speech ?? undefined,
      quality: r.quality,
      areas: r.quality === "low" ? undefined : r.areas,
      transcript: at.transcript.slice(0, 1200),
      question,
    });
  };

  return { attempts, last, error, reading, seconds, busy, record, finish };
}

const isLowAudio = (a: NonNullable<CaptureResult["assessment"]>) =>
  (typeof a.snr === "number" && a.snr < 10) || (typeof a.confidence === "number" && a.confidence < 0.35);

/* ---------------- result pieces ---------------- */

function AreaChips({ areas, focus }: { areas: Record<string, number>; focus: string | null }) {
  const ids = AREA_ORDER.filter((id) => areas[id] !== undefined);
  if (!ids.length) return null;
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {ids.map((id) => {
        const tone = toneFor(areas[id]);
        return (
          <div
            key={id}
            className={cx(
              "flex items-center justify-between gap-2 rounded-xl px-3 py-2",
              id === focus ? "ring-2 ring-violet-400" : "",
              tone === "good" ? "bg-good-soft" : tone === "ok" ? "bg-gold-soft" : "bg-bad-soft",
            )}
          >
            <span className="text-xs font-black uppercase tracking-wide text-ink-soft">{AREA_LABEL[id]}</span>
            <span className={cx("text-sm font-black", tone === "good" ? "text-good-dark" : tone === "ok" ? "text-gold-dark" : "text-bad-dark")}>
              {areas[id]}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function Transcript({ attempt }: { attempt: Attempt }) {
  const parts = markTranscript(attempt.transcript);
  const r = attempt.result;
  return (
    <div className="rounded-2xl border-2 border-line bg-white p-4">
      <p className="mb-2 flex flex-wrap items-center gap-2 text-xs font-black uppercase tracking-wide text-muted">
        What you said
        {r.fillers.length > 0 && <span className="rounded-md bg-bad-soft px-1.5 py-0.5 text-bad-dark normal-case">fillers</span>}
        {r.hedges.length > 0 && <span className="rounded-md bg-gold-soft px-1.5 py-0.5 text-gold-dark normal-case">softeners</span>}
      </p>
      <p className="text-base font-semibold leading-relaxed text-ink">
        {parts.map((p, i) => (
          <Fragment key={i}>
            {i > 0 && " "}
            {p.tag ? (
              <mark className={cx("rounded px-0.5", p.tag === "filler" ? "bg-bad-soft text-bad-dark" : "bg-gold-soft text-gold-dark")}>
                {p.text}
              </mark>
            ) : (
              p.text
            )}
          </Fragment>
        ))}
      </p>
      {!attempt.verbatim && (
        <p className="mt-2 text-xs font-semibold text-muted">“Um” and “uh” couldn&apos;t be counted this time, so filler words may be undercounted.</p>
      )}
    </div>
  );
}

function Better({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl bg-violet-50 p-4">
      {text.length <= MAX_TTS_CHARS && <ListenButtons text={text} size="md" />}
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-violet-700">
          {icon}
          {title}
        </p>
        <p className="mt-1 font-bold leading-snug text-ink">{text}</p>
      </div>
    </div>
  );
}

function RecordArea({
  props,
  attempt,
  disabled,
  hint,
  limit,
}: {
  props: ExerciseProps;
  attempt: ReturnType<typeof useSpeakingAttempt>;
  disabled?: boolean;
  hint: string;
  limit?: number;
}) {
  const { capture } = props;
  const { seconds, reading, last } = attempt;
  const over = limit !== undefined && seconds > limit;
  return (
    <div className="mt-6 flex flex-col items-center gap-2">
      {/* After an answer, "Try again" records the next attempt. */}
      <MicButton
        status={capture.status}
        level={capture.level}
        onStart={attempt.record}
        onStop={capture.stop}
        disabled={disabled || attempt.busy || (!!last && capture.status === "idle")}
      />
      <p className="min-h-6 max-w-md text-center text-base font-bold text-muted">
        {capture.status === "listening" ? (
          <span className={cx("inline-flex items-center gap-1.5", over && "text-bad-dark")}>
            <Timer className="size-4" />
            {limit !== undefined ? (over ? `${seconds - limit}s over — wrap up` : `${limit - seconds}s left`) : `${seconds}s`}
            {limit === undefined && " — tap stop when you're done"}
          </span>
        ) : capture.status === "processing" || reading ? (
          "Listening back…"
        ) : capture.status === "starting" ? (
          "Getting the mic ready…"
        ) : last ? (
          ""
        ) : (
          hint
        )}
      </p>
      {capture.status === "listening" && capture.interim && (
        <p className="max-w-lg text-center text-sm font-semibold text-ink-soft">“…{capture.interim.slice(-140)}”</p>
      )}
      {attempt.error && (
        <div className="mx-auto mt-2 max-w-md">
          <InlineError>
            {attempt.error === "unsupported"
              ? "Speaking practice needs the Azure scoring service, which isn't available right now."
              : CAPTURE_ERROR_TEXT[attempt.error]}
          </InlineError>
        </div>
      )}
    </div>
  );
}

function ResultFooter({
  props,
  attempt,
  onContinue,
}: {
  props: ExerciseProps;
  attempt: ReturnType<typeof useSpeakingAttempt>;
  onContinue: () => void;
}) {
  const { last } = attempt;
  const canRetry = props.mode !== "checkup" && props.mode !== "roleplay" && attempt.attempts.length < MAX_TRIES;
  if (!last) {
    return (
      <Footer detail="Take a breath, then speak. Tap stop when you're done.">
        <Button variant="outline" size="lg" disabled={attempt.busy} onClick={() => props.onDone(0, { tries: 0, engine: "none", notes: ["skipped"] })}>
          Skip
        </Button>
      </Footer>
    );
  }
  const low = last.result.quality === "low";
  return (
    <Footer
      tone={low ? "bad" : toneFor(last.result.score)}
      title={low ? "Didn't catch that" : `${scoreLabel(last.result.score).label}!`}
      detail={last.result.message}
    >
      {canRetry && (
        <Button size="lg" variant="outline" disabled={attempt.busy} onClick={() => void attempt.record()}>
          Try again
        </Button>
      )}
      <Button size="lg" variant="good" disabled={attempt.busy} onClick={onContinue}>
        Continue
      </Button>
    </Footer>
  );
}

/* ---------------- answer a question ---------------- */

/**
 * A question with a countdown. Also used for Clear & Confident role-play turns, where the
 * AI character asks the question.
 */
export function AnswerCard(props: ExerciseProps) {
  const { item, history } = props;
  const ex = item.ex.kind === "answer" ? (item.ex as AnswerExercise) : null;
  const fallback = item.prompt ?? (ex ? ex.prompt : item.ex.kind === "talk" ? item.ex.prompt : "");
  const live = !!item.roleplay && !!history?.length;
  const [question, setQuestion] = useState<string | null>(live ? null : fallback);
  // A teaching method may tighten the limit (15-second answers) or add a template on screen.
  const limit = item.limit ?? ex?.seconds ?? 40;
  const focus = item.area ?? (item.ex.id.startsWith("cc-") ? item.ex.id.slice(0, item.ex.id.lastIndexOf("-")) : null);
  const attempt = useSpeakingAttempt(props, { kind: "answer", focus, prompt: question ?? fallback, limit });
  const { last } = attempt;

  // Role-play: the character's next line (the written line if the AI is unavailable).
  useEffect(() => {
    if (question !== null || !item.roleplay) return;
    let active = true;
    const timer = window.setTimeout(() => active && setQuestion(fallback), 8000);
    apiFetch("/roleplay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenario: item.roleplay, turns: history!.map((h) => ({ ai: h.question, learner: h.answer })) }),
    })
      .then((r) => (r.ok ? (r.json() as Promise<{ question: string }>) : Promise.reject()))
      .then((d) => active && setQuestion(d.question))
      .catch(() => active && setQuestion(fallback))
      .finally(() => window.clearTimeout(timer));
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [question, fallback, history, item.roleplay]);

  return (
    <>
      <Instruction icon={<Target className="size-7 text-violet-600" />}>{item.roleplay ? "Your turn" : "Answer out loud"}</Instruction>
      <div className="rounded-3xl border-2 border-violet-200 bg-violet-50 p-5 sm:p-7">
        {question === null ? (
          <p className="animate-pulse text-xl font-black text-violet-700">Thinking…</p>
        ) : (
          <div className="flex items-start gap-4">
            <ListenButtons text={question} size="md" autoPlay={!!item.roleplay} />
            <p className="min-w-0 flex-1 pt-1 text-2xl font-black leading-snug text-ink sm:text-3xl">{question}</p>
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-2 text-sm font-bold">
          {ex?.aim && <span className="rounded-full bg-white px-3 py-1 text-violet-800">🎯 {ex.aim}</span>}
          <span className="rounded-full bg-white px-3 py-1 text-violet-800">⏱ {limit} seconds</span>
        </div>
        {item.frame && (
          <ol className="mt-4 flex flex-wrap items-center gap-2" aria-label="Answer template">
            {item.frame.map((step, i) => (
              <li key={step} className="flex items-center gap-2">
                {i > 0 && <span className="font-black text-violet-400">→</span>}
                <span className="rounded-xl bg-violet-600 px-3 py-1.5 text-sm font-black text-white">
                  {i + 1}. {step}
                </span>
              </li>
            ))}
          </ol>
        )}
        {!last && <p className="mt-3 text-sm font-bold text-violet-800">Think for a moment first. Then lead with your point — and stop when you&apos;ve made it.</p>}
      </div>

      <RecordArea props={props} attempt={attempt} disabled={question === null} hint="Tap the mic and lead with your point" limit={limit} />

      {last && !attempt.busy && (
        <div className="mx-auto mt-4 flex max-w-xl flex-col gap-3 animate-rise">
          <div className="flex flex-wrap items-center justify-center gap-3">
            {last.result.quality !== "low" && <ScoreBadge score={last.result.score} />}
            {last.audioUrl && <PlayYours url={last.audioUrl} />}
            {last.speech && <span className="rounded-xl bg-canvas px-3 py-2 text-sm font-black text-ink-soft">{last.speech.wpm} words/min · {last.speech.seconds}s</span>}
          </div>
          <AreaChips areas={last.result.areas} focus={focus} />
          <Transcript attempt={last} />
          {last.judge?.tighter && <Better icon={<Scissors className="size-3.5" />} title="Your answer, tighter" text={last.judge.tighter} />}
          {last.judge?.tip && (
            <p className="flex items-start gap-2 rounded-2xl bg-canvas p-3 text-sm font-bold text-ink-soft">
              <Lightbulb className="mt-0.5 size-4 shrink-0 text-gold-dark" />
              {last.judge.tip}
            </p>
          )}
          {ex?.model && props.mode !== "checkup" && <Better icon={<MessageSquareQuote className="size-3.5" />} title="One strong answer" text={ex.model} />}
        </div>
      )}

      <ResultFooter props={props} attempt={attempt} onContinue={() => attempt.finish(question ?? fallback)} />
    </>
  );
}

/* ---------------- read with authority ---------------- */

export function DeliverCard(props: ExerciseProps & { ex: DeliverExercise }) {
  const { ex, item } = props;
  const focus = item.area ?? (ex.id.startsWith("cc-") ? ex.id.slice(0, ex.id.lastIndexOf("-")) : null);
  const attempt = useSpeakingAttempt(props, { kind: "deliver", focus, script: ex.text });
  const marked = ex.text.includes(" / ");
  const { last } = attempt;
  return (
    <>
      <Instruction icon={<Megaphone className="size-7 text-violet-600" />}>Say it with authority</Instruction>
      <div className="rounded-3xl border-2 border-line bg-white p-5 sm:p-7">
        <div className="flex items-start gap-4">
          {props.mode !== "checkup" && <ListenButtons text={spokenText(ex.text)} size="md" autoPlay={!!item.shadow} />}
          <p className="min-w-0 flex-1 pt-1 text-2xl font-black leading-snug text-ink sm:text-3xl">
            {marked
              ? ex.text.split(/\s+\/\s+/).map((part, i) => (
                  <Fragment key={i}>
                    {i > 0 && (
                      <span className="mx-1.5 inline-block rounded-md bg-violet-100 px-1.5 align-middle text-base text-violet-700" title="Pause here, silently">
                        ⏸
                      </span>
                    )}
                    {part}
                  </Fragment>
                ))
              : ex.text}
          </p>
        </div>
        {ex.aim && <p className="mt-4 inline-block rounded-full bg-violet-50 px-3 py-1 text-sm font-bold text-violet-800">🎯 {ex.aim}</p>}
      </div>

      <RecordArea props={props} attempt={attempt} hint={
          item.shadow
            ? "Listen first, then copy how it was said"
            : marked
              ? "Pause silently at every ⏸ — no “um”"
              : "Calm and steady. Let every sentence land."
        }
      />

      {last && !attempt.busy && (
        <div className="mx-auto mt-4 flex max-w-xl flex-col gap-3 animate-rise">
          <div className="flex flex-wrap items-center justify-center gap-3">
            {last.result.quality !== "low" && <ScoreBadge score={last.result.score} />}
            {last.audioUrl && <PlayYours url={last.audioUrl} />}
            {last.speech && <span className="rounded-xl bg-canvas px-3 py-2 text-sm font-black text-ink-soft">{last.speech.wpm} words/min</span>}
          </div>
          <AreaChips areas={last.result.areas} focus={focus} />
          {(last.result.fillers.length > 0 || last.result.hedges.length > 0) && <Transcript attempt={last} />}
        </div>
      )}

      <ResultFooter props={props} attempt={attempt} onContinue={() => attempt.finish()} />
    </>
  );
}

/* ---------------- reframe a weak sentence ---------------- */

export function ReframeCard(props: ExerciseProps & { ex: ReframeExercise }) {
  const { ex, item } = props;
  const focus = item.area ?? (ex.id.startsWith("cc-") ? ex.id.slice(0, ex.id.lastIndexOf("-")) : AREA.hedges);
  const attempt = useSpeakingAttempt(props, { kind: "reframe", focus, weak: ex.weak, model: ex.model });
  const { last } = attempt;
  return (
    <>
      <Instruction icon={<Wand2 className="size-7 text-violet-600" />}>Say it with confidence</Instruction>
      <div className="rounded-3xl border-2 border-dashed border-line bg-canvas p-5 sm:p-7">
        <p className="text-xs font-black uppercase tracking-wide text-muted">The weak version</p>
        <p className="mt-1 text-xl font-bold leading-snug text-ink-soft sm:text-2xl">“{ex.weak}”</p>
        {item.shadow ? (
          <div className="mt-4 flex items-start gap-3 rounded-2xl bg-white p-3">
            <ListenButtons text={ex.model} size="md" autoPlay />
            <p className="min-w-0 pt-1 text-sm font-bold text-violet-800">
              Hear the strong version first, then say it the same way: <span className="text-ink">“{ex.model}”</span>
            </p>
          </div>
        ) : (
          <p className="mt-4 text-sm font-bold text-violet-800">Same message — but strong. Drop the softeners, keep it short, and let it end going down.</p>
        )}
      </div>

      <RecordArea props={props} attempt={attempt} hint="Tap the mic and say the strong version" />

      {last && !attempt.busy && (
        <div className="mx-auto mt-4 flex max-w-xl flex-col gap-3 animate-rise">
          <div className="flex flex-wrap items-center justify-center gap-3">
            {last.result.quality !== "low" && <ScoreBadge score={last.result.score} />}
            {last.audioUrl && <PlayYours url={last.audioUrl} />}
          </div>
          <AreaChips areas={last.result.areas} focus={focus} />
          <Transcript attempt={last} />
          <Better icon={<Wand2 className="size-3.5" />} title="One strong version" text={ex.model} />
        </div>
      )}

      <ResultFooter props={props} attempt={attempt} onContinue={() => attempt.finish()} />
    </>
  );
}
