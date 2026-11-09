"use client";

import Link from "next/link";
import { ArrowRight, MessagesSquare } from "lucide-react";
import { AppPage } from "@/components/AppShell";
import { useFeatures } from "@/lib/features";
import { ROLEPLAY_TURNS, scenariosFor } from "@accent-quest/core/roleplay";
import { TRACK_NAME } from "@accent-quest/core/confident";
import type { AppState, Track } from "@accent-quest/core/types";
import { cx } from "@/components/ui";

/** The learner's courses, the one they came from (?track=…) or their main one first. */
function orderedTracks(state: AppState): Track[] {
  const tracks = state.profile?.tracks ?? ["accent"];
  const asked = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("track");
  const first = tracks.find((t) => t === asked) ?? state.profile?.mainTrack ?? tracks[0];
  return [first, ...tracks.filter((t) => t !== first)];
}

const INTRO: Record<Track, string> = {
  accent: "Everyday situations. We score how you sound: clear sounds, rhythm and melody.",
  confident:
    "Leadership moments. We score how you come across: point first, concise, confident words, few fillers, steady pace and strong endings.",
};

/** Pick a real-life situation to practise out loud with an AI character. */
export default function RoleplayPicker() {
  const features = useFeatures();
  return (
    <AppPage>
      {(state) => {
        const goal = state.profile?.englishGoal;
        const role = state.profile?.role;
        const tracks = orderedTracks(state);
        return (
          <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8">
            <div>
              <h1 className="flex items-center gap-2 text-3xl font-black">
                <MessagesSquare className="size-8 text-violet-600" /> Role-play
              </h1>
              <p className="mt-2 font-semibold text-muted">
                A short spoken conversation ({ROLEPLAY_TURNS} turns, about 5 minutes) in a situation from your real life. The AI plays
                the other person; you answer out loud. The AI only gets the words you said, never your voice, and nothing is stored.
              </p>
            </div>
            {features && (!features.scoring || !features.coach) && (
              <p className="rounded-2xl bg-gold-soft p-3 text-sm font-bold text-gold-dark">
                {features.scoring
                  ? "The AI partner is offline right now, so the other person's lines are written ones."
                  : "Role-play needs free-speech scoring (Azure), which isn't available right now."}
              </p>
            )}
            {tracks.map((track) => {
              const list = scenariosFor(goal, track, role);
              return (
                <section key={track} className="flex flex-col gap-3">
                  {tracks.length > 1 && <h2 className="text-xl font-black">{TRACK_NAME[track]}</h2>}
                  <p className="text-sm font-semibold text-muted">{INTRO[track]}</p>
                  <ul className="grid gap-3 sm:grid-cols-2">
                    {list.map((s, i) => {
                      const fits = track === "confident" ? !!role && !!s.roles?.includes(role) : !!goal && s.goals.includes(goal);
                      return (
                        <li key={s.id}>
                          <Link
                            href={`/roleplay/${s.id}`}
                            className={cx(
                              "flex h-full flex-col gap-2 rounded-3xl border-2 p-4 transition hover:bg-canvas",
                              fits ? "border-violet-300 bg-violet-50/50" : "border-line bg-white",
                            )}
                          >
                            <span className="flex items-center justify-between gap-2">
                              <span className="text-lg font-black">{s.title}</span>
                              {fits && i < 3 && (
                                <span className="rounded-full bg-violet-600 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-white">
                                  {track === "confident" ? "For your role" : "For your goal"}
                                </span>
                              )}
                            </span>
                            <span className="text-sm font-semibold text-ink-soft">“{s.opener}”</span>
                            <span className="mt-auto inline-flex items-center gap-1 text-xs font-black uppercase tracking-wide text-violet-700">
                              Start <ArrowRight className="size-3.5" />
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        );
      }}
    </AppPage>
  );
}
