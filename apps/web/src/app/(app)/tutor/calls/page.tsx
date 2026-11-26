"use client";

import { Phone } from "lucide-react";
import type { CallList } from "@accent-quest/core/tutor-views";
import { AppPage } from "@/components/AppShell";
import { BackLink, EmptyHint, Page, PageHeader } from "@/components/kit";
import { CallRow } from "@/components/tutor/parts";
import { ButtonLink, Skeleton } from "@/components/ui";
import { useScreen } from "@/lib/screens";

/** Every call with Pip, newest first (GET /v1/tutor/calls), each opening its report. */
export default function CallsPage() {
  return <AppPage>{() => <Calls />}</AppPage>;
}

function Calls() {
  const { data, error } = useScreen<CallList>("/tutor/calls");
  return (
    <Page>
      <BackLink href="/tutor">Tutor</BackLink>
      <PageHeader title="Your calls" sub="Every call with Pip, with its report." />
      {error && <p className="rounded-2xl bg-bad-soft p-3 text-sm font-bold text-bad">{error}</p>}
      {!data && !error ? (
        <Skeleton />
      ) : data?.calls.length ? (
        <div className="flex flex-col gap-2">
          {data.calls.map((c) => (
            <CallRow key={c.id} call={c} />
          ))}
        </div>
      ) : (
        <EmptyHint>
          <span className="flex flex-col items-center gap-3">
            No calls yet. Your first one takes five minutes.
            <ButtonLink href="/tutor">
              <Phone className="size-4" /> Call Pip
            </ButtonLink>
          </span>
        </EmptyHint>
      )}
    </Page>
  );
}
