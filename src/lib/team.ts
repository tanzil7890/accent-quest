import { priority, TARGET_BY_ID } from "./targets";

/*
 * Company dashboard: what an organization's admins see about learners who chose to share.
 * Summary numbers only — never recordings, transcripts or individual mistakes.
 */

export interface MemberRaw {
  userId: string;
  name: string;
  role: string;
  sharing: "shared" | "private" | null;
  /** Only for members who share. */
  data?: {
    lastActive: string | null;
    sessionsThisWeek: number;
    streak: number;
    levelsGraduated: number;
    firstCheck: number | null;
    latestCheck: number | null;
    sounds: { target: string; estimate: number }[];
  };
}

export interface MemberSummary {
  userId: string;
  name: string;
  role: string;
  shared: boolean;
  lastActive: string | null;
  sessionsThisWeek: number;
  streak: number;
  levelsGraduated: number;
  latestCheck: number | null;
  /** Latest check-up minus the first one. */
  improvement: number | null;
  focus: string[];
}

export interface TeamSummary {
  members: MemberSummary[];
  sharing: number;
  activeThisWeek: number;
  avgImprovement: number | null;
  /** Across sharing members: average estimate per sound area, weakest first. */
  areas: { target: string; name: string; average: number; learners: number; needWork: number }[];
}

export function summarizeTeam(raw: MemberRaw[]): TeamSummary {
  const members: MemberSummary[] = raw.map((m) => {
    const d = m.sharing === "shared" ? m.data : undefined;
    const focus = d
      ? d.sounds
          .filter((s) => TARGET_BY_ID[s.target] && s.estimate < 80)
          .sort((a, b) => priority(TARGET_BY_ID[b.target], b.estimate) - priority(TARGET_BY_ID[a.target], a.estimate))
          .slice(0, 3)
          .map((s) => TARGET_BY_ID[s.target].name)
      : [];
    return {
      userId: m.userId,
      name: m.name,
      role: m.role,
      shared: !!d,
      lastActive: d?.lastActive ?? null,
      sessionsThisWeek: d?.sessionsThisWeek ?? 0,
      streak: d?.streak ?? 0,
      levelsGraduated: d?.levelsGraduated ?? 0,
      latestCheck: d?.latestCheck ?? null,
      improvement: d && d.firstCheck !== null && d.latestCheck !== null ? d.latestCheck - d.firstCheck : null,
      focus,
    };
  });
  const shared = members.filter((m) => m.shared);
  const improvements = shared.map((m) => m.improvement).filter((x): x is number => x !== null);
  const acc = new Map<string, number[]>();
  for (const m of raw) {
    if (m.sharing !== "shared" || !m.data) continue;
    for (const s of m.data.sounds) if (TARGET_BY_ID[s.target]) (acc.get(s.target) ?? acc.set(s.target, []).get(s.target)!).push(s.estimate);
  }
  const areas = [...acc.entries()]
    .map(([target, xs]) => ({
      target,
      name: TARGET_BY_ID[target].name,
      average: Math.round(xs.reduce((a, b) => a + b, 0) / xs.length),
      learners: xs.length,
      needWork: xs.filter((x) => x < 80).length,
    }))
    .sort((a, b) => a.average - b.average);
  return {
    members: members.sort((a, b) => Number(b.shared) - Number(a.shared) || a.name.localeCompare(b.name)),
    sharing: shared.length,
    activeThisWeek: shared.filter((m) => m.sessionsThisWeek > 0).length,
    avgImprovement: improvements.length ? Math.round(improvements.reduce((a, b) => a + b, 0) / improvements.length) : null,
    areas,
  };
}
