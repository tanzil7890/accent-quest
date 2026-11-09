"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { UserButton, useOrganization } from "@clerk/nextjs";
import { BarChart3, Building2, CloudOff, Compass, Flame, House, MessagesSquare, Repeat2, Settings, Zap } from "lucide-react";
import { boostersDue } from "@accent-quest/core/rules";
import { checkupDue } from "@accent-quest/core/report";
import type { AppState } from "@accent-quest/core/types";
import { liveStreak, retryLoad, useAppState, useLoadError, xpToday } from "@/lib/store";
import { dayKey } from "@accent-quest/core/dates";
import { Button, cx, Logo, Skeleton } from "./ui";
import { GoalRing } from "./GoalRing";

const NAV = [
  { href: "/learn", label: "Learn", icon: House },
  { href: "/plan", label: "My plan", icon: Compass },
  { href: "/roleplay", label: "Role-play", icon: MessagesSquare },
  { href: "/review", label: "Review", icon: Repeat2 },
  { href: "/progress", label: "Progress", icon: BarChart3 },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

const TEAM = { href: "/team", label: "Team", icon: Building2 } as const;

/** Something's waiting in My plan: a check-up or a booster. */
const planNeedsYou = (state: AppState) => !!checkupDue(state, new Date()) || boostersDue(state, "accent").length > 0;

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
        <span className="hidden text-sm font-extrabold text-ink-soft sm:inline">
          {Math.min(xp, goal)}/{goal}
        </span>
      </span>
    </div>
  );
}

export function AppShell({ state, children }: { state: AppState; children: ReactNode }) {
  const pathname = usePathname();
  const { membership } = useOrganization();
  // "My plan" belongs to the accent course: hidden for Clear & Confident-only learners.
  const accent = state.profile?.tracks?.includes("accent") ?? true;
  const base = accent ? NAV : NAV.filter((n) => n.href !== "/plan");
  const nav = membership?.role === "org:admin" ? [...base.slice(0, -1), TEAM, base[base.length - 1]] : base;
  const dot = accent && planNeedsYou(state);
  return (
    <div className="flex min-h-dvh flex-col pb-20 md:pb-0">
      <header className="sticky top-0 z-30 border-b-2 border-line bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-4">
          <Link href="/learn" aria-label="Accent Quest home">
            <Logo className="[&>span:last-child]:hidden sm:[&>span:last-child]:inline" />
          </Link>
          <nav className="hidden items-center gap-1 md:flex">
            {nav.map(({ href, label, icon: Icon }) => {
              const active = pathname.startsWith(href);
              return (
                <Link
                  key={href}
                  href={href}
                  title={label}
                  className={cx(
                    "flex items-center gap-2 whitespace-nowrap rounded-xl px-3 py-2 text-sm font-extrabold uppercase tracking-wide transition",
                    active ? "bg-brand-soft text-brand" : "text-muted hover:bg-canvas hover:text-ink-soft",
                  )}
                >
                  <span className="relative">
                    <Icon className="size-5" strokeWidth={2.4} />
                    {href === "/plan" && dot && <span className="absolute -top-1 -right-1 size-2.5 rounded-full bg-flame" />}
                  </span>
                  {/* Icons only on tablets, where all the labels plus the stats don't fit. */}
                  <span className="hidden xl:inline">{label}</span>
                </Link>
              );
            })}
          </nav>
          <div className="flex items-center gap-1 sm:gap-3">
            <StatChips state={state} />
            <UserButton />
          </div>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t-2 border-line bg-white md:hidden">
        {nav.filter((n) => n.href !== "/progress" && n.href !== "/team").map(({ href, label, icon: Icon }) => {
          const active = pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={cx(
                "flex flex-1 flex-col items-center gap-0.5 py-2.5 text-[10px] font-extrabold uppercase tracking-wide",
                active ? "text-brand" : "text-muted",
              )}
            >
              <span className="relative">
                <Icon className="size-6" strokeWidth={2.4} />
                {href === "/plan" && dot && <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-flame" />}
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
