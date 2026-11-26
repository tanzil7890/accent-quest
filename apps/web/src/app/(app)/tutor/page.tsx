"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Crosshair, Dumbbell, Flag, Phone, Settings2 } from "lucide-react";
import type { TopicCategory } from "@accent-quest/core/tutor";
import type { TopicCard, TutorHomeView } from "@accent-quest/core/tutor-views";
import { AppPage } from "@/components/AppShell";
import { EmptyHint, Page, PillTabs, Section, SuggestionCard } from "@/components/kit";
import { Pip } from "@/components/Pip";
import { AskDialog, callHref, CallRow, DETAILS_KEY, Modal, SettingsDialog, Toggle, TopicIconTile, TopicTile } from "@/components/tutor/parts";
import { Button, Card, cx, ProgressBar, Skeleton } from "@/components/ui";
import { clearScreens, getJson, useScreen } from "@/lib/screens";

/*
 * The Tutor tab (GET /v1/tutor, the same screen as the iPhone app's): calls with Pip. Today's call
 * on top (planned from the last calls, with accent coaching), then Talk (free talk, a mock
 * interview, real-life situations), Courses (and the Clear & Confident path) and History (your
 * goal, recent calls, what Pip remembers). Your level lives in Progress and the phrases to
 * practise in Practice, each linked from History.
 */

type Pane = "talk" | "courses" | "history";
const PANES: { id: Pane; label: string }[] = [
  { id: "talk", label: "Talk" },
  { id: "courses", label: "Courses" },
  { id: "history", label: "History" },
];

export default function TutorPage() {
  return <AppPage>{() => <TutorScreen />}</AppPage>;
}

function TutorScreen() {
  const router = useRouter();
  const { data: home, reload } = useScreen<TutorHomeView>("/tutor");
  const [pane, setPane] = useState<Pane>("talk");
  const [asking, setAsking] = useState<TopicCard | null>(null);
  const [settings, setSettings] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("tutor.pane") as Pane | null;
      if (saved && PANES.some((p) => p.id === saved)) setPane(saved);
    } catch {}
  }, []);
  const choose = (p: Pane) => {
    setPane(p);
    try {
      localStorage.setItem("tutor.pane", p);
    } catch {}
  };

  if (!home) return <Skeleton />;

  const start = (topic: TopicCard) => {
    if (topic.ask) return setAsking(topic);
    router.push(callHref(topic.id, topic.id === "daily" ? `Chat with ${home.tutor.name}` : topic.title));
  };
  const saved = async () => {
    clearScreens();
    await reload();
  };

  return (
    <Page wide>
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-black tracking-tight">Tutor</h1>
        <button onClick={() => setSettings(true)} className="flex items-center gap-2 rounded-full border-2 border-line bg-white px-3 py-2 text-sm font-black text-brand hover:bg-canvas">
          <Settings2 className="size-4" /> Call settings
        </button>
      </div>

      <TodayCard home={home} onCall={() => start(home.plan.topic)} onAccent={async (on) => {
        await getJson("/tutor/settings", { method: "PUT", body: JSON.stringify({ ...home.settings, accent: on }) });
        await reload();
      }} />

      <PillTabs label="Tutor sections" value={pane} onChange={choose} options={PANES} className="sticky top-[72px] z-20 shadow-sm" />

      {pane === "talk" && <TalkPane home={home} onPick={start} />}
      {pane === "courses" && <CoursesPane home={home} reload={reload} />}
      {pane === "history" && <HistoryPane home={home} />}

      {asking && (
        <AskDialog
          topic={asking}
          onClose={() => setAsking(null)}
          onStart={(details) => {
            try {
              sessionStorage.setItem(DETAILS_KEY, details);
            } catch {}
            router.push(callHref(asking.id, asking.title));
          }}
        />
      )}
      {settings && <SettingsDialog initial={home.settings} sounds={home.accent.sounds} onClose={() => setSettings(false)} onSaved={saved} />}
    </Page>
  );
}

