import { and, desc, eq, gte } from "drizzle-orm";
import { z } from "zod";
import type { AppState } from "@accent-quest/core/types";
import type { SessionEffects } from "@accent-quest/core/progress";
import { ENGLISH_GOALS } from "@accent-quest/core/bank";
import { focusTargets, TARGET_BY_ID, TARGETS, trackOfTarget } from "@accent-quest/core/targets";
import { soundName } from "@accent-quest/core/phonemes";
import { ensureContent, ensureStory, SOUND_DESCRIPTIONS } from "./content";
import { structured } from "./claude";
import { features } from "./config";
import { getDb, schema } from "./db";

/*
 * Work that runs after a session is saved, so the learner never waits for it. Every step
 * is optional: if Claude is unavailable the app keeps working with what it has.
 */

export async function followUp(userId: string, state: AppState, effects: SessionEffects): Promise<void> {
  if (!features().coach) return; // all of these need Claude
  const jobs: Promise<unknown>[] = [];

  // 1. Fresh practice sentences for the learner's field, for every focus area.
  const areas = focusTargets(state).map((t) => t.id);
  if (areas.length) jobs.push(ensureContent(state.profile?.field ?? null, areas, state.seen));

  // 1b. A story for the top focus sound, read one chapter a day.
  const storyArea = areas.find((id) => id in SOUND_DESCRIPTIONS);
  if (storyArea) jobs.push(ensureStory(state.profile?.field ?? null, storyArea, state.seen));

  // 2. A personal new explanation when an area switched to "a new way to think about it".
  for (const [target, fs] of Object.entries(effects.focus.upsert)) {
    if (fs.method === "new-angle" && effects.events.some((e) => e.target === target && e.kind === "method")) {
      jobs.push(newAngleTip(userId, target, fs.tip));
    }
  }

  // 3. A plain-language summary of a full check-up.
  if (effects.profile?.kind === "full") jobs.push(summarizeCheckup(state, effects.profile.id));

  const results = await Promise.allSettled(jobs);
  for (const r of results) if (r.status === "rejected") console.warn("[follow-up]", (r.reason as Error)?.message ?? r.reason);
}

async function newAngleTip(userId: string, target: string, current: string | null) {
  const t = TARGET_BY_ID[target];
  if (!t) return;
  const db = getDb();
  if (trackOfTarget(target) === "confident") {
    // Clear & Confident: no sound errors to draw on — a fresh, concrete speaking technique.
    const out = await structured(z.object({ tip: z.string() }), {
      system:
        "You coach people to speak clearly and confidently at work. Write ONE new, concrete technique for a skill a learner has been stuck on. " +
        "It must differ from the advice they already had. One or two short sentences, plain words, something they can try in their next answer. No markdown.",
      user: `Skill: ${t.name} (${t.example}).\nAdvice they already had: ${t.tip}${current ? ` / ${current}` : ""}`,
      maxTokens: 300,
    });
    const tip = out.tip.trim();
    if (!tip || tip.length > 300) return;
    await db
      .update(schema.focusState)
      .set({ tip, updatedAt: new Date() })
      .where(and(eq(schema.focusState.userId, userId), eq(schema.focusState.targetId, target)));
    return;
  }
  const since = new Date(Date.now() - 21 * 24 * 60 * 60 * 1000);
  const issues = await db
    .select({ word: schema.soundIssues.word, expected: schema.soundIssues.expected, heard: schema.soundIssues.heard })
    .from(schema.soundIssues)
    .where(and(eq(schema.soundIssues.userId, userId), gte(schema.soundIssues.createdAt, since)))
    .orderBy(desc(schema.soundIssues.createdAt))
    .limit(60);
  const phonemes = "phonemes" in t.measure ? t.measure.phonemes : [];
  const relevant = issues
    .filter((i) => i.expected && phonemes.includes(i.expected))
    .slice(0, 12)
    .map((i) => `“${i.word}”: ${soundName(i.expected!)}${i.heard ? ` came out like ${soundName(i.heard)}` : " unclear"}`);
  const out = await structured(z.object({ tip: z.string() }), {
    system:
      "You are a pronunciation coach. Write ONE new, concrete way to practise a sound that a learner has been stuck on. " +
      "It must differ from the explanation they already had. One or two short sentences, plain words, a physical instruction they can try right now. No IPA, no markdown.",
    user:
      `Sound area: ${t.name} (${t.example}).\nThe explanation they already had: ${t.tip}${current ? ` / ${current}` : ""}\n` +
      (relevant.length ? `Their recent mistakes:\n${relevant.join("\n")}` : "No detailed mistakes recorded."),
    maxTokens: 400,
  });
  const tip = out.tip.trim();
  if (!tip || tip.length > 300) return;
  await db
    .update(schema.focusState)
    .set({ tip, updatedAt: new Date() })
    .where(and(eq(schema.focusState.userId, userId), eq(schema.focusState.targetId, target)));
}

async function summarizeCheckup(state: AppState, profileId: string) {
  const p = state.checks.find((c) => c.id === profileId);
  if (!p) return;
  const goal = ENGLISH_GOALS.find((g) => g.id === state.profile?.englishGoal)?.label;
  const areas = TARGETS.filter((t) => p.targets[t.id]).map((t) => `${t.name}: ${p.targets[t.id].score}`);
  const hearing = Object.entries(p.hearing ?? {}).map(([id, h]) => `${TARGET_BY_ID[id]?.name ?? id}: heard ${h.score}% correctly`);
  const s = p.speech;
  const lines = [
    `Overall: ${p.overall}.`,
    `Areas (0-100): ${areas.join("; ")}.`,
    hearing.length ? `Hearing test: ${hearing.join("; ")}.` : "",
    s
      ? `Free speech: ${s.wpm} words per minute, ${s.pausesPerMin} pauses per minute, clarity ${s.clarity}%, fluency ${s.fluency}` +
        `${s.rhythm !== null ? `, rhythm ${s.rhythm}` : ""}${s.pitchRange !== null ? `, pitch range ${s.pitchRange} semitones` : ""}.`
      : "",
    p.imitation !== null && p.imitation !== undefined ? `Copying a model changed their score by ${p.imitation} points.` : "",
    goal ? `Their goal: ${goal}.` : "",
  ].filter(Boolean);
  const out = await structured(z.object({ summary: z.string() }), {
    system:
      "You explain pronunciation check-up results to an adult learner of American English. Write 2-3 short, warm, specific sentences: " +
      "one real strength, the one or two things that will make the biggest difference to being understood, and why. Only use the numbers given; never invent. Plain words, no IPA, no markdown.",
    user: lines.join("\n"),
    maxTokens: 500,
  });
  const summary = out.summary.trim();
  if (!summary || summary.length > 700) return;
  await getDb().update(schema.speechProfiles).set({ summary }).where(eq(schema.speechProfiles.id, profileId));
}
