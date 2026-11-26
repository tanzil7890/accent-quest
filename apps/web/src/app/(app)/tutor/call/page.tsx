"use client";

import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowDown,
  ArrowDownRight,
  ArrowUpRight,
  AudioWaveform,
  BadgeCheck,
  Check,
  Lightbulb,
  Mic,
  MicOff,
  PhoneOff,
  RotateCcw,
  SlidersHorizontal,
  Timer,
  Volume2,
  X,
} from "lucide-react";
import type { DrillPlan } from "@accent-quest/core/accent-coach";
import type { TutorSettings } from "@accent-quest/core/tutor";
import type { TutorHomeView } from "@accent-quest/core/tutor-views";
import { useRequireProfile } from "@/components/AppShell";
import { ScoreBadge } from "@/components/kit";
import { Pip } from "@/components/Pip";
import { CallReport } from "@/components/tutor/CallReport";
import { DrillWordChip, FeedbackCard, MarkedText, practiceLine } from "@/components/tutor/feedback";
import { clock, DETAILS_KEY, Modal, Toggle } from "@/components/tutor/parts";
import { Button, cx, Skeleton } from "@/components/ui";
import { clearScreens, useScreen } from "@/lib/screens";
import { speak } from "@/lib/tts";
import { useCall, type Bubble, type CallEngine, type CallSnapshot, type Practising } from "@/lib/tutor-call";

/*
 * A call with Pip in the browser (the iPhone app's CallScreen): "Calling…" while it connects,
 * then the call: time left, Pip (tap to jump in), what's happening, today's sounds when accent
 * coaching is on, the conversation with feedback on each answer, practice trays, and the
 * controls (ideas, hear it again, hang up, mute). When it ends, the report.
 */

export default function CallPage() {
  return (
    <Suspense fallback={<Skeleton />}>
      <CallGate />
    </Suspense>
  );
}

function CallGate() {
  const state = useRequireProfile();
  const params = useSearchParams();
  const { data: home, error } = useScreen<TutorHomeView>("/tutor");
  const topic = params.get("topic") || "daily";
  if (!state || (!home && !error)) return <Ringing name="Pip" title="" />;
  if (home && !home.available) {
    return (
      <Centered>
        <Pip mood="sad" size={110} />
        <p className="text-2xl font-black">Calls aren&apos;t available right now</p>
        <p className="font-semibold text-muted">The voice service isn&apos;t set up on this server. Try again later.</p>
        <Button onClick={() => history.back()}>Back</Button>
      </Centered>
    );
  }
  const card = home ? [...home.quick, ...home.topics].find((t) => t.id === topic) : undefined;
  const title = params.get("title") || card?.title || "Call with Pip";
  return <Call topic={topic} title={title} settings={home?.settings} />;
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">{children}</div>;
}

function Call({ topic, title, settings }: { topic: string; title: string; settings?: TutorSettings }) {
  const router = useRouter();
  // Details for this call (a mock interview's job) were left by the Tutor tab, not in the address.
  const [details] = useState(() => {
    try {
      return sessionStorage.getItem(DETAILS_KEY);
    } catch {
      return null;
    }
  });
  useEffect(() => {
    try {
      sessionStorage.removeItem(DETAILS_KEY);
    } catch {}
  }, []);
  const [call, engine] = useCall({ topic, details, settings });
  const [showReport, setShowReport] = useState<string | null>(null);
  const leave = () => {
    clearScreens();
    // Replace the call page so Back doesn't start another call.
    router.replace("/tutor");
  };

  const p = call.phase;
  if (p.kind === "connecting" || !engine) {
    return (
      <Ringing
        name={call.tutorName}
        title={title}
        onCancel={() => {
          engine?.end();
          leave();
        }}
      />
    );
  }
  if (p.kind === "ended" || showReport) {
    return (
      <ReportFrame onDone={leave}>
        <CallReport callId={showReport ?? (p.kind === "ended" ? p.callId : "")} fresh expectReport={p.kind === "ended" ? p.report : true} />
      </ReportFrame>
    );
  }
  if (p.kind === "failed") {
    return (
      <Centered>
        <Pip mood="sad" size={110} />
        <p className="text-2xl font-black">Call ended</p>
        <p className="font-semibold text-muted">{p.message}</p>
        {p.callId && (
          <Button variant="good" size="lg" block onClick={() => setShowReport(p.callId)}>
            See what we covered
          </Button>
        )}
        <Button variant={p.callId ? "outline" : "primary"} size="lg" block onClick={leave}>
          Close
        </Button>
      </Centered>
    );
  }
  return <Live call={call} engine={engine} title={title} />;
}

