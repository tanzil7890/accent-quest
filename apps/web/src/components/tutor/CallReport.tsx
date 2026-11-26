"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, AudioWaveform, CircleCheck, Crosshair, Lightbulb, Repeat2, RotateCcw, Trash2 } from "lucide-react";
import type { AccentReport, CallReport as Report } from "@accent-quest/core/tutor-views";
import { Chip, PillTabs, ScoreBadge, Section, SkillLine, SuggestionCard } from "@/components/kit";
import { Pip, PipSays } from "@/components/Pip";
import { Button, ButtonLink, cx } from "@/components/ui";
import { clearScreens, getJson } from "@/lib/screens";
import { speak } from "@/lib/tts";
import { clock, Modal } from "./parts";
import { DrillWordChip, FeedbackCard, HearIt, MarkedText, practiceLine } from "./feedback";

/*
 * After a call (GET /v1/tutor/calls/{id}, the iPhone app's CallReportScreen): the score and
 * estimated level, then three tabs. Overview: Pip's summary, the five skills and how they moved,
 * your accent today, the one thing to work on, what went well, numbers. Fix & learn: mistakes
 * with the rule, phrases to learn, sounds that slipped, word upgrades. Conversation: the whole
 * call with the feedback on each answer.
 */

type Tab = "overview" | "learn" | "talk";

