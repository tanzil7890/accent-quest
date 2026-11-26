import { useId } from "react";
import { cx } from "./ui";

export type PipMood = "happy" | "excited" | "thinking" | "sad";

/**
 * Pip, the tutor: a speech bubble with a face, drawn like the iPhone app's mascot (App/Mascot.swift)
 * so both look like one product.
 */
export function Pip({ mood = "happy", size = 56, className }: { mood?: PipMood; size?: number; className?: string }) {
  const id = useId().replace(/:/g, "");
  const pupil = mood === "thinking" ? { dx: 3.5, dy: -4 } : mood === "sad" ? { dx: 0, dy: 4 } : { dx: 0, dy: 2 };
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className={cx("shrink-0", className)} aria-hidden>
      <defs>
        <linearGradient id={`pip-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--color-brand)" />
          <stop offset="1" stopColor="var(--color-violet)" />
        </linearGradient>
      </defs>
      <polygon points="22,74 14,98 44,80" fill="var(--color-violet)" />
      <rect x="0" y="2" width="100" height="80" rx="32" fill={`url(#pip-${id})`} />
      <ellipse cx="30" cy="13" rx="18" ry="7" fill="white" opacity="0.22" transform="rotate(-18 30 13)" />
      {[33, 67].map((x) =>
        mood === "excited" ? (
          <path key={x} d={`M${x - 8} 39 Q${x} 27 ${x + 8} 39`} stroke="white" strokeWidth="5" strokeLinecap="round" fill="none" />
        ) : (
          <g key={x}>
            <ellipse cx={x} cy="36" rx="10" ry="12" fill="white" />
            <circle cx={x + pupil.dx} cy={36 + pupil.dy} r="6" fill="var(--color-ink)" />
            <circle cx={x + 2.5 + pupil.dx} cy={36 + pupil.dy - 2.5} r="2" fill="white" />
          </g>
        ),
      )}
      <ellipse cx="18" cy="52" rx="6.5" ry="3.5" fill="#FF8FB1" opacity="0.75" />
      <ellipse cx="82" cy="52" rx="6.5" ry="3.5" fill="#FF8FB1" opacity="0.75" />
      {mood === "happy" && <path d="M38 56 Q50 69 62 56" stroke="white" strokeWidth="4.5" strokeLinecap="round" fill="none" />}
      {mood === "excited" && (
        <g>
          <path d="M37 53 Q50 53 63 53 Q63 68 50 68 Q37 68 37 53 Z" fill="var(--color-ink)" />
          <ellipse cx="50" cy="64" rx="6.5" ry="3.5" fill="#FF6B8B" />
        </g>
      )}
      {mood === "thinking" && <rect x="49" y="56" width="11" height="4" rx="2" fill="white" />}
      {mood === "sad" && <path d="M41 62 Q50 53 59 62" stroke="white" strokeWidth="4.5" strokeLinecap="round" fill="none" />}
    </svg>
  );
}

/** Pip with a speech bubble. */
export function PipSays({ text, mood = "happy", size = 52 }: { text: string; mood?: PipMood; size?: number }) {
  return (
    <div className="flex items-center gap-3">
      <Pip mood={mood} size={size} />
      <p className="relative flex-1 rounded-2xl border-2 border-line bg-white px-4 py-3 font-bold text-ink">{text}</p>
    </div>
  );
}