function ReportFrame({ children, onDone }: { children: React.ReactNode; onDone: () => void }) {
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="sticky top-0 z-20 border-b-2 border-line bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
          <p className="font-black">Your call</p>
          <Button size="sm" onClick={onDone}>
            Done
          </Button>
        </div>
      </header>
      <div className="mx-auto max-w-3xl px-4 py-6">{children}</div>
    </div>
  );
}

/** "Calling Pip…" while the call connects. */
function Ringing({ name, title, onCancel }: { name: string; title: string; onCancel?: () => void }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-gradient-to-br from-brand to-violet px-6 text-center text-white">
      <div className="relative flex size-44 items-center justify-center">
        <span className="absolute inset-0 animate-ping rounded-full bg-white/20" />
        <span className="absolute inset-4 rounded-full bg-white/90" />
        <Pip mood="happy" size={110} className="relative" />
      </div>
      <div>
        <p className="text-3xl font-black">Calling {name}…</p>
        {title && <p className="mt-1 font-bold text-white/85">{title}</p>}
      </div>
      <p className="max-w-xs text-sm font-semibold text-white/80">Your browser will ask for the microphone. Headphones help Pip hear you clearly.</p>
      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cancel call"
          className="btn3d flex size-16 items-center justify-center rounded-full bg-bad text-white [--shade:var(--color-bad-dark)]"
        >
          <PhoneOff className="size-7" strokeWidth={2.5} />
        </button>
      )}
    </div>
  );
}

/* ---------------- the live call ---------------- */

