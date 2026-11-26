"use client";

import { AppPage } from "@/components/AppShell";
import { BackLink, Page } from "@/components/kit";
import { CallReport } from "@/components/tutor/CallReport";

export function CallReportPage({ id }: { id: string }) {
  return (
    <AppPage>
      {() => (
        <Page>
          <BackLink href="/tutor/calls">Your calls</BackLink>
          <CallReport callId={id} />
        </Page>
      )}
    </AppPage>
  );
}
