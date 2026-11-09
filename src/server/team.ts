import { clerkClient } from "@clerk/nextjs/server";
import { and, asc, count, desc, eq, gte, inArray, isNotNull, max } from "drizzle-orm";
import { summarizeTeam, type MemberRaw, type TeamSummary } from "@/lib/team";
import { getDb, schema } from "./db";

/**
 * Members come from Clerk (the organization's membership list). Progress is read only for
 * members who chose to share it.
 */
export async function teamSummary(orgId: string): Promise<TeamSummary> {
  const client = await clerkClient();
  const { data } = await client.organizations.getOrganizationMembershipList({ organizationId: orgId, limit: 200 });
  const members = data
    .map((m) => ({
      userId: m.publicUserData?.userId ?? "",
      name:
        [m.publicUserData?.firstName, m.publicUserData?.lastName].filter(Boolean).join(" ") ||
        m.publicUserData?.identifier ||
        "Member",
      role: m.role,
    }))
    .filter((m) => m.userId);
  const ids = members.map((m) => m.userId);
  if (!ids.length) return summarizeTeam([]);

  const db = getDb();
  const users = await db
    .select({ id: schema.users.id, orgSharing: schema.users.orgSharing, streak: schema.users.streakCurrent })
    .from(schema.users)
    .where(inArray(schema.users.id, ids));
  const sharing = new Map(users.map((u) => [u.id, u]));
  const shared = users.filter((u) => u.orgSharing === "shared").map((u) => u.id);

  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [active, week, grads, checks, sounds] = shared.length
    ? await db.batch([
        db
          .select({ userId: schema.sessions.userId, last: max(schema.sessions.completedAt) })
          .from(schema.sessions)
          .where(inArray(schema.sessions.userId, shared))
          .groupBy(schema.sessions.userId),
        db
          .select({ userId: schema.sessions.userId, n: count() })
          .from(schema.sessions)
          .where(and(inArray(schema.sessions.userId, shared), gte(schema.sessions.completedAt, weekAgo)))
          .groupBy(schema.sessions.userId),
        db
          .select({ userId: schema.levelProgress.userId, n: count() })
          .from(schema.levelProgress)
          .where(and(inArray(schema.levelProgress.userId, shared), isNotNull(schema.levelProgress.graduatedAt)))
          .groupBy(schema.levelProgress.userId),
        db
          .select({ userId: schema.speechProfiles.userId, overall: schema.speechProfiles.overall, at: schema.speechProfiles.createdAt })
          .from(schema.speechProfiles)
          .where(inArray(schema.speechProfiles.userId, shared))
          .orderBy(asc(schema.speechProfiles.createdAt)),
        db
          .select({ userId: schema.soundMastery.userId, target: schema.soundMastery.targetId, estimate: schema.soundMastery.estimate })
          .from(schema.soundMastery)
          .where(and(inArray(schema.soundMastery.userId, shared), eq(schema.soundMastery.context, "all")))
          .orderBy(desc(schema.soundMastery.estimate)),
      ])
    : [[], [], [], [], []];

  const raw: MemberRaw[] = members.map((m) => {
    const u = sharing.get(m.userId);
    const s = u?.orgSharing === "shared" || u?.orgSharing === "private" ? u.orgSharing : null;
    if (s !== "shared") return { ...m, sharing: s };
    const mine = checks.filter((c) => c.userId === m.userId);
    return {
      ...m,
      sharing: s,
      data: {
        lastActive: active.find((a) => a.userId === m.userId)?.last?.toISOString() ?? null,
        sessionsThisWeek: week.find((w) => w.userId === m.userId)?.n ?? 0,
        streak: u?.streak ?? 0,
        levelsGraduated: grads.find((g) => g.userId === m.userId)?.n ?? 0,
        firstCheck: mine[0]?.overall ?? null,
        latestCheck: mine.at(-1)?.overall ?? null,
        sounds: sounds.filter((x) => x.userId === m.userId).map((x) => ({ target: x.target, estimate: x.estimate })),
      },
    };
  });
  return summarizeTeam(raw);
}