function Live({ call, engine, title }: { call: CallSnapshot; engine: CallEngine; title: string }) {
  const [confirmEnd, setConfirmEnd] = useState(false);
  const secondsLeft = Math.max(0, call.maxSeconds - call.elapsed);
  const shown = call.bubbles.filter((b) => (b.who === "tutor" ? b.heard : b.text.length > 0));
  const live = call.phase.kind === "live";

  return (
    <div className="flex h-dvh flex-col bg-canvas">
      {/* Header: time, title, options; Pip; what's happening; today's sounds. */}
      <header className="bg-gradient-to-br from-brand to-violet px-4 pt-3 pb-4 text-white">
        <div className="mx-auto flex max-w-3xl flex-col items-center gap-2.5">
          <div className="flex w-full items-center gap-3">
            <span className={cx("flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-1 text-sm font-black tabular-nums", secondsLeft < 60 && "bg-bad/80")}>
              <Timer className="size-4" /> {clock(secondsLeft)}
            </span>
            <div className="min-w-0 flex-1 text-center">
              <p className="truncate text-sm font-black">{title}</p>
              {call.focus && <p className="truncate text-xs font-bold text-white/85">Focus: {call.focus}</p>}
            </div>
            <Options call={call} engine={engine} />
          </div>

          <button
            type="button"
            onClick={() => engine.interrupt()}
            aria-label={call.tutorSpeaking ? `Interrupt ${call.tutorName}` : call.tutorName}
            className="relative flex size-28 items-center justify-center"
          >
            {call.tutorSpeaking && <span className="absolute inset-0 animate-ping rounded-full bg-white/25" />}
            <span className="absolute inset-2 rounded-full bg-white/90" />
            <Pip mood={call.thinking ? "thinking" : call.tutorSpeaking ? "excited" : "happy"} size={78} className="relative" />
          </button>

          <div className="flex min-h-5 flex-wrap items-center justify-center gap-x-2 text-center text-sm font-bold text-white/90" aria-live="polite">
            {call.phase.kind === "ending" ? (
              <>
                <span className="size-4 animate-spin rounded-full border-2 border-white/30 border-t-white" /> Wrapping up…
              </>
            ) : call.practice ? (
              <>
                <LevelDots level={call.muted ? 0 : call.level} />
                {call.practice.sound ? "Your turn: say the words" : "Your turn: say it the better way"}
              </>
            ) : call.thinking ? (
              `${call.tutorName} is thinking…`
            ) : call.tutorSpeaking ? (
              <>
                <AudioWaveform className="size-4" /> {call.tutorName} is talking — speak or tap Pip to jump in
              </>
            ) : (
              <>
                <LevelDots level={call.muted ? 0 : call.level} />
                {call.muted ? "You're muted" : "Listening… say anything"}
              </>
            )}
          </div>

          {call.accent && call.coach ? (
            <SoundMeters call={call} engine={engine} />
          ) : (
            call.tip && shown.length < 3 && <p className="text-center text-xs font-semibold text-white/85">Today: {call.tip}</p>
          )}
        </div>
      </header>

      <Transcript call={call} engine={engine} shown={shown} />

      <Tray call={call} engine={engine} />

      {/* Controls */}
      <div className="border-t-2 border-line bg-white pb-[max(env(safe-area-inset-bottom),12px)] pt-3">
        <div className="mx-auto flex max-w-md items-end justify-center gap-5">
          <RoundControl label="Help" color="bg-gold [--shade:var(--color-gold-dark)] text-ink" onClick={() => engine.askHint()} disabled={!live}>
            <Lightbulb className="size-6" strokeWidth={2.5} />
          </RoundControl>
          <RoundControl label="Repeat" color="bg-sky [--shade:var(--color-sky-dark)] text-white" onClick={() => engine.repeatLast()} disabled={!live || !call.canRepeat || call.tutorSpeaking}>
            <RotateCcw className="size-6" strokeWidth={2.5} />
          </RoundControl>
          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={() => setConfirmEnd(true)}
              disabled={!live}
              aria-label="End call"
              className="btn3d flex h-16 w-20 items-center justify-center rounded-full bg-bad text-white disabled:opacity-50 [--shade:var(--color-bad-dark)]"
            >
              <PhoneOff className="size-7" strokeWidth={2.5} />
            </button>
            <span className="text-[11px] font-black uppercase tracking-wide text-muted">End</span>
          </div>
          <RoundControl
            label={call.muted ? "Unmute" : "Mute"}
            color={call.muted ? "bg-bad [--shade:var(--color-bad-dark)] text-white" : "bg-brand [--shade:var(--color-brand-dark)] text-white"}
            onClick={() => engine.setMuted(!call.muted)}
          >
            {call.muted ? <MicOff className="size-6" strokeWidth={2.5} /> : <Mic className="size-6" strokeWidth={2.5} />}
          </RoundControl>
        </div>
      </div>

      {call.needsTap && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/50 p-6 backdrop-blur-sm">
          <div className="flex max-w-sm flex-col items-center gap-4 rounded-3xl bg-white p-6 text-center">
            <Pip size={80} />
            <p className="text-xl font-black">Ready when you are</p>
            <p className="font-semibold text-muted">Your browser needs a tap before {call.tutorName} can talk.</p>
            <Button size="lg" block onClick={() => engine.resumeAudio()}>
              <Volume2 className="size-5" /> Start talking
            </Button>
          </div>
        </div>
      )}

      {confirmEnd && (
        <Modal title="End the call?" onClose={() => setConfirmEnd(false)}>
          <p className="font-semibold text-muted">You&apos;ll get your report right away.</p>
          <div className="mt-5 flex gap-3">
            <Button variant="outline" block onClick={() => setConfirmEnd(false)}>
              Keep talking
            </Button>
            <Button
              variant="bad"
              block
              onClick={() => {
                setConfirmEnd(false);
                engine.end();
              }}
            >
              End call
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function RoundControl({ label, color, onClick, disabled, children }: { label: string; color: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <button type="button" onClick={onClick} disabled={disabled} aria-label={label} className={cx("btn3d flex size-14 items-center justify-center rounded-full disabled:opacity-40", color)}>
        {children}
      </button>
      <span className="text-[11px] font-black uppercase tracking-wide text-muted">{label}</span>
    </div>
  );
}

/** Five bars that move with the microphone. */
function LevelDots({ level, color = "bg-white" }: { level: number; color?: string }) {
  return (
    <span className="flex h-4 items-center gap-0.5" aria-hidden>
      {[0.15, 0.35, 0.55, 0.35, 0.15].map((t, i) => (
        <span key={i} className={cx("w-1 rounded-full transition-all duration-100", color, level > t ? "opacity-100" : "opacity-40")} style={{ height: `${Math.max(25, Math.min(100, level > t ? 40 + level * 60 : 25))}%` }} />
      ))}
    </span>
  );
}

/** During the call: say it more simply, the tutor's pace, how it corrects, feedback, accent coaching. */
function Options({ call, engine }: { call: CallSnapshot; engine: CallEngine }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", key);
    };
  }, [open]);
  const choice = (on: boolean) => cx("flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-bold", on ? "bg-brand-soft text-brand" : "text-ink hover:bg-canvas");
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen(!open)} aria-label="Call options" aria-expanded={open} className="flex h-8 w-10 items-center justify-center rounded-full bg-white/20">
        <SlidersHorizontal className="size-4" strokeWidth={2.8} />
      </button>
      {open && (
        <div className="absolute right-0 top-10 z-30 w-72 rounded-2xl border-2 border-line bg-white p-2 text-ink shadow-xl">
          <button
            type="button"
            className={choice(false)}
            onClick={() => {
              engine.simpler();
              setOpen(false);
            }}
          >
            Say that more simply
          </button>
          <p className="px-3 pt-2 pb-1 text-[11px] font-black uppercase tracking-wide text-muted">Pip&apos;s pace</p>
          {(["normal", "slow"] as const).map((pace) => (
            <button key={pace} type="button" className={choice(call.pace === pace)} onClick={() => engine.setPrefs({ pace })}>
              {call.pace === pace ? <Check className="size-4" /> : <span className="size-4" />}
              {pace === "normal" ? "Normal pace" : "Slower, simpler"}
            </button>
          ))}
          <p className="px-3 pt-2 pb-1 text-[11px] font-black uppercase tracking-wide text-muted">Corrections</p>
          {(
            [
              ["gentle", "Gentle: on screen"],
              ["direct", "Correct me out loud"],
              ["screen", "Never interrupt me"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" className={choice(call.corrections === id)} onClick={() => engine.setPrefs({ corrections: id })}>
              {call.corrections === id ? <Check className="size-4" /> : <span className="size-4" />}
              {label}
            </button>
          ))}
          <div className="mt-2 flex items-center gap-3 border-t-2 border-line px-3 pt-3 pb-1">
            <span className="flex-1 text-sm font-bold">Feedback during the call</span>
            <Toggle checked={call.liveFeedback} onChange={(on) => engine.setLiveFeedback(on)} label="Feedback during the call" />
          </div>
          <div className="flex items-center gap-3 px-3 py-2">
            <span className="flex-1 text-sm font-bold">Accent coaching</span>
            <Toggle checked={call.accent} onChange={(accent) => engine.setPrefs({ accent })} label="Accent coaching" />
          </div>
        </div>
      )}
    </div>
  );
}

