"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  BarChart3,
  BookOpen,
  Briefcase,
  ChevronRight,
  Coffee,
  Handshake,
  Heart,
  Mic,
  MessagesSquare,
  Plane,
  Presentation,
  Shield,
  Sparkles,
  Star,
  Users,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { TopicIcon, TutorSettings } from "@accent-quest/core/tutor";
import type { CallListItem, TopicCard, TutorHomeView } from "@accent-quest/core/tutor-views";
import { Chip, tone } from "@/components/kit";
import { Button, cx } from "@/components/ui";
import { getJson } from "@/lib/screens";

/** Each topic's icon and color, as in the iPhone app (Backend+Tutor.swift). */
export const TOPIC_ICONS: Record<TopicIcon, { icon: LucideIcon; tile: string }> = {
  sparkles: { icon: Sparkles, tile: "bg-violet" },
  chat: { icon: MessagesSquare, tile: "bg-sky" },
  book: { icon: BookOpen, tile: "bg-sky" },
  briefcase: { icon: Briefcase, tile: "bg-brand" },
  chart: { icon: BarChart3, tile: "bg-brand" },
  people: { icon: Users, tile: "bg-good" },
  handshake: { icon: Handshake, tile: "bg-good" },
  present: { icon: Presentation, tile: "bg-flame" },
  mic: { icon: Mic, tile: "bg-flame" },
  bolt: { icon: Zap, tile: "bg-flame" },
  plane: { icon: Plane, tile: "bg-gold" },
  coffee: { icon: Coffee, tile: "bg-gold" },
  star: { icon: Star, tile: "bg-gold" },
  heart: { icon: Heart, tile: "bg-bad" },
  shield: { icon: Shield, tile: "bg-bad" },
};

export function TopicIconTile({ icon, size = 44 }: { icon: TopicIcon; size?: number }) {
  const t = TOPIC_ICONS[icon] ?? TOPIC_ICONS.chat;
  const Icon = t.icon;
  return (
    <span className={cx("flex shrink-0 items-center justify-center rounded-2xl text-white shadow-[0_3px_0_rgba(0,0,0,0.12)]", t.tile)} style={{ width: size, height: size }}>
      <Icon style={{ width: size * 0.48, height: size * 0.48 }} strokeWidth={2.5} />
    </span>
  );
}

/** Details for the next call (a mock interview's job), kept out of the address bar. */
export const DETAILS_KEY = "aq.call.details";

/** "4:05" from seconds. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Where a call about a topic starts (details, like the job for a mock interview, go separately). */
export function callHref(topic: string, title?: string) {
  return `/tutor/call?topic=${encodeURIComponent(topic)}${title ? `&title=${encodeURIComponent(title)}` : ""}`;
}

/** A topic to call about: icon, title, one line. */
export function TopicTile({ topic, onPick }: { topic: TopicCard; onPick: (t: TopicCard) => void }) {
  return (
    <button
      onClick={() => onPick(topic)}
      className="btn3d flex h-full flex-col items-start gap-2 rounded-3xl border-2 border-line bg-white p-4 text-left [--shade:var(--color-line)]"
    >
      <TopicIconTile icon={topic.icon} />
      <span className="font-black leading-tight text-ink">{topic.title}</span>
      <span className="line-clamp-2 text-sm font-semibold text-muted">{topic.blurb}</span>
    </button>
  );
}

/** One past call: topic, when, how long, its score. */
export function CallRow({ call }: { call: CallListItem }) {
  const when = new Date(call.at).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  return (
    <Link href={`/tutor/calls/${call.id}`} className="flex items-center gap-3 rounded-3xl border-2 border-line bg-white p-3 transition hover:bg-canvas">
      <TopicIconTile icon={call.topic.icon} size={40} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-black text-ink">{call.topic.title}</span>
        <span className="block text-sm font-semibold text-muted">
          {when} · {clock(call.seconds)}
          {call.status === "processing" ? " · report on its way" : call.status === "failed" ? " · no report" : ""}
        </span>
      </span>
      {call.level && <Chip tone="brand">{call.level}</Chip>}
      {call.overall !== null && <span className={cx("text-lg font-black tabular-nums", tone(call.overall).text)}>{call.overall}</span>}
      <ChevronRight className="size-4 text-muted" />
    </Link>
  );
}

/** A dialog over the page (Escape or the backdrop closes it). */
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    box.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={onClose}>
      <div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        className={cx("max-h-[90dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 outline-none sm:rounded-3xl", wide ? "sm:max-w-2xl" : "sm:max-w-md")}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-xl font-black">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-muted hover:bg-canvas">
            <X className="size-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** An on/off switch. */
