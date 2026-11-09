import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import type { PhaseColor } from "@accent-quest/core/types";

export function cx(...xs: (string | false | null | undefined)[]) {
  return xs.filter(Boolean).join(" ");
}

type Variant = "primary" | "good" | "bad" | "gold" | "white" | "outline" | "ghost" | "locked";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-brand text-white [--shade:var(--color-brand-dark)]",
  good: "bg-good text-white [--shade:var(--color-good-dark)]",
  bad: "bg-bad text-white [--shade:var(--color-bad-dark)]",
  gold: "bg-gold text-ink [--shade:var(--color-gold-dark)]",
  white: "bg-white text-ink [--shade:rgba(0,0,0,0.18)]",
  outline: "bg-white text-ink-soft border-2 border-line [--shade:var(--color-line)]",
  ghost: "bg-transparent text-muted hover:bg-black/5 !shadow-none",
  locked: "bg-line text-muted [--shade:#cfd2e0] cursor-not-allowed",
};

const SIZES = {
  sm: "h-10 px-4 text-xs rounded-xl",
  md: "h-12 px-6 text-sm rounded-2xl",
  lg: "h-14 px-8 text-base rounded-2xl",
};

interface ButtonStyleProps {
  variant?: Variant;
  size?: keyof typeof SIZES;
  block?: boolean;
}

function buttonClass({ variant = "primary", size = "md", block }: ButtonStyleProps, extra?: string) {
  return cx(
    "btn3d inline-flex select-none items-center justify-center gap-2 font-extrabold uppercase tracking-wide",
    "disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand/40",
    VARIANTS[variant],
    SIZES[size],
    block && "w-full",
    extra,
  );
}

export function Button({
  variant,
  size,
  block,
  className,
  ...props
}: ButtonStyleProps & ComponentProps<"button">) {
  return <button type="button" className={buttonClass({ variant, size, block }, className)} {...props} />;
}

export function ButtonLink({
  variant,
  size,
  block,
  className,
  ...props
}: ButtonStyleProps & ComponentProps<typeof Link>) {
  return <Link className={buttonClass({ variant, size, block }, className)} {...props} />;
}

export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div className={cx("rounded-3xl border-2 border-line bg-white", className)} {...props} />;
}

export function ProgressBar({
  value,
  className,
  barClassName = "bg-good",
}: {
  value: number;
  className?: string;
  barClassName?: string;
}) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div className={cx("h-4 overflow-hidden rounded-full bg-line", className)}>
      <div
        className={cx("relative h-full rounded-full transition-[width] duration-500 ease-out", barClassName)}
        style={{ width: `${pct}%` }}
      >
        <div className="absolute inset-x-2 top-1 h-1 rounded-full bg-white/30" />
      </div>
    </div>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2 font-black tracking-tight text-ink", className)}>
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
        <rect width="32" height="32" rx="10" fill="var(--color-brand)" />
        <path d="M9 19c2.5 3 11.5 3 14 0" stroke="white" strokeWidth="3" strokeLinecap="round" fill="none" />
        <circle cx="11.5" cy="12.5" r="2.2" fill="white" />
        <circle cx="20.5" cy="12.5" r="2.2" fill="white" />
        <path d="M25 5.5l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.3-2.3 1.3.4-2.6-1.9-1.8 2.6-.4z" fill="var(--color-gold)" />
      </svg>
      <span className="text-xl">
        Accent<span className="text-brand">Quest</span>
      </span>
    </span>
  );
}

export const PHASE_STYLES: Record<
  PhaseColor,
  { solid: string; soft: string; text: string; shade: string; ring: string; hex: string }
> = {
  sky: {
    solid: "bg-sky-500",
    soft: "bg-sky-50",
    text: "text-sky-700",
    shade: "[--shade:var(--color-sky-700)]",
    ring: "ring-sky-200",
    hex: "#0ea5e9",
  },
  violet: {
    solid: "bg-violet-500",
    soft: "bg-violet-50",
    text: "text-violet-700",
    shade: "[--shade:var(--color-violet-700)]",
    ring: "ring-violet-200",
    hex: "#8b5cf6",
  },
  amber: {
    solid: "bg-amber-500",
    soft: "bg-amber-50",
    text: "text-amber-700",
    shade: "[--shade:var(--color-amber-700)]",
    ring: "ring-amber-200",
    hex: "#f59e0b",
  },
  emerald: {
    solid: "bg-emerald-500",
    soft: "bg-emerald-50",
    text: "text-emerald-700",
    shade: "[--shade:var(--color-emerald-700)]",
    ring: "ring-emerald-200",
    hex: "#10b981",
  },
};

export function Pill({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-extrabold", className)}>
      {children}
    </span>
  );
}

export function Skeleton() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <div className="size-12 animate-spin rounded-full border-4 border-line border-t-brand" />
    </div>
  );
}
