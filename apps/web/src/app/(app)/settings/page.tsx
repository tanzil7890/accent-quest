"use client";

import { useState } from "react";
import { Check, CircleCheck, CircleDashed } from "lucide-react";
import { AppPage } from "@/components/AppShell";
import { ListenButtons } from "@/components/audio";
import { Button, Card, cx } from "@/components/ui";
import { ACCENTS, DAILY_GOALS } from "@accent-quest/core/curriculum";
import { ENGLISH_GOALS, FIELDS, NATIVE_LANGUAGES } from "@accent-quest/core/bank";
import type { Profile, Track } from "@accent-quest/core/types";
import { ROLES, TRACKS } from "@accent-quest/core/confident";
import { useOrganization } from "@clerk/nextjs";
import { SharingCard } from "@/components/team/SharingCard";

function CompanySharing({ profile }: { profile: Profile | null }) {
  const { organization } = useOrganization();
  if (!organization) return null;
  return <SharingCard orgName={organization.name} sharing={profile?.orgSharing ?? null} />;
}
import { resetProgress, updateProfile } from "@/lib/store";
import { useFeatures, type Features } from "@/lib/features";
import { VOICE_PREVIEW_PHRASE } from "@accent-quest/core/phrases";

export default function SettingsPage() {
  return (
    <AppPage>
      {(state) => (
        <SettingsForm
          key={state.profile?.createdAt}
          initialName={state.profile?.name ?? ""}
          goal={state.profile?.dailyGoal ?? 50}
          profile={state.profile}
        />
      )}
    </AppPage>
  );
}

/**
 * Which courses are on, and which one the home screen opens on. Turning a course off only
 * hides it: its levels, scores and history stay, and come back when it's turned on again.
 */
