"use client";

import { useState } from "react";
import { BadgeCheck, CircleDashed, Trash2 } from "lucide-react";
import type { PhraseList, PhraseView } from "@accent-quest/core/tutor-views";
import type { SpeechScore } from "@accent-quest/core/scoring";
import { AppPage } from "@/components/AppShell";
import { ListenButtons, MicButton } from "@/components/audio";
import { BackLink, Page, PageHeader, ScoreBadge, Section } from "@/components/kit";
import { PipSays } from "@/components/Pip";
import { Button, cx, Skeleton } from "@/components/ui";
import { CAPTURE_ERROR_TEXT, useSpeechCapture } from "@/hooks/useSpeechCapture";
import { clearScreens, getJson, useScreen } from "@/lib/screens";

/*
 * Phrases saved from calls (GET /v1/tutor/phrases, the app's PhrasesScreen): say each due phrase,
 * get scored, and it comes back later (spaced repetition: POST /tutor/phrases/{id}/review).
 */

export default function PhrasesPage() {
  return <AppPage>{() => <Phrases />}</AppPage>;
}

function Phrases() {
  const { data, error, reload } = useScreen<PhraseList>("/tutor/phrases");
  // The due list as it was when the page opened (reviewing one doesn't reshuffle it).
  const [due, setDue] = useState<PhraseView[] | null>(null);
  const [index, setIndex] = useState(0);
  const [reviewed, setReviewed] = useState(0);
  const queue = due ?? data?.due ?? null;

  const remove = async (p: PhraseView) => {
    await getJson(`/tutor/phrases/${p.id}`, { method: "DELETE" }).catch(() => {});
    clearScreens();
    await reload();
  };

  return (
    <Page>
      <BackLink href="/tutor">Tutor</BackLink>
      <PageHeader title="Your phrases" sub="Natural phrases from your calls. Say each one; it comes back when it's time to review." />
      {error && <p className="rounded-2xl bg-bad-soft p-3 text-sm font-bold text-bad">{error}</p>}
      {!queue ? (
        <Skeleton />
      ) : index < queue.length ? (
        <Practise
          key={queue[index].id}
          phrase={queue[index]}
          n={index + 1}
          total={queue.length}
          onDone={() => {
            if (!due) setDue(queue);
            setReviewed(reviewed + 1);
          }}
          onNext={() => {
            if (!due) setDue(queue);
            setIndex(index + 1);
          }}
        />
      ) : (
        <PipSays
          mood="excited"
          text={
            reviewed > 0
              ? `Nice work — ${reviewed} phrase${reviewed === 1 ? "" : "s"} reviewed. They'll come back when it's time.`
              : "Nothing to review right now. New phrases arrive after each call."
          }
        />
      )}
      {data && data.all.length > 0 && (
        <Section title="All saved phrases">
          <div className="divide-y-2 divide-line rounded-3xl border-2 border-line bg-white">
            {data.all.map((p) => (
              <div key={p.id} className="flex items-start gap-3 p-4">
                {p.box >= 4 ? <BadgeCheck className="mt-0.5 size-5 shrink-0 text-good" /> : <CircleDashed className="mt-0.5 size-5 shrink-0 text-muted" />}
                <div className="min-w-0 flex-1">
                  <p className="font-black">{p.text}</p>
                  <p className="text-xs font-semibold text-muted">
                    {p.note}
                    {p.due ? " · due now" : ` · next ${new Date(`${p.dueDay}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`}
                  </p>
                </div>
                <button type="button" onClick={() => remove(p)} aria-label={`Delete “${p.text}”`} className="rounded-full p-1.5 text-muted hover:bg-bad-soft hover:text-bad">
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}
          </div>
        </Section>
      )}
    </Page>
  );
}

function Practise({ phrase, n, total, onDone, onNext }: { phrase: PhraseView; n: number; total: number; onDone: () => void; onNext: () => void }) {
  const capture = useSpeechCapture();
  const [result, setResult] = useState<SpeechScore | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const say = async () => {
    setProblem(null);
    const r = await capture.start({ kind: "phrase", text: phrase.text });
    if (r.error) return setProblem(CAPTURE_ERROR_TEXT[r.error]);
    if (!r.score) return setProblem(CAPTURE_ERROR_TEXT.other);
    setResult(r.score);
    onDone();
    await getJson(`/tutor/phrases/${phrase.id}/review`, { method: "POST", body: JSON.stringify({ score: Math.round(r.score.score) }) }).catch(() => {});
    clearScreens();
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-3xl border-2 border-line bg-white p-5">
        <p className="text-xs font-black uppercase tracking-widest text-muted">
          Phrase {n} of {total}
        </p>
        <p className="text-2xl font-black">{phrase.text}</p>
        {phrase.said && (
          <p className="text-sm font-semibold text-muted">
            You said: <span className="line-through">{phrase.said}</span>
          </p>
        )}
        <p className="text-sm font-semibold text-ink-soft">{phrase.note}</p>
        <ListenButtons text={phrase.text} size="md" />
      </div>
      {result ? (
        <>
          <div className="flex items-center gap-4 rounded-3xl border-2 border-line bg-white p-5">
            <ScoreBadge score={result.score} size={64} />
            <div className="min-w-0 flex-1">
              <p className="font-black">{result.message}</p>
              {result.words && (
                <p className="mt-1 flex flex-wrap gap-x-1.5 text-sm font-bold">
                  {result.words.map((w, i) => (
                    <span key={i} className={cx(w.status === "ok" ? "text-good-dark" : "text-bad")} title={w.note ?? undefined}>
                      {w.word}
                    </span>
                  ))}
                </p>
              )}
            </div>
          </div>
          <Button variant="good" size="lg" block onClick={onNext}>
            Next
          </Button>
        </>
      ) : (
        <div className="flex flex-col items-center gap-2">
          <MicButton status={capture.status} level={capture.level} onStart={say} onStop={capture.stop} />
          <p className="min-h-5 text-sm font-semibold text-muted">{capture.interim || (capture.status === "listening" ? "Listening…" : "Tap and say the phrase")}</p>
          {problem && <p className="text-sm font-bold text-bad">{problem}</p>}
          <button type="button" onClick={onNext} className="text-sm font-black text-muted hover:text-ink">
            Skip
          </button>
        </div>
      )}
    </div>
  );
}