export function CallReport({ callId, fresh, expectReport = true }: { callId: string; fresh?: boolean; expectReport?: boolean }) {
  const router = useRouter();
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    // Straight after a call the report takes a little while: poll every 2 s (up to 2½ minutes).
    (async () => {
      for (let i = 0; i < (fresh ? 75 : 1); i++) {
        try {
          const r = await getJson<Report>(`/tutor/calls/${callId}`);
          if (!live) return;
          setReport(r);
          setError(null);
          if (r.status !== "processing") {
            // New scores: the other tabs' screens are out of date.
            if (fresh) clearScreens();
            return;
          }
        } catch (err) {
          if (!live) return;
          if (i > 2 || !fresh) return setError((err as Error).message);
        }
        await new Promise((r) => setTimeout(r, 2000));
        if (!live) return;
      }
    })();
    return () => {
      live = false;
    };
  }, [callId, fresh, attempt]);

  const remove = async () => {
    try {
      await getJson(`/tutor/calls/${callId}`, { method: "DELETE" });
      clearScreens();
      router.replace("/tutor/calls");
    } catch (err) {
      setError((err as Error).message);
      setConfirmDelete(false);
    }
  };

  if (error && !report) {
    return (
      <div className="flex flex-col items-center gap-4 py-16 text-center">
        <Pip mood="sad" size={96} />
        <p className="font-bold text-muted">{error}</p>
        <Button onClick={() => (setError(null), setAttempt(attempt + 1))}>Try again</Button>
      </div>
    );
  }

  if (!report || report.status === "processing") {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <Pip mood="thinking" size={110} />
        <p className="text-2xl font-black">{expectReport ? `${report?.tutor ?? "Pip"} is writing your report…` : "Getting your feedback…"}</p>
        <p className="max-w-sm font-semibold text-muted">Scores, your mistakes, phrases to learn and what to work on next.</p>
        <span className="mt-2 size-8 animate-spin rounded-full border-4 border-brand/20 border-t-brand" aria-hidden />
      </div>
    );
  }

  const r = report;
  return (
    <div className="flex flex-col gap-6">
      {error && <p className="rounded-2xl bg-bad-soft p-3 text-sm font-bold text-bad">{error}</p>}
      <Hero r={r} />
      <PillTabs
        label="Report"
        value={tab}
        onChange={setTab}
        options={[
          { id: "overview", label: "Overview" },
          { id: "learn", label: "Fix & learn" },
          { id: "talk", label: "Conversation" },
        ]}
      />
      {tab === "overview" && <Overview r={r} />}
      {tab === "learn" && <Learn r={r} />}
      {tab === "talk" && <Conversation r={r} />}
      {!fresh && (
        <button type="button" onClick={() => setConfirmDelete(true)} className="flex items-center gap-1.5 self-center text-sm font-bold text-muted hover:text-bad">
          <Trash2 className="size-4" /> Delete this call
        </button>
      )}
      {confirmDelete && (
        <Modal title="Delete this call?" onClose={() => setConfirmDelete(false)}>
          <p className="font-semibold text-muted">The conversation and its report are deleted. Phrases you saved stay.</p>
          <div className="mt-5 flex gap-3">
            <Button variant="outline" block onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button variant="bad" block onClick={remove}>
              Delete
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Hero({ r }: { r: Report }) {
  return (
    <div className="flex items-center gap-4 rounded-3xl border-2 border-line bg-white p-5">
      {r.overall !== null ? <ScoreBadge score={r.overall} size={76} /> : <Pip size={70} />}
      <div className="min-w-0 flex-1">
        {r.level ? (
          <>
            <p className="text-xl font-black">
              {r.level.id} · {r.level.name}
            </p>
            <p className="text-xs font-bold text-muted">Estimated speaking level</p>
          </>
        ) : (
          <p className="text-xl font-black">{r.topic.title}</p>
        )}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {r.level && <Chip tone="muted">{r.topic.title}</Chip>}
          <Chip tone="sky">{clock(r.seconds)}</Chip>
          <Chip tone="violet">Focus: {r.focus.label}</Chip>
        </div>
      </div>
    </div>
  );
}

function Overview({ r }: { r: Report }) {
  return (
    <>
      <PipSays
        mood={r.summary ? "excited" : "happy"}
        text={
          r.summary ??
          (r.stats.answers === 0
            ? "You didn't say anything in this call, so there's nothing to report yet. Call again whenever you're ready!"
            : r.status === "failed"
              ? "Something went wrong saving this call."
              : "That call was too short for a full report — the feedback on each answer is under Conversation.")
        }
      />
      {r.skills.some((s) => s.score !== null) && (
        <Section title="Your skills">
          <div className="flex flex-col gap-4 rounded-3xl border-2 border-line bg-white p-5">
            {r.skills.map((s) => (
              <SkillLine key={s.id} skill={s} detail={s.detail} />
            ))}
          </div>
        </Section>
      )}
      {r.accent.length > 0 && (
        <Section title="Your accent today">
          {r.accent.map((s) => (
            <AccentCard key={s.id} sound={s} />
          ))}
        </Section>
      )}
      {r.next && (
        <div className="flex flex-col gap-1.5 rounded-3xl border-2 border-violet/30 bg-violet-soft p-5">
          <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-violet">
            <Crosshair className="size-4" /> Work on next
          </p>
          <p className="text-xl font-black">{r.next.title}</p>
          <p className="font-semibold text-ink-soft">{r.next.why}</p>
          <p className="flex items-start gap-1.5 font-bold text-ink">
            <Lightbulb className="mt-0.5 size-4 shrink-0 text-gold-dark" /> {r.next.how}
          </p>
        </div>
      )}
      {r.wins.length > 0 && (
        <Section title="What went well">
          <ul className="flex flex-col gap-2 rounded-3xl border-2 border-line bg-white p-5">
            {r.wins.map((w) => (
              <li key={w} className="flex items-start gap-2 font-semibold">
                <CircleCheck className="mt-0.5 size-5 shrink-0 text-good" /> {w}
              </li>
            ))}
          </ul>
        </Section>
      )}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        <Stat value={r.stats.answers} label="answers" />
        <Stat value={r.stats.words} label="words" />
        <Stat value={r.stats.wpm ?? "–"} label="words/min" />
        <Stat value={r.stats.fillers.total} label="fillers" />
        <Stat value={r.stats.corrections} label="fixes" />
      </div>
    </>
  );
}

function Stat({ value, label }: { value: number | string; label: string }) {
  return (
    <div className="rounded-2xl border-2 border-line bg-white p-3 text-center">
      <p className="text-lg font-black tabular-nums">{value}</p>
      <p className="text-[10px] font-black uppercase tracking-wide text-muted">{label}</p>
    </div>
  );
}

/** "7 of 9 clear · 62 → 81 during the call" (only a real move of 5+ points, as on the live meters). */
function movement(s: AccentReport) {
  const parts: string[] = [];
  if (s.count > 0) parts.push(`${s.clear} of ${s.count} clear`);
  if (s.first !== null && s.last !== null && Math.abs(s.last - s.first) >= 5 && s.count >= 2) parts.push(`${s.first} → ${s.last} during the call`);
  if (!parts.length) parts.push(s.drills.length ? "Practised in this call" : "Not said in this call");
  return parts.join(" · ");
}

function AccentCard({ sound }: { sound: AccentReport }) {
  return (
    <div className="flex flex-col gap-3 rounded-3xl border-2 border-violet/25 bg-white p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 font-black">
            <AudioWaveform className="size-4 text-violet" /> {sound.name}
          </p>
          <p className="text-sm font-semibold">{movement(sound)}</p>
          {sound.course !== null && <p className="text-xs font-semibold text-muted">Your level on this sound: {sound.course}</p>}
        </div>
        {sound.call !== null && <ScoreBadge score={sound.call} size={46} />}
      </div>
      {(sound.good.length > 0 || sound.tricky.length > 0) && (
        <div className="flex flex-wrap gap-1.5">
          {sound.good.map((w) => (
            <span key={w} className="rounded-full bg-good-soft px-2.5 py-1 text-xs font-bold text-good-dark">
              ✓ {w}
            </span>
          ))}
          {sound.tricky.map((w) => (
            <button key={w} type="button" onClick={() => speak(w)} title="Hear it" className="inline-flex items-center gap-1 rounded-full bg-bad-soft px-2.5 py-1 text-xs font-bold text-bad">
              <RotateCcw className="size-3" /> {w}
            </button>
          ))}
        </div>
      )}
      {sound.drills.map((d, i) => (
        <div key={i} className="flex flex-col gap-1.5">
          <p className="text-xs font-black text-violet">
            Practice {i + 1}: {d.words.filter((w) => w.ok).length} of {d.words.length} clear
          </p>
          <div className="flex flex-wrap gap-1.5">
            {d.words.map((w, j) => (
              <DrillWordChip key={j} word={w} />
            ))}
          </div>
        </div>
      ))}
      <p className="flex items-start gap-1.5 text-xs font-semibold">
        <Lightbulb className="mt-px size-3.5 shrink-0 text-gold-dark" /> {sound.tip}
      </p>
    </div>
  );
}

function Learn({ r }: { r: Report }) {
  const empty = !r.mistakes.length && !r.phrases.length && !r.sounds.length && !r.vocabulary?.upgrades.length;
  return (
    <>
      {empty && <PipSays text="Nothing to fix from this call. Nice work!" mood="excited" />}
      {r.mistakes.length > 0 && (
        <Section title="Mistakes to fix">
          <div className="flex flex-col gap-4 rounded-3xl border-2 border-line bg-white p-5">
            {r.mistakes.map((m, i) => (
              <div key={i} className="flex flex-col gap-1">
                <p className="font-black">{m.pattern}</p>
                <p className="text-sm font-semibold text-muted">{m.rule}</p>
                {m.examples.map((e, j) => (
                  <p key={j} className="flex flex-wrap items-baseline gap-x-1.5 text-sm font-bold">
                    <span className="text-bad line-through">{e.wrong}</span>
                    <ArrowRight className="size-3.5 self-center text-muted" strokeWidth={3} />
                    <span className="text-good-dark">{e.right}</span>
                  </p>
                ))}
              </div>
            ))}
          </div>
        </Section>
      )}
      {r.phrases.length > 0 && (
        <Section title="Phrases to learn">
          <div className="flex flex-col gap-3 rounded-3xl border-2 border-line bg-white p-5">
            {r.phrases.map((p, i) => (
              <div key={i} className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="font-black">{p.text}</p>
                  <p className="text-xs font-semibold text-muted">{p.note}</p>
                </div>
                <HearIt text={p.text} className="text-brand" />
              </div>
            ))}
            <ButtonLink href="/tutor/phrases" variant="good" block className="mt-1">
              <Repeat2 className="size-5" /> Practise your phrases
            </ButtonLink>
          </div>
        </Section>
      )}
      {r.sounds.length > 0 && (
        <Section title="Sounds that slipped">
          {r.sounds.map((s) => (
            <SuggestionCard
              key={s.target}
              title={s.name}
              text={`${s.words.map((w) => `“${w}”`).join(", ")} · ${s.tip}`}
              icon={AudioWaveform}
              tint="violet"
              href={`/booster/${s.target}`}
            />
          ))}
        </Section>
      )}
      {r.areas.length > 0 && (
        <Section title="Clear & Confident">
          <div className="flex flex-col gap-4 rounded-3xl border-2 border-line bg-white p-5">
            {r.areas.map((a) => (
              <SkillLine key={a.id} skill={{ id: "confidence", name: a.name, score: a.score, change: null }} />
            ))}
          </div>
        </Section>
      )}
      {r.vocabulary && r.vocabulary.upgrades.length > 0 && (
        <Section title="Word upgrades">
          <div className="flex flex-col gap-2 rounded-3xl border-2 border-line bg-white p-5">
            {r.vocabulary.upgrades.map((u, i) => (
              <p key={i} className="flex flex-wrap items-baseline gap-x-1.5 font-semibold">
                <span className="text-muted">{u.word}</span>
                <ArrowRight className="size-3.5 self-center text-muted" strokeWidth={3} />
                <span>{u.better.join(" · ")}</span>
              </p>
            ))}
          </div>
        </Section>
      )}
    </>
  );
}

function Conversation({ r }: { r: Report }) {
  return (
    <div className="flex flex-col gap-3">
      {r.transcript.map((t, i) =>
        t.who === "tutor" ? (
          <div key={i} className="flex items-start gap-2 pr-10">
            <Pip size={30} />
            <p className="rounded-2xl border-2 border-line bg-white px-3 py-2 font-semibold">{t.text}</p>
          </div>
        ) : t.practice ? (
          <div key={i} className="flex flex-col items-end gap-1 pl-10">
            <p className="text-xs font-black text-good-dark">Practice: “{t.practice.target}”</p>
            <p className="rounded-2xl bg-good px-3 py-2 font-semibold text-white">{t.text}</p>
            <p className={cx("text-xs font-bold", practiceLine.good(t.practice) ? "text-good-dark" : "text-gold-dark")}>
              {practiceLine.headline(t.practice)} · {practiceLine.text(t.practice)}
            </p>
          </div>
        ) : (
          <div key={i} className="flex flex-col items-end gap-2 pl-10">
            <p className="rounded-2xl bg-brand px-3 py-2 font-semibold text-white">
              <MarkedText text={t.text} marks={t.feedback?.marks} dark />
            </p>
            {t.feedback && (
              <div className="w-full max-w-md">
                <FeedbackCard feedback={t.feedback} compact />
              </div>
            )}
          </div>
        ),
      )}
    </div>
  );
}
