"use client";

import Link from "next/link";
import { SignOutButton, useAuth, useOrganization } from "@clerk/nextjs";
import { Building2, ChevronRight, Crown, Flame, LogOut, Mic, Plus, Settings, Zap } from "lucide-react";
import type { AppState } from "@accent-quest/core/types";
import type { ProgressView } from "@accent-quest/core/views";
import { TRACKS } from "@accent-quest/core/confident";
import { dayKey } from "@accent-quest/core/dates";
import { AppPage } from "@/components/AppShell";
import { Page, Section } from "@/components/kit";
import { Pip } from "@/components/Pip";
import { ActivityHeatmap, BadgeGrid } from "@/components/ProfileParts";
import { Card, cx, ProgressBar, Skeleton } from "@/components/ui";
import { liveStreak } from "@/lib/store";
import { useScreen } from "@/lib/screens";

/*
 * Profile (the iPhone app's Profile tab): who you are, your totals, your courses, activity and
 * achievements. Settings (courses, daily goal, about you, your data) opens from here.
 */

export default function ProfilePage() {
  return <AppPage>{(state) => <Profile state={state} />}</AppPage>;
}

function Profile({ state }: { state: AppState }) {
  const { data: p } = useScreen<ProgressView>("/progress");
  const { isSignedIn } = useAuth();
  const { membership } = useOrganization();
  const profile = state.profile;
  const name = profile?.name?.trim() || "You";
  const since = profile?.createdAt ? new Date(profile.createdAt).toLocaleDateString(undefined, { month: "long", year: "numeric" }) : null;
  const taken = profile?.tracks ?? ["accent"];

  return (
    <Page wide>
      <div className="flex flex-wrap items-center gap-4">
        <div className="relative">
          <Pip size={72} />
          <span className="absolute -right-1 -bottom-1 flex size-8 items-center justify-center rounded-full border-[3px] border-white bg-brand text-sm font-black text-white">
            {name[0]?.toUpperCase() ?? "A"}
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-3xl font-black tracking-tight">{name}</h1>
          {since && <p className="font-semibold text-muted">Learning since {since}</p>}
        </div>
        <Link href="/settings" className="btn3d flex items-center gap-3 rounded-2xl border-2 border-line bg-white px-4 py-3 [--shade:var(--color-line)]">
          <Settings className="size-5 text-muted" />
          <span>
            <span className="block font-black">Settings</span>
            <span className="block text-xs font-semibold text-muted">Courses, daily goal, about you, your data</span>
          </span>
          <ChevronRight className="size-4 text-muted" />
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={Flame} color="text-flame" value={p?.streak ?? liveStreak(state)} label="Day streak" extra={`Best ${state.streak.best}`} />
        <Stat icon={Zap} color="text-gold-dark" value={p?.xp ?? state.xp} label="Total XP" />
        <Stat icon={Crown} color="text-gold-dark" value={p ? `${p.graduated}/${p.totalLevels}` : "–"} label="Levels graduated" />
        <Stat icon={Mic} color="text-brand" value={p?.sessions ?? "–"} label="Lessons done" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr] lg:items-start">
        <Section title="Your courses">
          <div className="flex flex-col gap-3">
            {TRACKS.map((t) => {
              const on = taken.includes(t.id);
              const course = p?.courses.find((c) => c.track === t.id);
              return on ? (
                <Link key={t.id} href={t.id === "accent" ? "/learn" : "/tutor/confident"} className="flex items-center gap-4 rounded-3xl border-2 border-line bg-white p-4 transition hover:bg-canvas">
                  <span className="text-3xl leading-none">{t.emoji}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 font-black">
                      {t.name}
                      {profile?.mainTrack === t.id && taken.length > 1 && <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-black tracking-wide text-brand">MAIN</span>}
                    </span>
                    {course && (
                      <>
                        <ProgressBar value={course.total ? course.graduated / course.total : 0} className="mt-2 h-2" barClassName="bg-gold" />
                        <span className="mt-1 block text-xs font-semibold text-muted">
                          {course.graduated} of {course.total} levels graduated
                        </span>
                      </>
                    )}
                  </span>
                  <ChevronRight className="size-4 text-muted" />
                </Link>
              ) : (
                <Link key={t.id} href="/settings" className="flex items-center gap-4 rounded-3xl border-2 border-dashed border-line p-4 transition hover:bg-white">
                  <span className="text-3xl leading-none opacity-60">{t.emoji}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-black">{t.name}</span>
                    <span className="block text-xs font-semibold text-muted">{t.tagline}</span>
                  </span>
                  <span className="flex items-center gap-1 rounded-full bg-brand px-2.5 py-1 text-[11px] font-black text-white">
                    <Plus className="size-3" strokeWidth={3} /> ADD
                  </span>
                </Link>
              );
            })}
          </div>
        </Section>
        <Section title="Activity">
          <Card className="p-5">{p ? <ActivityHeatmap heatmap={p.heatmap} today={dayKey()} /> : <Skeleton />}</Card>
        </Section>
      </div>

      <Section title="Achievements" right={p ? <span className="text-sm font-black text-muted">{p.badges.filter((b) => b.got).length}/{p.badges.length}</span> : undefined}>
        {p ? <BadgeGrid badges={p.badges} /> : <Skeleton />}
      </Section>

      <div className="flex flex-wrap gap-3">
        {membership?.role === "org:admin" && (
          <Link href="/team" className="flex items-center gap-2 rounded-2xl border-2 border-line bg-white px-4 py-3 font-black hover:bg-canvas">
            <Building2 className="size-5 text-brand" /> Team dashboard
          </Link>
        )}
        {isSignedIn && (
          <SignOutButton>
            <button type="button" className="flex items-center gap-2 rounded-2xl border-2 border-line bg-white px-4 py-3 font-black text-bad hover:bg-bad-soft">
              <LogOut className="size-5" /> Sign out
            </button>
          </SignOutButton>
        )}
      </div>
    </Page>
  );
}

function Stat({ icon: Icon, color, value, label, extra }: { icon: typeof Flame; color: string; value: string | number; label: string; extra?: string }) {
  return (
    <Card className="flex items-center gap-3 p-4">
      <Icon className={cx("size-7 shrink-0", color)} strokeWidth={2.4} />
      <div className="min-w-0">
        <p className="text-2xl font-black leading-tight">{value}</p>
        <p className="text-xs font-black uppercase tracking-wide text-muted">{label}</p>
        {extra && <p className="text-xs font-semibold text-muted">{extra}</p>}
      </div>
    </Card>
  );
}