function CoursesCard({ profile, onError }: { profile: Profile | null; onError: (e: string) => void }) {
  const tracks = profile?.tracks ?? ["accent"];
  const main = profile?.mainTrack ?? tracks[0];
  const save = (next: Track[], nextMain: Track) =>
    void updateProfile({ tracks: next, mainTrack: next.includes(nextMain) ? nextMain : next[0] }).catch(() => onError("Couldn't save your courses."));
  const toggle = (t: Track) => {
    const on = tracks.includes(t);
    if (on && tracks.length === 1) return; // always at least one course
    const next = on ? tracks.filter((x) => x !== t) : TRACKS.map((x) => x.id).filter((id) => id === t || tracks.includes(id));
    save(next, main);
  };
  return (
    <Card className="p-5">
      <h2 className="mb-1 text-lg font-black">Your courses</h2>
      <p className="mb-4 text-sm font-semibold text-muted">
        Turn a course off any time — your levels and scores are kept and come back when you turn it on again.
      </p>
      <div className="grid gap-3">
        {TRACKS.map((t) => {
          const on = tracks.includes(t.id);
          return (
            <div key={t.id} className={cx("flex items-center gap-4 rounded-2xl border-2 p-4", on ? "border-brand bg-brand-soft" : "border-line")}>
              <span className="text-3xl leading-none">{t.emoji}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-black">{t.name}</span>
                <span className="block text-sm font-semibold text-muted">{t.tagline}</span>
                {on && tracks.length > 1 && (
                  <button
                    type="button"
                    onClick={() => save(tracks, t.id)}
                    disabled={main === t.id}
                    className={cx(
                      "mt-2 rounded-full px-3 py-1 text-xs font-black uppercase tracking-wide",
                      main === t.id ? "bg-brand text-white" : "bg-white text-brand hover:bg-canvas",
                    )}
                  >
                    {main === t.id ? "Main focus" : "Make main focus"}
                  </button>
                )}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={`${t.name} course`}
                disabled={on && tracks.length === 1}
                onClick={() => toggle(t.id)}
                className={cx(
                  "relative h-8 w-14 shrink-0 rounded-full transition-colors disabled:opacity-60",
                  on ? "bg-brand" : "bg-line",
                )}
              >
                <span className={cx("absolute top-1 size-6 rounded-full bg-white shadow transition-all", on ? "left-7" : "left-1")} />
              </button>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

const SELECT =
  "mt-2 h-12 w-full rounded-2xl border-2 border-line bg-canvas px-4 font-bold outline-none focus:border-brand focus:bg-white";

function SettingsForm({ initialName, goal, profile }: { initialName: string; goal: number; profile: Profile | null }) {
  const [name, setName] = useState(initialName);
  const [confirmReset, setConfirmReset] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const accent = ACCENTS[0];

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-8">
      <h1 className="text-3xl font-black">Settings</h1>

      <CoursesCard profile={profile} onError={setError} />

      <Card className="p-5">
        <h2 className="mb-3 text-lg font-black">Profile</h2>
        <label className="block">
          <span className="text-xs font-black uppercase tracking-wide text-muted">Name</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value.slice(0, 40))}
            onBlur={() => void updateProfile({ name: name.trim() }).catch(() => setError("Couldn't save your name."))}
            placeholder="Your first name"
            className="mt-2 h-12 w-full rounded-2xl border-2 border-line bg-canvas px-4 font-bold outline-none focus:border-brand focus:bg-white"
          />
        </label>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs font-black uppercase tracking-wide text-muted">First language</span>
            <select
              value={profile?.nativeLanguage ?? ""}
              onChange={(e) =>
                void updateProfile({ nativeLanguage: e.target.value || null }).catch(() => setError("Couldn't save your language."))
              }
              className={SELECT}
            >
              <option value="">Not set</option>
              {NATIVE_LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-black uppercase tracking-wide text-muted">English mostly for</span>
            <select
              value={profile?.englishGoal ?? ""}
              onChange={(e) =>
                void updateProfile({ englishGoal: e.target.value || null }).catch(() => setError("Couldn't save your goal."))
              }
              className={SELECT}
            >
              <option value="">Not set</option>
              {ENGLISH_GOALS.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-black uppercase tracking-wide text-muted">Your role</span>
            <select
              value={profile?.role ?? ""}
              onChange={(e) => void updateProfile({ role: e.target.value || null }).catch(() => setError("Couldn't save your role."))}
              className={SELECT}
            >
              <option value="">Not set</option>
              {ROLES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-black uppercase tracking-wide text-muted">What you do</span>
            <select
              value={profile?.field ?? ""}
              onChange={(e) => void updateProfile({ field: e.target.value || null }).catch(() => setError("Couldn't save that."))}
              className={SELECT}
            >
              <option value="">Prefer not to say</option>
              {FIELDS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="mt-2 text-xs font-semibold text-muted">These shape your next check-up. Your current plan stays as it is.</p>
        <div className="mt-5 flex items-center justify-between gap-4 rounded-2xl bg-canvas p-4">
          <div className="flex items-center gap-3">
            <span className="text-3xl">{accent.flag}</span>
            <div>
              <p className="font-black">English · {accent.name} accent</p>
              <p className="text-sm font-semibold text-muted">{accent.region}. More accents coming soon.</p>
            </div>
          </div>
          <ListenButtons text={VOICE_PREVIEW_PHRASE} size="md" />
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="mb-3 text-lg font-black">Daily goal</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {DAILY_GOALS.map((g) => (
            <button
              key={g.xp}
              type="button"
              onClick={() => void updateProfile({ dailyGoal: g.xp }).catch(() => setError("Couldn't save your goal."))}
              className={cx(
                "flex items-center justify-between rounded-2xl border-2 p-4 text-left",
                goal === g.xp ? "border-brand bg-brand-soft" : "border-line hover:bg-canvas",
              )}
            >
              <span>
                <span className={cx("block font-black", goal === g.xp && "text-brand")}>
                  {g.label} · {g.xp} XP
                </span>
                <span className="block text-xs font-bold text-muted">{g.detail}</span>
              </span>
              {goal === g.xp && <Check className="size-5 text-brand" strokeWidth={3} />}
            </button>
          ))}
        </div>
      </Card>

      <CompanySharing profile={profile} />

      <AiFeatures />

      <Card className="p-5">
        <h2 className="mb-1 text-lg font-black">Your data</h2>
        <p className="mb-4 text-sm font-semibold text-muted">
          Your progress, check-up results and per-sound scores are saved to your account, so they follow you to any
          device. In the full check-up&apos;s conversation and in role-plays, the words you said (text only) are sent to
          Anthropic Claude to write the next line and are not stored. Practice sentences for your field are written by Claude and
          shared between learners in the same field. Voice recordings are never stored: when pronunciation scoring is on, they are sent to Microsoft Azure to be scored and then discarded. In Clear &amp; Confident answers, the recording is also sent to OpenAI to be written down word for word (so every “um” counts), and Claude reads those words to check your structure; we don&apos;t keep the recording or the words. The AI coach (Anthropic Claude) only
          receives your scores and the sounds you missed — never your audio. Otherwise, speech is handled by your
          browser&apos;s built-in speech service.
        </p>
        {error && (
          <p role="alert" className="mb-3 text-sm font-bold text-bad-dark">
            {error} Please try again.
          </p>
        )}
        {confirmReset ? (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-bad-soft p-4">
            <p className="flex-1 text-sm font-black text-bad-dark">
              Erase all progress, XP and streaks? Your account and settings stay. This can&apos;t be undone.
            </p>
            <Button variant="outline" size="sm" onClick={() => setConfirmReset(false)}>
              Cancel
            </Button>
            <Button
              variant="bad"
              size="sm"
              onClick={() =>
                void resetProgress()
                  .then(() => setConfirmReset(false))
                  .catch(() => setError("Couldn't reset your progress."))
              }
            >
              Erase everything
            </Button>
          </div>
        ) : (
          <Button variant="outline" size="sm" className="text-bad" onClick={() => setConfirmReset(true)}>
            Reset progress
          </Button>
        )}
      </Card>
    </div>
  );
}

const AI_ROWS: { key: keyof Features; name: string; on: string; off: string }[] = [
  {
    key: "voice",
    name: "Natural American voice",
    on: "OpenAI voice for all model audio.",
    off: "Using your browser's built-in voice. Add OPENAI_API_KEY to enable.",
  },
  {
    key: "scoring",
    name: "Sound-by-sound scoring",
    on: "Azure pronunciation assessment: per-sound scores, fluency, rhythm and melody.",
    off: "Using basic browser recognition. Add AZURE_SPEECH_KEY and AZURE_SPEECH_REGION to enable.",
  },
  {
    key: "coach",
    name: "AI coach",
    on: "Claude reviews each session and suggests what to practice next.",
    off: "Off. Add ANTHROPIC_API_KEY to enable.",
  },
];

function AiFeatures() {
  const features = useFeatures();
  return (
    <Card className="p-5">
      <h2 className="mb-3 text-lg font-black">AI features</h2>
      <ul className="grid gap-3">
        {AI_ROWS.map((row) => {
          const on = !!features?.[row.key];
          return (
            <li key={row.key} className="flex items-start gap-3">
              {on ? (
                <CircleCheck className="mt-0.5 size-5 shrink-0 text-good" strokeWidth={2.6} />
              ) : (
                <CircleDashed className="mt-0.5 size-5 shrink-0 text-muted" strokeWidth={2.4} />
              )}
              <div>
                <p className="font-black">{row.name}</p>
                <p className="text-sm font-semibold text-muted">
                  {features === null ? "Checking…" : on ? row.on : row.off}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
