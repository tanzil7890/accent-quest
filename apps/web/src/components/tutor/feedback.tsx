"use client";

import { useState } from "react";
import { ArrowRight, BadgeCheck, Check, ChevronDown, ChevronUp, Ear, Lightbulb, Mic, RotateCcw, Sparkles, ThumbsUp, Volume2, AudioWaveform, X } from "lucide-react";
import type { DrillWord, SoundCheck } from "@accent-quest/core/accent-coach";
import type { TurnFeedback, TurnFix } from "@accent-quest/core/contract";
import type { PracticeResult } from "@accent-quest/core/tutor";
import { Chip, tone, type ChipTone } from "@/components/kit";
import { cx } from "@/components/ui";
import { speak } from "@/lib/tts";

/*
 * Feedback on answers in a call, shared by the live call and the report (the iPhone app's
 * FeedbackCard, SoundCheckRow and DrillWordChip): the better way to say it, corrections, unclear
 * words, today's sounds, and how a "say it again" or a sound practice went.
 */

/** How a "say it better" attempt went, in words (the app's PracticeLine). */
export const practiceLine = {
  /** Corrections are what it's really about: all used (or no corrections and a high score). */
  good: (r: PracticeResult) => (r.fixes.length ? r.fixes.every((f) => f.used) : r.score >= 85),
  headline(r: PracticeResult) {
    const used = r.fixes.filter((f) => f.used).length;
    if (r.score >= 85 && used === r.fixes.length) return "Nailed it!";
    if (!r.fixes.length) return "Almost — keep going";
    if (used === r.fixes.length) return r.fixes.length === 1 ? "You used the fix" : "You used every fix";
    if (used > 0) return `${used} of ${r.fixes.length} fixes used`;
    return "Not quite — try the fix";
  },
  /** "7 of 7 words · clarity 92" or "6 of 7 words · missed: new". */
  text(r: PracticeResult) {
    const parts = [`${r.matched} of ${r.total} words`];
    if (r.clarity !== null) parts.push(`clarity ${r.clarity}`);
    if (r.missed.length && r.matched * 5 >= r.total * 4) parts.push(`missed: ${r.missed.join(", ")}`);
    return parts.join(" · ");
  },
};

/** A small speaker button that says `text` in the natural voice. */
export function HearIt({ text, className, label = "Hear it" }: { text: string; className?: string; label?: string }) {
  return (
    <button type="button" onClick={() => speak(text)} aria-label={label} title={label} className={cx("rounded-full p-1 transition hover:bg-black/5", className)}>
      <Volume2 className="size-4" strokeWidth={2.5} />
    </button>
  );
}

/** What was said, with fillers and softeners marked. */
export function MarkedText({ text, marks, dark }: { text: string; marks?: TurnFeedback["marks"] | null; dark?: boolean }) {
  if (!marks?.length) return <>{text || "…"}</>;
  return (
    <>
      {marks.map((m, i) => (
        <span
          key={i}
          className={cx(m.tag === "filler" && (dark ? "text-gold underline" : "text-gold-dark underline"), m.tag === "hedge" && (dark ? "italic text-[#ffd6a5]" : "italic text-flame-dark"))}
        >
          {m.text}{" "}
        </span>
      ))}
    </>
  );
}

/** One correction: what was said → the better way (and the rule). */
export function FixLine({ fix, why }: { fix: Pick<TurnFix, "wrong" | "right"> & { why?: string }; why?: boolean }) {
  return (
    <div>
      <p className="flex flex-wrap items-baseline gap-x-1.5 text-sm font-bold">
        <span className="text-bad line-through">{fix.wrong}</span>
        <ArrowRight className="size-3.5 self-center text-muted" strokeWidth={3} />
        <span className="text-good-dark">{fix.right}</span>
      </p>
      {why && fix.why && <p className="text-xs font-semibold text-muted">{fix.why}</p>}
    </div>
  );
}

/** One drill word: clear or not, and what it sounded like. */
export function DrillWordChip({ word }: { word: DrillWord }) {
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs", word.ok ? "bg-good-soft text-good-dark" : "bg-bad-soft text-bad")}>
      {word.ok ? <Check className="size-3.5" strokeWidth={3} /> : <X className="size-3.5" strokeWidth={3} />}
      <span className="font-black">{word.word}</span>
      {!word.ok && <span className="font-semibold text-muted">{word.heard ? `like ${word.heard}` : word.score === null ? "not heard" : "not clear"}</span>}
    </span>
  );
}

