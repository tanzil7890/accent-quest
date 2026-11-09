"use client";

import Link from "next/link";
import { CalendarDays, Dumbbell, Flag, PartyPopper, TrendingDown, TrendingUp, Zap } from "lucide-react";
import type { AppState } from "@accent-quest/core/types";
import { EventsList, SectionTitle } from "@/components/plan/PlanParts";
import { ButtonLink, Card, cx } from "@/components/ui";
import { buildWeeklyReport, type WeeklyReport as WeeklyReportData } from "@accent-quest/core/report";
import { METHOD_LABEL, STAGE_LABEL } from "@accent-quest/core/rules";

const fmt = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** The weekly report: wins first, this week vs. last, plan changes and next week. */
export function WeeklyReport({ state, now }: { state: AppState; now?: Date }) {
  const r = buildWeeklyReport(state, now);
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 px-4 py-8">
      <div>
        <p className="text-sm font-extrabold uppercase tracking-widest text-muted">
          {fmt(r.from)} – {fmt(r.to)}
        </p>
        <h1 className="text-3xl font-black">Your week</h1>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {[
          { icon: CalendarDays, label: "Days practised", value: `${r.practice.days}/7` },
          { icon: Dumbbell, label: "Sessions", value: `${r.practice.sessions}` },
          { icon: Zap, label: "XP", value: `${r.practice.xp}` },
        ].map(({ icon: Icon, label, value }) => (
          <Card key={label} className="flex flex-col items-center gap-1 p-4 text-center">
            <Icon className="size-5 text-brand" />
            <span className="text-2xl font-black">{value}</span>
            <span className="text-[11px] font-black uppercase tracking-wide text-muted">{label}</span>
          </Card>
        ))}
      </div>

      {r.wins.length > 0 && (
        <section className="rounded-3xl bg-good-soft p-5">
          <h2 className="mb-2 flex items-center gap-2 font-black text-good-dark">
            <PartyPopper className="size-5" /> Wins this week
          </h2>
          <ul className="grid gap-1.5">
            {r.wins.map((w) => (
              <li key={w} className="text-sm font-semibold text-good-dark">
                {w}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(r.areas.length > 0 || r.confident.length === 0) && (
        <section>
          <SectionTitle
            sub={
              r.latest
                ? `Your ${r.latest.kind} check-up on ${fmt(r.latest.at)}${r.previous ? `, compared with ${fmt(r.previous.at)}` : ""}.`
                : "Take a check-up to see week-on-week changes."
            }
          >
            Your sounds
          </SectionTitle>
          <AreaRows rows={r.areas} />
        </section>
      )}

      {r.confident.length > 0 && (
        <section>
          <SectionTitle sub="Clear & Confident: compared between your speaking checks.">Your speaking</SectionTitle>
          <AreaRows rows={r.confident} />
        </section>
      )}

      <section>
        <SectionTitle sub="Every change, with the reason.">What changed in your plan</SectionTitle>
        <EventsList events={r.changes} />
      </section>

      <section>
        <SectionTitle>Next week</SectionTitle>
        <ul className="grid gap-2">
          {r.next.length ? (
            r.next.map((n) => (
              <li key={n} className="rounded-2xl bg-canvas px-4 py-3 text-sm font-semibold text-ink-soft">
                {n}
              </li>
            ))
          ) : (
            <li className="text-sm font-semibold text-muted">Keep up your daily lessons.</li>
          )}
        </ul>
        {r.due && (
          <ButtonLink href={r.due.kind === "full" ? "/checkup/full" : "/checkup/weekly"} size="lg" className="mt-4">
            {r.due.kind === "full" ? "Take the full check-up" : "Take the weekly check-up"}
          </ButtonLink>
        )}
      </section>

      <p className="text-xs font-semibold text-muted">
        Want more detail? <Link href="/plan" className="underline">Open your plan</Link>.
      </p>
    </div>
  );
}

/** One row per area: stage, current method, trend, and the change since the last check. */
function AreaRows({ rows }: { rows: WeeklyReportData["areas"] }) {
  return (
    <ul className="grid gap-2">
      {rows.map((a) => (
        <li key={a.target} className="rounded-2xl bg-canvas px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-black">
                {a.name}
                {a.flagged && <Flag className="ml-1 inline size-3.5 text-bad" />}
              </span>
              <span className="block text-xs font-semibold text-muted">
                {a.stage ? STAGE_LABEL[a.stage] : "Not measured yet"}
                {a.inFocus && a.method ? ` · ${METHOD_LABEL[a.method]}` : ""}
                {a.trend !== null ? ` · ${a.trend >= 0 ? "+" : ""}${a.trend} a week` : ""}
              </span>
            </span>
            {a.before !== null && <span className="text-sm font-bold text-muted">{a.before} →</span>}
            <span className="text-lg font-black">{a.now ?? "–"}</span>
            {a.delta !== null && a.delta !== 0 && (
              <span className={cx("flex w-12 items-center justify-end gap-0.5 text-xs font-black", a.delta > 0 ? "text-good-dark" : "text-bad-dark")}>
                {a.delta > 0 ? <TrendingUp className="size-3.5" /> : <TrendingDown className="size-3.5" />}
                {a.delta > 0 ? "+" : ""}
                {a.delta}
              </span>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
