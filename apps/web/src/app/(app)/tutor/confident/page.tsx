"use client";

import { Phone } from "lucide-react";
import type { AppState } from "@accent-quest/core/types";
import { AppPage } from "@/components/AppShell";
import { BackLink, SuggestionCard } from "@/components/kit";
import { LevelPath } from "@/components/LevelPath";

/** The whole Clear & Confident level trail (from the Tutor tab, as in the app). */
export default function ConfidentPage() {
  return <AppPage>{(state) => <Confident state={state} />}</AppPage>;
}

function Confident({ state }: { state: AppState }) {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6 sm:py-8">
      <BackLink href="/tutor">Tutor</BackLink>
      <div>
        <h1 className="text-3xl font-black tracking-tight">Clear & Confident</h1>
        <p className="mt-1 font-semibold text-muted">Speak with structure and calm: get to the point, fewer fillers, a steady pace.</p>
      </div>
      <SuggestionCard title="Practise it live" text="Every call with Pip measures these skills too." icon={Phone} tint="flame" href="/tutor" />
      <LevelPath state={state} track="confident" />
    </div>
  );
}
