"use client";

import { useEffect, useState } from "react";
import { Activity, Lock, TrendingUp, Users } from "lucide-react";
import type { TeamSummary } from "@accent-quest/core/team";
import { Card, cx } from "../ui";
import { SectionTitle } from "../plan/PlanParts";
import { apiFetch } from "@/lib/api";

const ago = (iso: string | null) => {
  if (!iso) return "—";
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
};

/** What workspace admins see: summary numbers for members who chose to share. */
export function TeamView({ data }: { data: TeamSummary }) {
  return (
    <div className="flex flex-col gap-8">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { icon: Users, label: "Members", value: `${data.members.length}` },
          { icon: Lock, label: "Sharing progress", value: `${data.sharing}` },
          { icon: Activity, label: "Active this week", value: `${data.activeThisWeek}` },
          { icon: TrendingUp, label: "Avg. improvement", value: data.avgImprovement === null ? "—" : `${data.avgImprovement >= 0 ? "+" : ""}${data.avgImprovement}` },
        ].map(({ icon: Icon, label, value }) => (
          <Card key={label} className="flex flex-col items-center gap-1 p-4 text-center">
            <Icon className="size-5 text-brand" />
            <span className="text-2xl font-black">{value}</span>
            <span className="text-[11px] font-black uppercase tracking-wide text-muted">{label}</span>
          </Card>
        ))}
      </div>

      {data.areas.length > 0 && (
        <section>
          <SectionTitle sub="Average across members who share, weakest first. Useful for planning group sessions.">
            Where the team needs work
          </SectionTitle>
          <ul className="grid gap-2">
            {data.areas.map((a) => (
              <li key={a.target} className="rounded-2xl bg-canvas px-4 py-3">
                <div className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 text-sm font-black">{a.name}</span>
                  <span className="text-xs font-bold text-muted">
                    {a.needWork}/{a.learners} below 80
                  </span>
                  <span className="w-10 text-right text-lg font-black">{a.average}</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-line">
                  <div
                    className={cx("h-full rounded-full", a.average >= 85 ? "bg-good" : a.average >= 70 ? "bg-gold" : "bg-bad")}
                    style={{ width: `${a.average}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <SectionTitle sub="Progress summaries only — never recordings or what anyone said. Members choose whether to share.">
          Members
        </SectionTitle>
        <div className="overflow-x-auto rounded-2xl border-2 border-line">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-canvas text-[11px] font-black uppercase tracking-wide text-muted">
              <tr>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Last active</th>
                <th className="px-3 py-2">This week</th>
                <th className="px-3 py-2">Streak</th>
                <th className="px-3 py-2">Levels</th>
                <th className="px-3 py-2">Check-up</th>
                <th className="px-3 py-2">Working on</th>
              </tr>
            </thead>
            <tbody>
              {data.members.map((m) => (
                <tr key={m.userId} className="border-t-2 border-line font-semibold">
                  <td className="px-3 py-2 font-black">
                    {m.name}
                    {m.role === "org:admin" && <span className="ml-1 text-[10px] font-black uppercase text-muted">admin</span>}
                  </td>
                  {m.shared ? (
                    <>
                      <td className="px-3 py-2">{ago(m.lastActive)}</td>
                      <td className="px-3 py-2">{m.sessionsThisWeek} sessions</td>
                      <td className="px-3 py-2">{m.streak} days</td>
                      <td className="px-3 py-2">{m.levelsGraduated}</td>
                      <td className="px-3 py-2">
                        {m.latestCheck ?? "—"}
                        {m.improvement !== null && m.improvement !== 0 && (
                          <span className={cx("ml-1 text-xs font-black", m.improvement > 0 ? "text-good-dark" : "text-bad-dark")}>
                            ({m.improvement > 0 ? "+" : ""}
                            {m.improvement})
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-xs">{m.focus.join(", ") || "—"}</td>
                    </>
                  ) : (
                    <td colSpan={6} className="px-3 py-2 text-xs font-bold text-muted">
                      <Lock className="mr-1 inline size-3.5" /> Not shared
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

/** Loads the dashboard (admins only). */
export function TeamDashboard({ orgId }: { orgId: string }) {
  const [state, setState] = useState<{ data?: TeamSummary; error?: string } | null>(null);
  useEffect(() => {
    let live = true;
    apiFetch("/team")
      .then(async (r) => {
        const body = (await r.json().catch(() => ({}))) as TeamSummary & { error?: string };
        if (!live) return;
        setState(r.ok ? { data: body } : { error: body.error ?? `Couldn't load (${r.status})` });
      })
      .catch(() => live && setState({ error: "Couldn't reach the server." }));
    return () => {
      live = false;
    };
  }, [orgId]);
  if (!state) return <div className="h-40 animate-pulse rounded-3xl bg-canvas" />;
  if (state.error) return <p className="rounded-2xl bg-bad-soft p-4 text-sm font-bold text-bad-dark">{state.error}</p>;
  return <TeamView data={state.data!} />;
}