export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cx("relative h-7 w-12 shrink-0 rounded-full transition", checked ? "bg-good" : "bg-line")}
    >
      <span className={cx("absolute top-0.5 size-6 rounded-full bg-white shadow transition-all", checked ? "left-[22px]" : "left-0.5")} />
    </button>
  );
}

const CORRECTIONS: { id: TutorSettings["corrections"]; label: string; detail: string }[] = [
  { id: "gentle", label: "Gentle", detail: "Corrections on screen; Pip uses the right form in its reply." },
  { id: "direct", label: "Correct me out loud", detail: "Pip starts its reply with one short fix." },
  { id: "screen", label: "Never interrupt me", detail: "Corrections only on screen and in the report." },
];

/** Call settings (PUT /v1/tutor/settings): accent coaching, corrections, pace, feedback during the call. */
export function SettingsDialog({
  initial,
  sounds,
  onClose,
  onSaved,
}: {
  initial: TutorSettings;
  sounds: TutorHomeView["accent"]["sounds"];
  onClose: () => void;
  onSaved: (s: TutorSettings) => void;
}) {
  const [s, setS] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setSaving(true);
    try {
      const saved = await getJson<TutorSettings>("/tutor/settings", { method: "PUT", body: JSON.stringify(s) });
      onSaved(saved);
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };
  return (
    <Modal title="Call settings" onClose={onClose}>
      <div className="flex flex-col gap-5">
        <div className="rounded-2xl border-2 border-line p-4">
          <div className="flex items-center gap-3">
            <span className="flex-1 font-black">Accent coaching</span>
            <Toggle checked={s.accent} onChange={(accent) => setS({ ...s, accent })} label="Accent coaching" />
          </div>
          <p className="mt-1 text-sm font-semibold text-muted">
            {s.accent
              ? "Every call becomes accent practice too: Pip steers the chat toward words with your trickiest sounds, checks each one as you speak, and stops for a quick three-word practice when one slips."
              : "Turn on to work on your accent in every call: your trickiest sounds are checked live, with quick practice when one slips."}
          </p>
          {s.accent && sounds.length > 0 && (
            <ul className="mt-3 flex flex-col gap-2">
              {sounds.map((t) => (
                <li key={t.id} className="rounded-xl bg-canvas px-3 py-2">
                  <p className="text-sm font-black">{t.name}</p>
                  <p className="text-xs font-semibold text-muted">
                    {t.course !== null ? `Your level: ${t.course}` : "Common for speakers of your language"} · like {t.example}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-black uppercase tracking-wide text-muted">When you make a mistake</legend>
          {CORRECTIONS.map((c) => (
            <label key={c.id} className={cx("flex cursor-pointer gap-3 rounded-2xl border-2 p-3", s.corrections === c.id ? "border-brand bg-brand-soft" : "border-line")}>
              <input type="radio" name="corrections" checked={s.corrections === c.id} onChange={() => setS({ ...s, corrections: c.id })} className="mt-1 accent-[var(--color-brand)]" />
              <span>
                <span className="block font-black">{c.label}</span>
                <span className="block text-sm font-semibold text-muted">{c.detail}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="flex flex-col gap-3">
          <p className="text-sm font-black uppercase tracking-wide text-muted">During the call</p>
          <div className="grid grid-cols-2 gap-1 rounded-full border-2 border-line p-1">
            {(["normal", "slow"] as const).map((pace) => (
              <button key={pace} onClick={() => setS({ ...s, pace })} className={cx("rounded-full py-2 text-sm font-black", s.pace === pace ? "bg-brand text-white" : "text-muted")}>
                {pace === "normal" ? "Normal pace" : "Slower, simpler"}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <span className="flex-1 font-bold">Feedback during the call</span>
            <Toggle checked={s.liveFeedback} onChange={(liveFeedback) => setS({ ...s, liveFeedback })} label="Feedback during the call" />
          </div>
        </div>
        {error && <p className="text-sm font-bold text-bad">{error}</p>}
        <Button size="lg" block onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>
    </Modal>
  );
}

/** Before a mock interview: which job (or the job description). */
export function AskDialog({ topic, onClose, onStart }: { topic: TopicCard; onClose: () => void; onStart: (details: string) => void }) {
  const [details, setDetails] = useState("");
  return (
    <Modal title={topic.title} onClose={onClose}>
      <label className="flex flex-col gap-2">
        <span className="font-black">{topic.ask?.label ?? "Tell me about it"}</span>
        <textarea
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          rows={5}
          placeholder={topic.ask?.placeholder}
          className="rounded-2xl border-2 border-line p-3 font-semibold outline-none focus:border-brand"
        />
      </label>
      <Button size="lg" block className="mt-4" disabled={!details.trim()} onClick={() => onStart(details.trim())}>
        Start the interview
      </Button>
    </Modal>
  );
}
