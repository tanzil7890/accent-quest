"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Pause, Play, Square, Snail, Volume2 } from "lucide-react";
import { speak, stopSpeaking } from "@/lib/tts";
import type { CaptureStatus } from "@/hooks/useSpeechCapture";
import { cx } from "./ui";

/** Big "play the model" button plus a slow-motion button. */
export function ListenButtons({
  text,
  size = "lg",
  autoPlay = false,
}: {
  text: string;
  size?: "lg" | "md";
  /** Play once on mount: "slow" for slow-motion copying. */
  autoPlay?: boolean | "slow";
}) {
  const [playing, setPlaying] = useState<"normal" | "slow" | null>(null);
  const [failed, setFailed] = useState(false);

  const play = (mode: "normal" | "slow") => {
    setPlaying(mode);
    setFailed(false);
    speak(text, {
      rate: mode === "slow" ? 0.6 : 0.95,
      onEnd: () => setPlaying(null),
      onError: () => setFailed(true),
    });
  };

  useEffect(() => {
    if (!autoPlay) return;
    const t = window.setTimeout(() => {
      speak(text, { rate: autoPlay === "slow" ? 0.6 : 0.95, onError: () => setFailed(true) });
    }, 350);
    return () => {
      window.clearTimeout(t);
      stopSpeaking();
    };
  }, [autoPlay, text]);

  useEffect(() => () => stopSpeaking(), []);

  const big = size === "lg" ? "size-20 rounded-3xl" : "size-14 rounded-2xl";
  const small = size === "lg" ? "size-14 rounded-2xl" : "size-11 rounded-xl";
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="flex items-end gap-3">
        <button
          type="button"
          onClick={() => play("normal")}
          aria-label="Play native audio"
          className={cx(
            "btn3d flex items-center justify-center bg-sky-500 text-white [--shade:var(--color-sky-700)]",
            big,
            playing === "normal" && "animate-pulse",
          )}
        >
          <Volume2
            className={size === "lg" ? "size-10" : "size-7"}
            strokeWidth={2.4}
          />
        </button>
        <button
          type="button"
          onClick={() => play("slow")}
          aria-label="Play slowly"
          title="Play slowly"
          className={cx(
            "btn3d flex items-center justify-center bg-sky-100 text-sky-700 [--shade:var(--color-sky-300)]",
            small,
            playing === "slow" && "animate-pulse",
          )}
        >
          <Snail
            className={size === "lg" ? "size-7" : "size-5"}
            strokeWidth={2.4}
          />
        </button>
      </div>
      {failed && (
        <p
          role="status"
          className="max-w-40 text-center text-[11px] leading-tight font-bold text-bad-dark"
        >
          Couldn&apos;t play audio. Check your volume, or try Chrome or Edge.
        </p>
      )}
    </div>
  );
}

export function MicButton({
  status,
  level,
  onStart,
  onStop,
  disabled,
}: {
  status: CaptureStatus;
  level: number;
  onStart: () => void;
  onStop: () => void;
  disabled?: boolean;
}) {
  const listening = status === "listening";
  const busy = status === "starting" || status === "processing";
  return (
    <div className="relative flex size-28 items-center justify-center">
      {listening && (
        <>
          <span className="absolute inset-2 rounded-full bg-bad/30 animate-pulse-ring" />
          <span
            className="absolute inset-2 rounded-full bg-bad/20 transition-transform duration-75"
            style={{ transform: `scale(${1 + level * 0.45})` }}
          />
        </>
      )}
      <button
        type="button"
        disabled={disabled || busy}
        onClick={listening ? onStop : onStart}
        aria-label={listening ? "Stop recording" : "Start recording"}
        className={cx(
          "btn3d relative flex size-24 items-center justify-center rounded-full text-white disabled:cursor-not-allowed disabled:opacity-40",
          listening
            ? "bg-bad [--shade:var(--color-bad-dark)]"
            : "bg-brand [--shade:var(--color-brand-dark)]",
          busy && "opacity-80",
        )}
      >
        {busy ? (
          <span className="size-8 animate-spin rounded-full border-4 border-white/40 border-t-white" />
        ) : listening ? (
          <Square className="size-9 fill-white" strokeWidth={0} />
        ) : (
          <Mic className="size-11" strokeWidth={2.4} />
        )}
      </button>
    </div>
  );
}

/** Play back the learner's own recording. */
export function PlayYours({ url }: { url: string }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  return (
    <>
      <audio
        ref={audioRef}
        src={url}
        onEnded={() => setPlaying(false)}
        onPause={() => setPlaying(false)}
        preload="auto"
      />
      <button
        type="button"
        onClick={() => {
          const a = audioRef.current;
          if (!a) return;
          if (playing) {
            a.pause();
          } else {
            stopSpeaking();
            a.currentTime = 0;
            void a.play();
            setPlaying(true);
          }
        }}
        className="btn3d inline-flex h-10 items-center gap-2 rounded-xl border-2 border-line bg-white px-3 text-xs font-extrabold uppercase tracking-wide text-ink-soft [--shade:var(--color-line)]"
      >
        {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
        Your voice
      </button>
    </>
  );
}
