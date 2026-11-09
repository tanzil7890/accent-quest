import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Logo } from "./ui";

/** Shared frame for the sign-in and sign-up pages. */
export function AuthScreen({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="mx-auto flex w-full max-w-5xl items-center px-4 py-5">
        <Link href="/" aria-label="Accent Quest home">
          <Logo />
        </Link>
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center px-4 pt-4 pb-16">
        <h1 className="text-center text-3xl font-black">{title}</h1>
        <p className="mt-2 mb-8 text-center font-semibold text-muted">{subtitle}</p>
        {/* Clerk's forms read the URL, so they render inside Suspense (Cache Components). */}
        <Suspense fallback={<div className="h-96 w-full max-w-sm animate-pulse rounded-3xl bg-white" />}>
          {children}
        </Suspense>
      </main>
    </div>
  );
}