/** Today's call: what it's about and why, the focus, accent coaching, and the button. */
function TodayCard({ home, onCall, onAccent }: { home: TutorHomeView; onCall: () => void; onAccent: (on: boolean) => Promise<void> }) {
  const { plan } = home;
  const [accent, setAccent] = useState(home.accent.on);
  useEffect(() => setAccent(home.accent.on), [home.accent.on]);
  const sounds = home.accent.sounds.map((s) => s.name);
  return (
    <div className="rounded-[28px] bg-gradient-to-br from-brand to-violet p-5 text-white shadow-[0_5px_0_var(--color-violet-dark)] sm:p-6">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-black uppercase tracking-widest opacity-85">
            {plan.course ? `Step ${plan.course.step + 1} of ${plan.course.total} · ${plan.course.title}` : "Today's call"}
          </p>
          <p className="mt-1 text-2xl font-black sm:text-3xl">{plan.topic.id === "daily" ? `Chat with ${home.tutor.name}` : plan.topic.title}</p>
          <p className="mt-1 font-semibold opacity-90">{plan.reason}</p>
        </div>
        <span className="hidden rounded-full bg-white/90 p-2 sm:block">
          <Pip mood="excited" size={64} />
        </span>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <div className="flex gap-3 rounded-2xl bg-white/15 p-3">
          <Crosshair className="mt-0.5 size-5 shrink-0" />
          <div className="min-w-0">
            <p className="font-black">Focus: {plan.focus.label}</p>
            <p className="text-sm font-semibold opacity-90">{plan.focus.tip}</p>
            {plan.fix && <p className="mt-1 text-sm font-black opacity-95">Also from last call: {plan.fix}</p>}
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-2xl bg-white/15 p-3">
          <span className="text-xl" aria-hidden>
            👄
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-black">Accent coaching</p>
            <p className="text-sm font-semibold opacity-90">
              {accent
                ? sounds.length
                  ? `Sounds today: ${sounds.join(" · ")}`
                  : `${home.tutor.name} will find your trickiest sounds as you talk`
                : "Work on your accent while you chat"}
            </p>
          </div>
          <Toggle
            checked={accent}
            label="Accent coaching"
            onChange={(on) => {
              setAccent(on);
              void onAccent(on);
            }}
          />
        </div>
      </div>
      {!home.available && <p className="mt-3 text-sm font-black">Calls need speech scoring, the voice and the AI on the server.</p>}
      {home.available && home.minutes.left <= 0 && <p className="mt-3 text-sm font-black">You&apos;ve used today&apos;s {home.minutes.limit} minutes. Come back tomorrow!</p>}
      <div className="mt-4 flex items-stretch gap-3">
        <Button variant="good" size="lg" block onClick={onCall} disabled={!home.available || home.minutes.left <= 0}>
          <Phone className="size-5 fill-current" /> Call {home.tutor.name}
        </Button>
        <span className="flex w-20 shrink-0 flex-col items-center justify-center rounded-2xl bg-white/15">
          <span className="text-xl font-black tabular-nums">{home.minutes.left}</span>
          <span className="text-[10px] font-black uppercase">min left</span>
        </span>
      </div>
    </div>
  );
}

