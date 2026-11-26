"use client";

import { useEffect, useState } from "react";
import { Target, Trash2 } from "lucide-react";
import type { TutorMemoryView } from "@accent-quest/core/tutor-views";
import { AppPage } from "@/components/AppShell";
import { BackLink, EmptyHint, Page, PageHeader, Section } from "@/components/kit";
import { Modal, Toggle } from "@/components/tutor/parts";
import { Button, Skeleton } from "@/components/ui";
import { clearScreens, getJson, useScreen } from "@/lib/screens";

/*
 * Memory & goal (GET /v1/tutor/memory, the app's TutorMemoryScreen): what you're practising for
 * (Pip plans calls around it), and the short notes Pip keeps between calls, each deletable.
 */

export default function MemoryPage() {
  return <AppPage>{() => <Memory />}</AppPage>;
}

const inAWeek = () => {
  const d = new Date(Date.now() + 7 * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function Memory() {
  const { data, error: loadError } = useScreen<TutorMemoryView>("/tutor/memory");
  const [memory, setMemory] = useState<TutorMemoryView | null>(null);
  const [goal, setGoal] = useState("");
  const [hasDate, setHasDate] = useState(false);
  const [date, setDate] = useState(inAWeek);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmForget, setConfirmForget] = useState(false);

  const apply = (m: TutorMemoryView) => {
    setMemory(m);
    setGoal(m.goal?.text ?? "");
    setHasDate(!!m.goal?.date);
    if (m.goal?.date) setDate(m.goal.date);
  };
  useEffect(() => {
    if (data && !memory) apply(data);
  }, [data, memory]);

  const run = async (work: () => Promise<TutorMemoryView>) => {
    setError(null);
    try {
      apply(await work());
      clearScreens();
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    }
  };
  const saveGoal = async () => {
    setSaving(true);
    const text = goal.trim().slice(0, 200);
    const ok = await run(() => getJson("/tutor/goal", { method: "PUT", body: JSON.stringify({ text, date: hasDate && text ? date : null }) }));
    setSaving(false);
    if (ok) {
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    }
  };
  const forget = (id: string) => run(() => getJson(`/tutor/memory/notes/${id}`, { method: "DELETE" }));
  const tutor = memory?.tutor ?? "Pip";

  return (
    <Page>
      <BackLink href="/tutor">Tutor</BackLink>
      <PageHeader title="Memory & goal" sub={`What you're working toward, and what ${tutor} remembers about you.`} />
      {(error || loadError) && <p className="rounded-2xl bg-bad-soft p-3 text-sm font-bold text-bad">{error || loadError}</p>}
      {!memory ? (
        <Skeleton />
      ) : (
        <>
          <Section title="What are you practising for?" sub={`${tutor} plans your calls around it, and rehearses with you as the date gets close.`}>
            <div className="flex flex-col gap-4 rounded-3xl border-2 border-line bg-white p-5">
              <label className="flex items-start gap-3">
                <Target className="mt-3 size-5 shrink-0 text-flame" />
                <textarea
                  value={goal}
                  onChange={(e) => setGoal(e.target.value)}
                  maxLength={200}
                  rows={2}
                  placeholder="e.g. Job interview at a bank"
                  aria-label="Your goal"
                  className="flex-1 resize-none rounded-2xl border-2 border-line p-3 font-semibold outline-none focus:border-brand"
                />
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <span className="flex-1 font-bold">It has a date</span>
                <Toggle checked={hasDate} onChange={setHasDate} label="It has a date" />
              </div>
              {hasDate && (
                <input
                  type="date"
                  value={date}
                  min={new Date().toISOString().slice(0, 10)}
                  onChange={(e) => setDate(e.target.value)}
                  aria-label="Date"
                  className="rounded-2xl border-2 border-line p-3 font-bold outline-none focus:border-brand"
                />
              )}
              <Button onClick={saveGoal} disabled={saving} className="self-start">
                {saving ? "Saving…" : saved ? "Saved ✓" : "Save goal"}
              </Button>
            </div>
          </Section>

          <Section
            title={`What ${tutor} remembers`}
            sub="Notes are short text, never recordings."
            right={
              memory.notes.length > 0 ? (
                <button type="button" onClick={() => setConfirmForget(true)} className="text-sm font-black text-bad">
                  Forget everything
                </button>
              ) : undefined
            }
          >
            {memory.notes.length ? (
              <div className="divide-y-2 divide-line rounded-3xl border-2 border-line bg-white">
                {memory.notes.map((n) => (
                  <div key={n.id} className="flex items-start gap-3 p-4">
                    <p className="flex-1 font-semibold">{n.text}</p>
                    <button type="button" onClick={() => forget(n.id)} aria-label="Forget this note" title="Forget" className="rounded-full p-1.5 text-muted hover:bg-bad-soft hover:text-bad">
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyHint>Nothing yet. After each call, {tutor} keeps a few short notes — like your job or an upcoming event — so it can follow up next time.</EmptyHint>
            )}
          </Section>
        </>
      )}
      {confirmForget && (
        <Modal title="Forget every note?" onClose={() => setConfirmForget(false)}>
          <p className="font-semibold text-muted">Your calls and progress stay. This can&apos;t be undone.</p>
          <div className="mt-5 flex gap-3">
            <Button variant="outline" block onClick={() => setConfirmForget(false)}>
              Cancel
            </Button>
            <Button
              variant="bad"
              block
              onClick={async () => {
                setConfirmForget(false);
                await forget("all");
              }}
            >
              Forget everything
            </Button>
          </div>
        </Modal>
      )}
    </Page>
  );
}
