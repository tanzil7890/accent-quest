import type { CallsSummary } from "./tutor-views";
import type { AppState, PlanEvent, SpeechProfile, TeachingMethod, Track } from "./types";
import { CHECKUP_EVERY_DAYS, CHECKUP_MINUTES, speakingCheckDue } from "./checkups";
import { CONFIDENT_AREAS } from "./confident";
import { confidentFocus } from "./session";
import { LEVEL_BY_ID } from "./curriculum";
import { accentChecks, boostersDue, checkSeries, speakingChecks, METHOD_HELP, METHOD_LABEL, STAGE_LABEL, stageOf, trendPerWeek, type Stage } from "./rules";
import { focusTargets, isMeasured, TARGET_BY_ID, TARGETS, type Target } from "./targets";
import { nextStoryChapter } from "./session";

/*
 * The weekly report: wins first, then this week's check-up against the last one, what
 * changed in the plan and why, and what happens next week. Built from stored data only.
 */

const DAY = 24 * 60 * 60 * 1000;

export interface AreaRow {
  target: string;
  name: string;
  /** Latest check-up score (or current estimate if no check-up measured it). */
  now: number | null;
  /** The check-up before that. */
  before: number | null;
  delta: number | null;
  trend: number | null;
  stage: Stage | null;
  inFocus: boolean;
  method: TeachingMethod | null;
  flagged: boolean;
  /** One line to show under the name: stage · how it's taught now · weekly trend. */
  detail: string;
}