/** "TH sounds: 1 of 2 clear", the words that slipped (and what they sounded like), and during a call a Practise button. */
export function SoundCheckRow({ check, detailed = true, onDrill }: { check: SoundCheck; detailed?: boolean; onDrill?: (target: string, word: string | null) => void }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-violet-soft/70 p-2.5">
      <div className="flex items-center gap-1.5">
        <AudioWaveform className="size-4 text-violet" strokeWidth={2.5} />
        <span className="text-xs font-black text-ink">{check.name}</span>
        <span className="text-xs font-semibold text-muted">
          {check.clear} of {check.count} clear
        </span>
        <span className="flex-1" />
        {onDrill && check.missed.length > 0 && (
          <button
            type="button"
            onClick={() => onDrill(check.target, check.missed[0]?.word ?? null)}
            className="flex items-center gap-1 rounded-full bg-violet px-2.5 py-1 text-[11px] font-black text-white hover:bg-violet-dark"
          >
            <Mic className="size-3" strokeWidth={3} /> Practise
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {check.missed.map((m, i) => (
          <button key={i} type="button" onClick={() => speak(m.word)} title="Hear it" className="rounded-full bg-bad-soft px-2.5 py-1 text-xs font-bold text-bad">
            “{m.word}”{m.heard ? ` sounded like ${m.heard}` : ""}
          </button>
        ))}
        {detailed &&
          check.good.map((w) => (
            <span key={w} className="inline-flex items-center gap-1 rounded-full bg-good-soft px-2.5 py-1 text-xs font-bold text-good-dark">
              <Check className="size-3" strokeWidth={3} />
              {w}
            </span>
          ))}
      </div>
      {detailed && check.tip && check.missed.length > 0 && <p className="text-xs font-semibold text-muted">{check.tip}</p>}
    </div>
  );
}

function weakLine(w: TurnFeedback["weak"][number]) {
  if (w.sound && w.heard) return `“${w.word}”: /${w.sound}/ came out like /${w.heard}/`;
  if (w.sound) return `“${w.word}”: work on the /${w.sound}/ sound`;
  return `“${w.word}” wasn't clear`;
}

/**
 * Feedback on one answer. Compact during the call (scores, the better way to say it, Try it);
 * open it for the corrections, unclear words and the tip.
 */
export function FeedbackCard({
  feedback,
  practice,
  drill,
  compact,
  onTry,
  onDrill,
}: {
  feedback: TurnFeedback;
  practice?: PracticeResult | null;
  drill?: PracticeResult | null;
  compact?: boolean;
  onTry?: () => void;
  onDrill?: (target: string, word: string | null) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const open = !compact || expanded;
  const canTry = !!onTry && (feedback.better !== null || feedback.fixes.length > 0);
  const said = (feedback.sounds ?? []).filter((s) => s.count > 0);
  const soundRows = open ? said : said.filter((s) => s.missed.length);
  const soundsSaid = said.length ? { clear: said.reduce((n, s) => n + s.clear, 0), count: said.reduce((n, s) => n + s.count, 0) } : null;
  const clarityTone: ChipTone = feedback.pronunciation === null ? "muted" : feedback.pronunciation >= 85 ? "good" : feedback.pronunciation >= 70 ? "gold" : "bad";
  const drillClear = drill?.sound ? drill.sound.words.filter((w) => w.ok).length : 0;

  return (
    <div className="flex w-full flex-col gap-2.5 rounded-2xl border-2 border-line bg-white p-3 text-left">
      <button
        type="button"
        onClick={() => compact && setExpanded(!expanded)}
        className={cx("flex flex-wrap items-center gap-1.5", !compact && "cursor-default")}
        aria-expanded={compact ? expanded : undefined}
        aria-label={compact ? (expanded ? "Hide details" : "Show details") : undefined}
      >
        {feedback.pronunciation !== null && <Chip tone={clarityTone}>Clarity {feedback.pronunciation}</Chip>}
        {feedback.fixes.length > 0 && (
          <Chip tone="flame">
            {feedback.fixes.length} fix{feedback.fixes.length === 1 ? "" : "es"}
          </Chip>
        )}
        {feedback.fillers.length > 0 && (
          <Chip tone="gold">
            {feedback.fillers.length} filler{feedback.fillers.length === 1 ? "" : "s"}
          </Chip>
        )}
        {feedback.wpm !== null && <Chip tone="sky">{feedback.wpm} wpm</Chip>}
        {soundsSaid && (
          <Chip tone={soundsSaid.clear === soundsSaid.count ? "good" : "violet"}>
            Sounds {soundsSaid.clear}/{soundsSaid.count}
          </Chip>
        )}
        <span className="flex-1" />
        {compact && (expanded ? <ChevronUp className="size-4 text-muted" /> : <ChevronDown className="size-4 text-muted" />)}
      </button>

      {!feedback.clear && (
        <p className="flex items-start gap-1.5 text-xs font-bold text-flame-dark">
          <Ear className="mt-px size-4 shrink-0" /> {feedback.tip ?? "I couldn't hear that clearly."}
        </p>
      )}

      {feedback.better ? (
        <div className="rounded-xl bg-good-soft p-2.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1 text-xs font-black text-good-dark">
              <Sparkles className="size-3.5" /> Say it like this
            </span>
            <HearIt text={feedback.better} className="text-good-dark" />
          </div>
          <p className={cx("text-sm font-bold text-ink", !open && "line-clamp-2")}>{feedback.better}</p>
        </div>
      ) : (
        feedback.fixes[0] && !open && <FixLine fix={feedback.fixes[0]} />
      )}

      {soundRows.map((check) => (
        <SoundCheckRow key={check.target} check={check} detailed={open} onDrill={onDrill} />
      ))}

      {open && (
        <>
          {feedback.fixes.map((fix, i) => (
            <FixLine key={i} fix={fix} why />
          ))}
          {feedback.weak.slice(0, 2).map((w, i) => (
            <p key={i} className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <AudioWaveform className="size-3.5 shrink-0 text-violet" />
              <span className="flex-1">{weakLine(w)}</span>
              <HearIt text={w.word} className="text-violet" />
            </p>
          ))}
          {feedback.good && (
            <p className="flex items-start gap-1.5 text-xs font-semibold text-good-dark">
              <ThumbsUp className="mt-px size-3.5 shrink-0" /> {feedback.good}
            </p>
          )}
          {feedback.tip && feedback.clear && (
            <p className="flex items-start gap-1.5 text-xs font-bold text-ink">
              <Lightbulb className="mt-px size-3.5 shrink-0 text-gold-dark" /> {feedback.tip}
            </p>
          )}
        </>
      )}

      {practice && (
        <p className={cx("flex items-center gap-1.5 text-xs font-black", practiceLine.good(practice) ? "text-good-dark" : "text-gold-dark")}>
          {practiceLine.good(practice) ? <BadgeCheck className="size-4" /> : <RotateCcw className="size-4" />}
          Tried again: {practiceLine.headline(practice)}
        </p>
      )}
      {drill?.sound && (
        <p className={cx("flex items-center gap-1.5 text-xs font-black", drillClear === drill.sound.words.length ? "text-good-dark" : "text-violet")}>
          {drillClear === drill.sound.words.length ? <BadgeCheck className="size-4" /> : <AudioWaveform className="size-4" />}
          Sound practice: {drillClear} of {drill.sound.words.length} clear
        </p>
      )}

      {canTry && (
        <button
          type="button"
          onClick={onTry}
          className="btn3d flex items-center justify-center gap-1.5 rounded-xl bg-good py-2 text-sm font-black text-white [--shade:var(--color-good-dark)]"
        >
          <Mic className="size-4" strokeWidth={3} />
          {practice ? "Try again" : "Try it — say it the better way"}
        </button>
      )}
    </div>
  );
}

/** A score with its color, for small places. */
export function ScoreText({ score, className }: { score: number | null; className?: string }) {
  return <span className={cx("font-black tabular-nums", tone(score).text, className)}>{score ?? "–"}</span>;
}
