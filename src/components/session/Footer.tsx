"use client";

import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { CircleCheck, CircleX, Sparkles, TriangleAlert } from "lucide-react";
import { cx } from "../ui";

export type FooterTone = "neutral" | "good" | "ok" | "bad";

const TONES: Record<FooterTone, { bar: string; title: string; icon: ReactNode }> = {
  neutral: { bar: "bg-white border-line", title: "text-ink", icon: null },
  good: {
    bar: "bg-good-soft border-transparent",
    title: "text-good-dark",
    icon: <CircleCheck className="size-9 text-good" strokeWidth={2.6} />,
  },
  ok: {
    bar: "bg-gold-soft border-transparent",
    title: "text-gold-dark",
    icon: <Sparkles className="size-9 text-gold-dark" strokeWidth={2.4} />,
  },
  bad: {
    bar: "bg-bad-soft border-transparent",
    title: "text-bad-dark",
    icon: <CircleX className="size-9 text-bad" strokeWidth={2.6} />,
  },
};

/** The answer bar pinned to the bottom of every exercise. */
export function Footer({
  tone = "neutral",
  title,
  detail,
  children,
}: {
  tone?: FooterTone;
  title?: ReactNode;
  detail?: ReactNode;
  children: ReactNode;
}) {
  const t = TONES[tone];
  // Portaled to <body>: exercise cards animate in with a transform, which would
  // otherwise make this "fixed" bar position relative to the card instead of the viewport.
  return createPortal(
    <div className={cx("fixed inset-x-0 bottom-0 z-20 border-t-2 transition-colors", t.bar)}>
      <div className="mx-auto flex max-w-3xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:py-6">
        <div className={cx("flex min-h-0 items-start gap-3", !title && !detail && "hidden sm:flex")}>
          {t.icon && <div className="hidden shrink-0 animate-pop sm:block">{t.icon}</div>}
          <div className="min-w-0">
            {title && <p className={cx("text-xl font-black", t.title)}>{title}</p>}
            {detail && <div className={cx("text-sm font-semibold", tone === "neutral" ? "text-muted" : t.title)}>{detail}</div>}
          </div>
        </div>
        <div className="flex shrink-0 gap-3 [&>*]:flex-1 sm:[&>*]:flex-none">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export function InlineError({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-2xl bg-bad-soft px-4 py-3 text-sm font-bold text-bad-dark animate-rise">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </div>
  );
}