function TalkPane({ home, onPick }: { home: TutorHomeView; onPick: (t: TopicCard) => void }) {
  const [shelf, setShelf] = useState<TopicCategory | "all">("all");
  const quick = home.quick.filter((t) => t.id !== "daily");
  const shown = shelf === "all" ? home.topics : home.topics.filter((t) => t.category === shelf);
  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3">
        {quick.map((t) => (
          <TopicTile key={t.id} topic={t} onPick={onPick} />
        ))}
      </div>
      <Section title="Real-life situations" sub="Pip plays the other person. Best fit for you first.">
        <div className="flex flex-wrap gap-2">
          {[{ id: "all" as const, title: "All" }, ...home.categories].map((c) => (
            <button
              key={c.id}
              onClick={() => setShelf(c.id)}
              className={cx("rounded-full border-2 px-4 py-1.5 text-sm font-black", shelf === c.id ? "border-ink bg-ink text-white" : "border-line bg-white text-ink-soft hover:bg-canvas")}
            >
              {c.title}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {shown.map((t) => (
            <TopicTile key={t.id} topic={t} onPick={onPick} />
          ))}
        </div>
      </Section>
    </div>
  );
}

type Course = TutorHomeView["courses"][number];

function CoursesPane({ home, reload }: { home: TutorHomeView; reload: () => Promise<void> }) {
  const router = useRouter();
  const [open, setOpen] = useState<Course | null>(null);
  const active = home.courses.find((c) => c.active);
  const others = home.courses.filter((c) => !c.active);
  const follow = async (id: string) => {
    await getJson("/tutor/course", { method: "POST", body: JSON.stringify({ course: id }) });
    setOpen(null);
    await reload();
  };
  return (
    <div className="flex flex-col gap-6">
      {active ? (
        <Card className="flex flex-col gap-4 p-5">
          <div className="flex items-center gap-3">
            <TopicIconTile icon={active.icon} size={48} />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-black uppercase tracking-widest text-brand">Your course</p>
              <p className="text-xl font-black">{active.title}</p>
              <p className="text-sm font-semibold text-muted">{active.blurb}</p>
            </div>
          </div>
          <ProgressBar value={active.total ? active.done / active.total : 0} className="h-3" barClassName="bg-brand" />
          <ol className="flex flex-col gap-2">
            {active.steps.map((s, i) => {
              const next = i === active.done;
              return (
                <li key={s.title} className={cx("flex items-center gap-3 rounded-2xl p-2", next && "bg-brand-soft")}>
                  <span className={cx("flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-black", s.done ? "bg-good text-white" : next ? "bg-brand text-white" : "bg-canvas text-muted")}>
                    {s.done ? "✓" : i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-black">{s.title}</span>
                    <span className="block text-sm font-semibold text-muted">{s.aim}</span>
                  </span>
                  {next && (
                    <Button size="sm" variant="good" onClick={() => router.push(callHref(s.topic, s.title))}>
                      <Phone className="size-4" /> Call
                    </Button>
                  )}
                </li>
              );
            })}
          </ol>
        </Card>
      ) : (
        <EmptyHint>Follow a course and each call becomes the next step of it.</EmptyHint>
      )}

      <Section title={active ? "Other courses" : "Courses"}>
        <div className="grid gap-3 md:grid-cols-2">
          {others.map((c) => (
            <button key={c.id} onClick={() => setOpen(c)} className="btn3d flex items-center gap-3 rounded-3xl border-2 border-line bg-white p-4 text-left [--shade:var(--color-line)]">
              <TopicIconTile icon={c.icon} />
              <span className="min-w-0 flex-1">
                <span className="block font-black">{c.title}</span>
                <span className="block text-sm font-semibold text-muted">
                  {c.done}/{c.total} steps{c.next ? ` · next: ${c.next}` : ""}
                </span>
              </span>
              <ChevronRight className="size-4 text-muted" />
            </button>
          ))}
        </div>
      </Section>

      {home.confident && (
        <SuggestionCard
          title="Clear & Confident path"
          text={`${home.confident.graduated} of ${home.confident.total} levels graduated · speak clearly and confidently at work.`}
          icon={Flag}
          tint="flame"
          href="/tutor/confident"
        />
      )}

      {open && (
        <Modal title={open.title} onClose={() => setOpen(null)}>
          <p className="font-semibold text-muted">{open.blurb}</p>
          <ol className="my-4 flex flex-col gap-2">
            {open.steps.map((s, i) => (
              <li key={s.title} className="flex gap-3">
                <span className={cx("flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-black", s.done ? "bg-good text-white" : "bg-canvas text-muted")}>{s.done ? "✓" : i + 1}</span>
                <span>
                  <span className="block font-black">{s.title}</span>
                  <span className="block text-sm font-semibold text-muted">{s.aim}</span>
                </span>
              </li>
            ))}
          </ol>
          <Button size="lg" block onClick={() => follow(open.id)}>
            Follow this course
          </Button>
        </Modal>
      )}
    </div>
  );
}

function HistoryPane({ home }: { home: TutorHomeView }) {
  const goal = home.goal;
  return (
    <div className="flex flex-col gap-5">
      {home.level && (
        <Link href="/progress" className="flex items-center gap-3 rounded-3xl border-2 border-line bg-white p-4 transition hover:bg-canvas">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-brand text-lg font-black text-white">{home.level.id}</span>
          <span className="min-w-0 flex-1">
            <span className="block font-black">
              {home.level.name} · {home.level.overall}/100
            </span>
            <span className="block text-sm font-semibold text-muted">Your speaking level and skills are in Progress</span>
          </span>
          <ChevronRight className="size-5 text-muted" />
        </Link>
      )}
      {(home.phrases.total > 0 || home.review.mistakes.length > 0) && (
        <SuggestionCard
          title={home.phrases.due > 0 ? `${home.phrases.due} phrase${home.phrases.due === 1 ? "" : "s"} to practise` : "Practise what came up"}
          text="Phrases and mistakes from your calls are in Practice."
          icon={Dumbbell}
          tint="good"
          href={home.phrases.due > 0 ? "/tutor/phrases" : "/practice"}
        />
      )}
      <Link href="/tutor/memory" className="flex items-center gap-3 rounded-3xl border-2 border-line bg-white p-4 transition hover:bg-canvas">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-flame text-white">
          <Flag className="size-6" />
        </span>
        <span className="min-w-0 flex-1">
          {goal ? (
            <>
              <span className="block font-black">{goal.text}</span>
              <span className="block text-sm font-semibold text-muted">{daysText(goal.daysLeft)}</span>
            </>
          ) : (
            <>
              <span className="block font-black">Practising for something?</span>
              <span className="block text-sm font-semibold text-muted">Add your goal and date — calls will rehearse for it.</span>
            </>
          )}
        </span>
        <ChevronRight className="size-5 text-muted" />
      </Link>
      <Section title="Recent calls" right={home.recent.length ? <Link href="/tutor/calls" className="text-sm font-black text-brand">All calls</Link> : undefined}>
        {home.recent.length ? (
          <div className="flex flex-col gap-2">
            {home.recent.map((c) => (
              <CallRow key={c.id} call={c} />
            ))}
          </div>
        ) : (
          <EmptyHint>Your calls and their reports will be here.</EmptyHint>
        )}
      </Section>
      <Link href="/tutor/memory" className="flex items-center gap-3 rounded-3xl border-2 border-line bg-white p-4 transition hover:bg-canvas">
        <Pip size={44} />
        <span className="min-w-0 flex-1">
          <span className="block font-black">What {home.tutor.name} remembers</span>
          <span className="block text-sm font-semibold text-muted">{home.notes > 0 ? `${home.notes} notes from your calls · see or delete them` : "Notes from your calls appear here"}</span>
        </span>
        <ChevronRight className="size-5 text-muted" />
      </Link>
    </div>
  );
}

function daysText(days: number | null): string {
  if (days === null) return "Your goal";
  if (days < 0) return "This date has passed — update your goal?";
  if (days === 0) return "Today — good luck!";
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}