function areaDetail(stage: Stage | null, inFocus: boolean, method: TeachingMethod | null, trend: number | null): string {
  return [
    stage ? STAGE_LABEL[stage] : "Not measured yet",
    inFocus && method ? METHOD_LABEL[method] : null,
    trend !== null ? `${trend >= 0 ? "+" : ""}${trend} a week` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export interface WeeklyReport {
  from: string;
  to: string;
  practice: { days: number; sessions: number; xp: number; boosters: number; graduated: string[] };
  latest: SpeechProfile | null;
  previous: SpeechProfile | null;
  areas: AreaRow[];
  /** Clear & Confident areas (empty if that course hasn't been measured). */
  confident: AreaRow[];
  wins: string[];
  changes: PlanEvent[];
  next: string[];
  due: CheckupDue;
  /** Calls with the tutor this week, and the speaking level now (null without calls). */
  calls: { count: number; minutes: number; level: { id: string; name: string; overall: number } | null; change: number | null } | null;
}

export type CheckupDue = { kind: "full" | "weekly"; reason: string } | null;

/** Which check-up to nudge for: a full one every 4 weeks, a weekly one every 7 days (optional). */
export function checkupDue(state: AppState, now: Date): CheckupDue {
  if (!state.speech) return null; // the first check-up is offered separately
  const checks = accentChecks(state);
  const last = checks.at(-1);
  const lastPlan = [...checks].reverse().find((c) => c.kind !== "weekly");
  const daysSince = (at?: string) => (at ? (now.getTime() - Date.parse(at)) / DAY : Infinity);
  const hasFull = checks.some((c) => c.kind === "full");
  if (!hasFull && daysSince(lastPlan?.at) >= 1) {
    return { kind: "full", reason: "Your full check-up adds a short conversation and a hearing test, so the plan fits you better." };
  }
  if (daysSince(lastPlan?.at) >= CHECKUP_EVERY_DAYS.full) {
    return { kind: "full", reason: "It's been 4 weeks: time to see how far you've come and refresh your plan." };
  }
  if (Object.values(state.focus).some((f) => f.flagged) && daysSince(lastPlan?.at) >= 14) {
    return { kind: "full", reason: "Something's stuck. A full check-up helps us look closer." };
  }
  if (daysSince(last?.at) >= CHECKUP_EVERY_DAYS.weekly) {
    return { kind: "weekly", reason: "3 minutes to measure this week's progress. It's what your plan adjusts from." };
  }
  return null;
}

export function buildWeeklyReport(state: AppState, now = new Date(), callsSeen?: CallsSummary | null): WeeklyReport {
  const from = new Date(now.getTime() - 7 * DAY);
  const inWeek = (at: string) => Date.parse(at) >= from.getTime();
  const fromDay = from.toISOString().slice(0, 10);

  const days = Object.entries(state.days).filter(([d]) => d > fromDay);
  const graduated = Object.entries(state.levels)
    .filter(([, lp]) => lp.graduatedAt && inWeek(lp.graduatedAt))
    .map(([id]) => LEVEL_BY_ID[id]?.title ?? id);
  const practice = {
    days: days.filter(([, d]) => d.sessions > 0).length,
    sessions: days.reduce((a, [, d]) => a + d.sessions, 0),
    xp: days.reduce((a, [, d]) => a + d.xp, 0),
    boosters: state.boosters.filter((b) => inWeek(b.at)).length,
    graduated,
  };

  // Accent and Clear & Confident areas are each compared with their own course's check-ups.
  const pair = (checks: SpeechProfile[]) => {
    const latest = checks.at(-1) ?? null;
    // Compare with a check-up at least 5 days older, so it's a real week-on-week change.
    const previous = latest ? ([...checks].reverse().find((c) => Date.parse(latest.at) - Date.parse(c.at) >= 5 * DAY) ?? null) : null;
    return { latest, previous };
  };
  const { latest, previous } = pair(accentChecks(state));
  const speaking = pair(speakingChecks(state));
  const focusIds = new Set([...focusTargets(state), ...confidentFocus(state)].map((t) => t.id));

  const rowsFor = (targets: Target[], latest: SpeechProfile | null, previous: SpeechProfile | null): AreaRow[] =>
    targets
      .filter((t) => isMeasured(state.sounds[t.id]))
      .map((t) => {
        const series = checkSeries(state.checks, t.id);
        const m = state.sounds[t.id];
        const nowScore = latest?.targets[t.id]?.score ?? Math.round(m.estimate);
        const before = previous?.targets[t.id]?.score ?? null;
        const fs = state.focus[t.id];
        const trend = trendPerWeek(series, now);
        const stage = stageOf(m, series, m.stableSince, now);
        const inFocus = focusIds.has(t.id);
        const method = fs?.method ?? null;
        return {
          target: t.id,
          name: t.name,
          now: nowScore,
          before,
          delta: before === null ? null : nowScore - before,
          trend,
          stage,
          inFocus,
          method,
          flagged: !!fs?.flagged,
          detail: areaDetail(stage, inFocus, method, trend),
        };
      })
      // Focus areas first, then the rest by score.
      .sort((a, b) => Number(b.inFocus) - Number(a.inFocus) || (a.now ?? 0) - (b.now ?? 0));
  const areas = rowsFor(TARGETS, latest, previous);
  const confident = rowsFor(CONFIDENT_AREAS, speaking.latest, speaking.previous);


  const weekEvents = state.events.filter((e) => inWeek(e.at));
  const wins: string[] = [];
  for (const e of weekEvents.filter((e) => e.kind === "stage" || e.kind === "maintenance")) wins.push(e.reason);
  const ups = [...areas, ...confident].filter((a) => a.delta !== null && a.delta >= 5).sort((a, b) => b.delta! - a.delta!);
  if (ups.length === 1) wins.push(`${ups[0].name} went up ${ups[0].delta} points since your last check-up.`);
  else if (ups.length > 1) {
    const top = ups.slice(0, 3).map((a) => `${a.name} +${a.delta}`);
    const more = ups.length > 3 ? ` and ${ups.length - 3} more` : "";
    wins.push(`${ups.length} areas went up since your last check-up: ${top.join(", ")}${more}.`);
  }
  for (const g of graduated) wins.push(`You graduated “${g}”.`);
  if (practice.days >= 5) wins.push(`You practised on ${practice.days} days this week.`);

  // Calls with the tutor: how many, and how the speaking level moved over the week.
  const calls = callsSeen ? weekOfCalls(callsSeen, now) : null;
  if (calls && calls.count) wins.push(`You had ${calls.count} call${calls.count === 1 ? "" : "s"} with ${callsSeen!.tutor} (${calls.minutes} min).`);
  if (calls?.change && calls.change >= 3) wins.push(`Your speaking level went up ${calls.change} points in your calls.`);

  const next: string[] = [];
  for (const t of focusTargets(state)) {
    const fs = state.focus[t.id];
    const method = fs?.method ?? "standard";
    next.push(`${t.name}: ${METHOD_LABEL[method].toLowerCase()} — ${METHOD_HELP[method]}`);
  }
  for (const id of boostersDue(state)) next.push(`A 3-minute booster for ${TARGET_BY_ID[id]?.name ?? id} is waiting.`);
  for (const t of confidentFocus(state)) {
    const method = state.focus[t.id]?.method;
    if (method && method !== "standard") next.push(`${t.name}: ${METHOD_LABEL[method].toLowerCase()} — ${METHOD_HELP[method]}`);
  }
  for (const t of confidentFocus(state).slice(0, 2)) if (!state.focus[t.id] || state.focus[t.id].method === "standard") next.push(`${t.name}: ${t.tip}`);
  const due = checkupDue(state, now);
  if (due) next.push(due.kind === "full" ? "Take your full check-up." : "Take your weekly check-up (3 minutes).");
  if (state.profile?.tracks?.includes("confident") && speakingCheckDue(state, now.getTime()))
    next.push(`Take your speaking check (${CHECKUP_MINUTES.speaking} minutes).`);

  return {
    from: from.toISOString(),
    to: now.toISOString(),
    practice,
    latest,
    previous,
    areas,
    confident,
    wins,
    changes: weekEvents.filter((e) => e.kind !== "stage" && e.kind !== "maintenance"),
    next,
    due,
    calls,
  };
}

/** This week's calls, the speaking level now, and its change since the last call before this week. */
function weekOfCalls(c: CallsSummary, now: Date): NonNullable<WeeklyReport["calls"]> {
  const weekAgo = new Date(now.getTime() - 7 * DAY).toISOString().slice(0, 10);
  const before = [...c.history].reverse().find((h) => h.day <= weekAgo) ?? null;
  const latest = c.history.at(-1) ?? null;
  const level = c.speaking.level;
  return {
    count: c.week.calls,
    minutes: c.week.minutes,
    level: level ? { id: level.id, name: level.name, overall: level.overall } : null,
    change: latest && before && latest.day > weekAgo ? latest.overall - before.overall : null,
  };
}

/** Next steps for the Learn page (for the course on screen), most important first. */
export function nextSteps(
  state: AppState,
  now = new Date(),
  track: Track = "accent",
): { href: string; title: string; body: string; tone: "flame" | "violet" | "brand" }[] {
  const steps: { href: string; title: string; body: string; tone: "flame" | "violet" | "brand" }[] = [];
  if (track === "confident") {
    for (const id of boostersDue(state, "confident").slice(0, 2)) {
      const t = TARGET_BY_ID[id];
      const fs = state.focus[id];
      steps.push({
        href: `/booster/${id}`,
        title: `3-minute booster: ${t?.name ?? id}`,
        body: fs ? `${METHOD_LABEL[fs.method]}. ${METHOD_HELP[fs.method]}` : "Extra practice for an area that slipped.",
        tone: "flame",
      });
    }
    const due = speakingCheckDue(state, now.getTime());
    if (due) {
      steps.push({
        href: "/speaking-check",
        title: due === "first" ? `Speaking check (${CHECKUP_MINUTES.speaking} min)` : `Weekly speaking check (${CHECKUP_MINUTES.speaking} min)`,
        body:
          due === "first"
            ? "Two questions, a short script and one reframe. We measure your starting point in all seven areas."
            : "It's been a week. Measure what changed — on new questions, not ones you've practised.",
        tone: "violet",
      });
    }
    const weak = confidentFocus(state)[0];
    if (weak && !steps.some((s) => s.href === `/booster/${weak.id}`)) {
      const fs = state.focus[weak.id];
      const how = fs && fs.method !== "standard" ? `Now practising with: ${METHOD_LABEL[fs.method].toLowerCase()}. ` : "";
      steps.push({ href: `/level/${weak.id}`, title: `Focus area: ${weak.name}`, body: `${how}${fs?.tip ?? weak.tip}`, tone: "flame" });
    }
    return steps.slice(0, 3);
  }
  for (const id of boostersDue(state, "accent").slice(0, 2)) {
    const t = TARGET_BY_ID[id];
    const fs = state.focus[id];
    steps.push({
      href: `/booster/${id}`,
      title: `3-minute booster: ${t?.name ?? id}`,
      body: fs ? `${METHOD_LABEL[fs.method]}. ${METHOD_HELP[fs.method]}` : "Extra practice for an area that slipped.",
      tone: "flame",
    });
  }
  const due = checkupDue(state, now);
  if (due) {
    steps.push({
      href: due.kind === "full" ? "/checkup/full" : "/checkup/weekly",
      title: due.kind === "full" ? "Full check-up (12 min)" : "Weekly check-up (3 min)",
      body: due.reason,
      tone: "violet",
    });
  }
  const latest = accentChecks(state).at(-1);
  if (latest && latest.kind === "weekly" && now.getTime() - Date.parse(latest.at) < 7 * DAY) {
    steps.push({ href: "/report", title: "Your weekly report is ready", body: "What improved, what changed in your plan, and why.", tone: "brand" });
  }
  const story = nextStoryChapter(state, now.getTime());
  if (story?.available) {
    steps.push({
      href: "/story",
      title: `Story: ${story.title} · chapter ${story.chapter} of ${story.chapters}`,
      body: `One minute of reading, full of ${TARGET_BY_ID[story.target]?.name ?? "your focus sounds"}.`,
      tone: "brand",
    });
  }
  return steps.slice(0, 3);
}
