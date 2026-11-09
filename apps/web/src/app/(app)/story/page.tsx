"use client";

import { SessionPage } from "@/components/session/SessionPage";
import { Skeleton } from "@/components/ui";
import { useAppState } from "@/lib/store";
import { nextStoryChapter } from "@accent-quest/core/session";

/** Today's story chapter (one a day). */
export default function StoryPage() {
  const state = useAppState();
  if (!state) return <Skeleton />;
  const next = nextStoryChapter(state);
  return <SessionPage mode="story" target={next?.id ?? "none"} />;
}
