import { AudioLines, GraduationCap, Mic, Phone, TrendingUp } from "lucide-react";
import { ButtonLink, Logo } from "@/components/ui";
import { Pip } from "@/components/Pip";
import { ReturningUserRedirect } from "@/components/ReturningUserRedirect";
import { LEVELS, PHASES } from "@accent-quest/core/curriculum";

export default function Home() {
  return (
    <div className="flex min-h-dvh flex-col bg-white">
      <ReturningUserRedirect />
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-5">
        <Logo />
        <ButtonLink href="/sign-in" variant="ghost" size="sm">
          Sign in
        </ButtonLink>
      </header>

      <main className="mx-auto grid w-full max-w-5xl flex-1 items-center gap-12 px-4 py-8 md:grid-cols-2 md:py-16">
        <section className="animate-rise">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-brand-soft px-3 py-1 text-sm font-extrabold text-brand">
            <AudioLines className="size-4" /> American accent &amp; speaking coach
          </p>
          <h1 className="text-4xl font-black leading-[1.05] tracking-tight sm:text-6xl">
            Sound American.
            <br />
            <span className="text-brand">One level at a time.</span>
          </h1>
          <p className="mt-5 max-w-md text-lg font-semibold text-ink-soft">
            Speak out loud, get scored instantly, and climb {LEVELS.length} levels — from vowels to real conversations. Then
            practise for real in live calls with Pip, your AI tutor. You only graduate a level when your speaking actually
            improves.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <ButtonLink href="/sign-up" size="lg">
              Get started — it&apos;s free
            </ButtonLink>
            <ButtonLink href="/sign-in" variant="outline" size="lg">
              I already have an account
            </ButtonLink>
          </div>
          <ul className="mt-10 grid gap-4 sm:grid-cols-3">
            {[
              { icon: Mic, title: "Speak & get scored", body: "Every attempt is checked word by word." },
              { icon: Phone, title: "Live calls with Pip", body: "Real conversations, with feedback on every answer." },
              { icon: TrendingUp, title: "Proof of progress", body: "Graduate only when you improve." },
            ].map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-3 sm:flex-col sm:gap-2">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-canvas text-brand">
                  <Icon className="size-5" strokeWidth={2.5} />
                </span>
                <span>
                  <span className="block text-sm font-black">{title}</span>
                  <span className="block text-sm font-semibold text-muted">{body}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-label="Course outline" className="animate-rise flex flex-col gap-4 [animation-delay:120ms]">
          <div className="flex items-center gap-4 rounded-[2rem] bg-gradient-to-br from-brand to-violet p-5 text-white sm:p-6">
            <span className="flex size-20 shrink-0 items-center justify-center rounded-full bg-white/90">
              <Pip size={60} />
            </span>
            <span>
              <span className="block text-lg font-black">Call Pip any time</span>
              <span className="block text-sm font-semibold text-white/85">
                Chats, interviews and real-life situations. Pip corrects you gently, coaches your accent live, and sends a report
                after every call.
              </span>
            </span>
          </div>
          <div className="rounded-[2rem] border-2 border-line bg-canvas p-5 sm:p-7">
            <p className="mb-4 text-xs font-black uppercase tracking-widest text-muted">Your journey</p>
            <ol className="grid gap-3">
              {PHASES.map((phase) => {
                const levels = LEVELS.filter((l) => l.phaseId === phase.id);
                const color = {
                  sky: "bg-sky-500",
                  violet: "bg-violet-500",
                  amber: "bg-amber-500",
                  emerald: "bg-emerald-500",
                }[phase.color];
                return (
                  <li key={phase.id} className="rounded-2xl bg-white p-4">
                    <div className="flex items-center gap-3">
                      <span className={`flex size-9 items-center justify-center rounded-xl text-sm font-black text-white ${color}`}>
                        {phase.number}
                      </span>
                      <div>
                        <p className="font-black">{phase.title}</p>
                        <p className="text-xs font-bold text-muted">{levels.map((l) => l.title).join(" · ")}</p>
                      </div>
                    </div>
                  </li>
                );
              })}
              <li className="flex items-center gap-3 rounded-2xl bg-gold-soft p-4">
                <span className="flex size-9 items-center justify-center rounded-xl bg-gold text-ink">
                  <GraduationCap className="size-5" />
                </span>
                <p className="font-black text-gold-dark">Graduate with a natural American accent</p>
              </li>
              <li className="rounded-2xl border-2 border-dashed border-flame/40 bg-white p-4">
                <p className="font-black">🎯 Plus: Clear &amp; Confident</p>
                <p className="text-xs font-bold text-muted">A second course for speaking with structure and calm: get to the point, fewer fillers, a steady pace.</p>
              </li>
            </ol>
          </div>
        </section>
      </main>
    </div>
  );
}
