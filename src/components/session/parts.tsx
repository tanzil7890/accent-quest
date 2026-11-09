"use client";

import type { ReactNode } from "react";
import { cx } from "../ui";
import type { FooterTone } from "./Footer";

/** Shared bits of the exercise cards. */

export function Instruction({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <h1 className="mb-6 flex items-center gap-2 text-2xl font-black text-ink sm:text-3xl">
      {icon}
      {children}
    </h1>
  );
}

export function toneFor(score: number): FooterTone {
  if (score >= 85) return "good";
  if (score >= 60) return "ok";
  return "bad";
}

export function ScoreBadge({ score }: { score: number }) {
  const tone = toneFor(score);
  return (
    <span
      className={cx(
        "inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-lg font-black animate-pop",
        tone === "good" && "bg-good-soft text-good-dark",
        tone === "ok" && "bg-gold-soft text-gold-dark",
        tone === "bad" && "bg-bad-soft text-bad-dark",
      )}
    >
      {score}
      <span className="text-xs font-extrabold uppercase">/ 100</span>
    </span>
  );
}
