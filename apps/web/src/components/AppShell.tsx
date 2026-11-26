"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { UserButton, useOrganization } from "@clerk/nextjs";
import { BarChart3, Building2, CloudOff, Dumbbell, Flame, House, Phone, UserRound, Zap } from "lucide-react";
import type { AppState } from "@accent-quest/core/types";
import type { PracticeView } from "@accent-quest/core/views";
import { useScreen } from "@/lib/screens";
import { liveStreak, retryLoad, useAppState, useLoadError, xpToday } from "@/lib/store";
import { dayKey } from "@accent-quest/core/dates";
import { Button, cx, Logo, Skeleton } from "./ui";
import { GoalRing } from "./GoalRing";

/**
 * The same five tabs as the iPhone app, each with one job: Learn (your day and the accent
 * course), Practice (everything to practise), Tutor (calls with Pip), Progress (am I
 * improving?) and Profile (you, your courses, settings). Other pages (My plan, the weekly
 * report, settings) open from these and highlight the tab they belong to.
 */
const NAV = [
  { href: "/learn", label: "Learn", icon: House, also: ["/level"] },
  { href: "/practice", label: "Practice", icon: Dumbbell, also: ["/review", "/roleplay", "/booster", "/story", "/checkup", "/speaking-check"] },
  { href: "/tutor", label: "Tutor", icon: Phone, also: [] },
  { href: "/progress", label: "Progress", icon: BarChart3, also: ["/plan", "/report"] },
  { href: "/profile", label: "Profile", icon: UserRound, also: ["/settings", "/team"] },
] as const;

const TEAM = { href: "/team", label: "Team", icon: Building2, also: [] } as const;

const isActive = (pathname: string, item: { href: string; also: readonly string[] }) =>
  [item.href, ...item.also].some((p) => pathname === p || pathname.startsWith(`${p}/`));

/** Waits for local progress to load and sends first-time visitors to onboarding. */
export function useRequireProfile(): AppState | null {
  const state = useAppState();
  const router = useRouter();
  const missing = state !== null && !state.profile;
  useEffect(() => {
    if (missing) router.replace("/onboarding");
  }, [missing, router]);
  return state && state.profile ? state : null;
}

export function StatChips({ state }: { state: AppState }) {
  const today = dayKey();
  const streak = liveStreak(state, today);
  const practicedToday = state.streak.lastDay === today;
  const goal = state.profile?.dailyGoal ?? 50;
  const xp = xpToday(state, today);
  return (
    <div className="flex items-center gap-1 sm:gap-3">
      <span
        className={cx(
          "flex items-center gap-1 rounded-xl px-2 py-1.5 text-base font-black",
          practicedToday ? "text-flame" : "text-muted",
        )}
        title={practicedToday ? `${streak}-day streak` : "Practice today to keep your streak"}
      >
        <Flame className={cx("size-6", practicedToday && "fill-flame/25")} strokeWidth={2.5} />
        {streak}
      </span>
      <span className="flex items-center gap-1 rounded-xl px-2 py-1.5 text-base font-black text-gold-dark" title="Total XP">
        <Zap className="size-6 fill-gold text-gold-dark" strokeWidth={2.2} />
        {state.xp}
      </span>
      <span className="flex items-center gap-1.5 rounded-xl px-2 py-1.5" title={`Daily goal: ${xp}/${goal} XP`}>
        <GoalRing value={xp / goal} size={30} stroke={4.5} />
        <span className="hidden text-sm font-extrabold text-ink-soft xl:inline">
          {Math.min(xp, goal)}/{goal}
        </span>
      </span>
    </div>
  );
}

export function AppShell({ state, children }: { state: AppState; children: ReactNode }) {
  const pathname = usePathname();
  const { membership } = useOrganization();
  const nav = membership?.role === "org:admin" ? [...NAV, TEAM] : NAV;
  // What's due in Practice, as on the app's tab badge.
  const due = useScreen<PracticeView>("/practice").data?.recommended.length ?? 0;
  const badge = (href: string) =>
    href === "/practice" && due > 0 ? (
      <span className="absolute -top-2 -right-2.5 flex size-4 ring-2 ring-white items-center justify-center rounded-full bg-bad text-[10px] font-black text-white">{due}</span>
    ) : null;
  return (
    <div className="flex min-h-dvh flex-col pb-20 md:pb-0">
      <header className="sticky top-0 z-30 border-b-2 border-line bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
          <Link href="/learn" aria-label="Accent Quest home" className="shrink-0">
            <Logo className="[&>span:last-child]:hidden lg:[&>span:last-child]:inline" />
          </Link>
          <nav className="hidden min-w-0 items-center gap-1 md:flex">
            {nav.map((item) => {
              const { href, label, icon: Icon } = item;
              const active = isActive(pathname, item);
              return (
                <Link
                  key={href}
                  href={href}
                  title={label}
                  aria-current={active ? "page" : undefined}
                  className={cx(
                    "flex items-center gap-2 whitespace-nowrap rounded-xl px-3 py-2 text-sm font-extrabold uppercase tracking-wide transition",
                    active ? "bg-brand-soft text-brand" : "text-muted hover:bg-canvas hover:text-ink-soft",
                  )}
                >
                  <span className="relative">
                    <Icon className="size-5" strokeWidth={2.4} />
                    {badge(href)}
                  </span>
                  <span className="hidden lg:inline">{label}</span>
                </Link>
              );
            })}
          </nav>
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <StatChips state={state} />
            <UserButton />
          </div>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t-2 border-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
        {NAV.map((item) => {
          const { href, label, icon: Icon } = item;
          const active = isActive(pathname, item);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cx("flex flex-1 flex-col items-center gap-0.5 py-2.5 text-[10px] font-extrabold uppercase tracking-wide", active ? "text-brand" : "text-muted")}
            >
              <span className="relative">
                <Icon className="size-6" strokeWidth={2.4} />
                {badge(href)}
              </span>
              {label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

/** Convenience wrapper: gate + shell. */
export function AppPage({ children }: { children: (state: AppState) => ReactNode }) {
  const state = useRequireProfile();
  const error = useLoadError();
  if (!state && error) return <LoadError message={error} />;
  if (!state) return <Skeleton />;
  return <AppShell state={state}>{children(state)}</AppShell>;
}

export function LoadError({ message }: { message: string }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 px-4 text-center">
      <div className="flex size-20 items-center justify-center rounded-3xl bg-line text-muted">
        <CloudOff className="size-10" />
      </div>
      <h1 className="text-2xl font-black">Couldn&apos;t load your progress</h1>
      <p className="font-semibold text-muted">{message}</p>
      <Button size="lg" block onClick={retryLoad}>
        Try again
      </Button>
    </div>
  );
}