/** Today's sounds: this call's score so far and which way it's going. Click one to practise it. */
function SoundMeters({ call, engine }: { call: CallSnapshot; engine: CallEngine }) {
  const sounds = call.coach?.sounds ?? [];
  if (!sounds.length) {
    return <p className="text-xs font-bold text-white/90">Listening to your sounds…</p>;
  }
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {sounds.map((s) => {
        const trend = s.first !== null && s.last !== null && s.count >= 2 && Math.abs(s.last - s.first) >= 5 ? s.last - s.first : null;
        return (
          <button
            key={s.id}
            type="button"
            disabled={!!call.practice}
            onClick={() => engine.drill(s.id)}
            title={`Practise ${s.name}`}
            aria-label={`${s.name}${s.call !== null ? `, ${s.call} this call` : ""}. Practise it.`}
            className="flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1.5 text-xs font-black text-white transition hover:bg-white/30 disabled:opacity-60"
          >
            <AudioWaveform className="size-3.5" />
            {s.name}
            <span className="tabular-nums">{s.call ?? "–"}</span>
            {trend !== null && (trend > 0 ? <ArrowUpRight className="size-3.5 text-[#a7f3d0]" /> : <ArrowDownRight className="size-3.5 text-[#fecaca]" />)}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The conversation, following along like a chat app: new lines scroll into view while you're at
 * the bottom; scroll up (to read feedback or press Try it) and it stays put, with a "New
 * messages" button instead.
 */
function Transcript({ call, engine, shown }: { call: CallSnapshot; engine: CallEngine; shown: Bubble[] }) {
  const box = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [unseen, setUnseen] = useState(false);
  const last = shown.at(-1);
  const signature = `${shown.length}:${last?.text.length ?? 0}:${last?.feedback ? 1 : 0}:${call.thinking}`;

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (following.current) el.scrollTop = el.scrollHeight;
    else setUnseen(true);
  }, [signature]);

  const onScroll = () => {
    const el = box.current;
    if (!el) return;
    following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    if (following.current) setUnseen(false);
  };
  const jump = () => {
    const el = box.current;
    if (!el) return;
    following.current = true;
    setUnseen(false);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };
  const canTry = call.phase.kind === "live" && !call.practice;

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={box} onScroll={onScroll} className="h-full overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-3 px-4 py-4">
          {shown.map((b) => (
            <CallBubble
              key={b.id}
              bubble={b}
              live={call.liveFeedback}
              onTry={canTry ? () => engine.tryAgain(b.key) : undefined}
              onDrill={canTry && call.accent ? (target, word) => engine.drill(target, word) : undefined}
            />
          ))}
          {call.thinking && (
            <div className="flex items-center gap-2">
              <Pip mood="thinking" size={30} />
              <span className="flex gap-1 rounded-2xl border-2 border-line bg-white px-3 py-3">
                {[0, 1, 2].map((i) => (
                  <span key={i} className="size-2 animate-bounce rounded-full bg-muted" style={{ animationDelay: `${i * 120}ms` }} />
                ))}
              </span>
            </div>
          )}
        </div>
      </div>
      {unseen && (
        <button type="button" onClick={jump} className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-brand px-3.5 py-2 text-xs font-black text-white shadow-lg">
          <ArrowDown className="size-4" /> New messages
        </button>
      )}
    </div>
  );
}

function CallBubble({ bubble, live, onTry, onDrill }: { bubble: Bubble; live: boolean; onTry?: () => void; onDrill?: (target: string, word: string | null) => void }) {
  if (bubble.who === "tutor") {
    return (
      <div className="flex items-start gap-2 pr-10 sm:pr-24">
        <Pip size={30} className="shrink-0" />
        <div className="rounded-2xl rounded-tl-md border-2 border-line bg-white px-3 py-2">
          <p className="font-semibold text-ink">{bubble.text || "…"}</p>
          {bubble.interrupted && <p className="text-[11px] font-black text-muted">You jumped in</p>}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-end gap-2 pl-10 sm:pl-24">
      <p className={cx("rounded-2xl rounded-tr-md bg-brand px-3 py-2 font-semibold text-white", !bubble.done && "opacity-70")}>
        <MarkedText text={bubble.text} marks={live ? bubble.feedback?.marks : null} dark />
      </p>
      {bubble.feedback ? (
        live ? (
          <div className="w-full max-w-md">
            <FeedbackCard feedback={bubble.feedback} practice={bubble.practice} drill={bubble.drill} compact onTry={onTry} onDrill={onDrill} />
          </div>
        ) : (
          <p className="flex items-center gap-1 text-xs font-bold text-muted">
            <BadgeCheck className="size-4" /> Feedback saved for your report
          </p>
        )
      ) : (
        bubble.done &&
        live && (
          <p className="flex items-center gap-1.5 text-xs font-bold text-muted">
            <span className="size-3 animate-spin rounded-full border-2 border-muted/30 border-t-muted" /> Checking your answer…
          </p>
        )
      )}
    </div>
  );
}

/* ---------------- above the controls ---------------- */

/** Practising, how the attempt went, or ideas for what to say. */
function Tray({ call, engine }: { call: CallSnapshot; engine: CallEngine }) {
  let body: React.ReactNode = null;
  if (call.practice) {
    body = call.practice.sound ? (
      <DrillTray drill={call.practice.sound} practice={call.practice} level={call.muted ? 0 : call.level} onSkip={() => engine.stopPractice()} />
    ) : (
      <PracticeTray practice={call.practice} level={call.muted ? 0 : call.level} onSkip={() => engine.stopPractice()} />
    );
  } else if (call.lastPractice) {
    const r = call.lastPractice;
    body = r.sound ? <DrillResult result={r.sound} /> : <PracticeResultBanner result={r} />;
  } else if (call.hints.length || call.hintsLoading) {
    body = (
      <div className="flex flex-col gap-2 bg-gold-soft/60 px-4 py-3">
        <p className="flex items-center gap-1 text-xs font-black text-gold-dark">
          <Lightbulb className="size-4" /> Try saying
        </p>
        {!call.hints.length && <span className="mx-auto size-5 animate-spin rounded-full border-2 border-gold/30 border-t-gold-dark" />}
        {call.hints.map((h) => (
          <p key={h} className="rounded-xl bg-white px-3 py-2 text-sm font-bold text-ink">
            “{h}”
          </p>
        ))}
      </div>
    );
  }
  if (!body) return null;
  return (
    <div className="max-h-[40dvh] overflow-y-auto border-t-2 border-line bg-white">
      <div className="mx-auto max-w-3xl">{body}</div>
    </div>
  );
}

function PracticeTray({ practice, level, onSkip }: { practice: Practising; level: number; onSkip: () => void }) {
  return (
    <div className="flex flex-col gap-2.5 bg-good-soft px-4 py-4">
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-1 text-xs font-black text-good-dark">
          <Mic className="size-4" /> Say it like this
        </p>
        <button type="button" onClick={() => speak(practice.target)} className="flex items-center gap-1 text-xs font-black text-good-dark">
          <Volume2 className="size-4" /> Listen
        </button>
      </div>
      <p className="text-xl font-black text-ink">{practice.target}</p>
      <div className="flex items-center gap-2">
        <LevelDots level={level} color="bg-good" />
        <p className="line-clamp-2 flex-1 text-sm font-semibold text-muted">{practice.heard || "Listening…"}</p>
        <button type="button" onClick={onSkip} className="text-sm font-black text-brand">
          Skip
        </button>
      </div>
    </div>
  );
}

function DrillTray({ drill, practice, level, onSkip }: { drill: DrillPlan; practice: Practising; level: number; onSkip: () => void }) {
  const words = drill.words.join(", ");
  return (
    <div className="flex flex-col gap-2.5 bg-violet-soft px-4 py-4">
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-1 text-xs font-black text-violet">
          <AudioWaveform className="size-4" /> Say these words · {drill.name}
        </p>
        <button type="button" onClick={() => speak(words)} className="flex items-center gap-1 text-xs font-black text-violet">
          <Volume2 className="size-4" /> Listen
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        {drill.words.map((w) => (
          <span key={w} className="rounded-xl bg-white px-3 py-2 text-lg font-black text-ink">
            {w}
          </span>
        ))}
      </div>
      <p className="flex items-start gap-1.5 text-xs font-semibold text-ink">
        <Lightbulb className="mt-px size-3.5 shrink-0 text-gold-dark" /> {drill.tip}
      </p>
      <div className="flex items-center gap-2">
        <LevelDots level={level} color="bg-violet" />
        <p className="flex-1 truncate text-sm font-semibold text-muted">{practice.heard || "Listening…"}</p>
        <button type="button" onClick={onSkip} className="text-sm font-black text-brand">
          Skip
        </button>
      </div>
    </div>
  );
}

function PracticeResultBanner({ result }: { result: NonNullable<CallSnapshot["lastPractice"]> }) {
  const good = practiceLine.good(result);
  return (
    <div className="flex flex-col gap-2 px-4 py-3.5">
      <div className="flex items-center gap-3">
        {good ? <BadgeCheck className="size-7 text-good" /> : <RotateCcw className="size-7 text-gold" />}
        <div className="min-w-0 flex-1">
          <p className="font-black">{practiceLine.headline(result)}</p>
          <p className="text-xs font-semibold text-muted">{practiceLine.text(result)}</p>
        </div>
        <ScoreBadge score={result.score} size={44} />
      </div>
      {result.fixes.slice(0, 3).map((f, i) => (
        <p key={i} className="flex items-baseline gap-2 text-sm font-bold">
          {f.used ? <Check className="size-4 self-center text-good" strokeWidth={3} /> : <X className="size-4 self-center text-bad" strokeWidth={3} />}
          {f.right}
          {!f.used && <span className="text-xs font-semibold text-muted">not “{f.wrong}”</span>}
        </p>
      ))}
    </div>
  );
}

function DrillResult({ result }: { result: NonNullable<NonNullable<CallSnapshot["lastPractice"]>["sound"]> }) {
  const clear = result.words.filter((w) => w.ok).length;
  const all = clear === result.words.length;
  return (
    <div className="flex flex-col gap-2 px-4 py-3.5">
      <div className="flex items-center gap-3">
        {all ? <BadgeCheck className="size-7 text-good" /> : <AudioWaveform className="size-7 text-violet" />}
        <div className="min-w-0 flex-1">
          <p className="font-black">{all ? "Every word clear!" : clear === 0 ? "Not yet — keep the tip in mind" : `${clear} of ${result.words.length} clear`}</p>
          <p className="text-xs font-semibold text-muted">{result.name}</p>
        </div>
        <ScoreBadge score={result.score} size={44} />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {result.words.map((w, i) => (
          <DrillWordChip key={i} word={w} />
        ))}
      </div>
    </div>
  );
}
