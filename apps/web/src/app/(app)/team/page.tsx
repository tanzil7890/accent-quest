"use client";

import { useState } from "react";
import { OrganizationProfile, OrganizationSwitcher, useOrganization } from "@clerk/nextjs";
import { Building2 } from "lucide-react";
import type { AppState } from "@accent-quest/core/types";
import { AppPage } from "@/components/AppShell";
import { TeamDashboard } from "@/components/team/TeamDashboard";
import { SharingCard } from "@/components/team/SharingCard";
import { Button, Card } from "@/components/ui";

export default function TeamPage() {
  return <AppPage>{(state) => <Team state={state} />}</AppPage>;
}

function Team({ state }: { state: AppState }) {
  const { organization, membership, isLoaded } = useOrganization();
  const [manage, setManage] = useState(false);
  const admin = membership?.role === "org:admin";

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="flex items-center gap-2 text-3xl font-black">
          <Building2 className="size-8 text-brand" /> Team
        </h1>
        <OrganizationSwitcher hidePersonal={false} afterSelectOrganizationUrl="/team" afterCreateOrganizationUrl="/team" />
      </div>

      {isLoaded && !organization && (
        <Card className="p-6">
          <h2 className="text-xl font-black">Company accounts</h2>
          <p className="mt-2 font-semibold text-ink-soft">
            Create a workspace for your company with the switcher above, or switch to one you&apos;ve been invited to. Workspace
            admins see a progress summary for each member who chooses to share it — lessons, streaks, check-up scores and focus
            areas. Never recordings, and never what anyone said.
          </p>
          <p className="mt-3 text-xs font-semibold text-muted">
            Don&apos;t see “Create organization”? Organizations need to be switched on in the Clerk dashboard for this app.
          </p>
        </Card>
      )}

      {organization && <SharingCard orgName={organization.name} sharing={state.profile?.orgSharing ?? null} />}

      {organization && admin && (
        <>
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={() => setManage((m) => !m)}>
              {manage ? "Back to dashboard" : "Invite & manage members"}
            </Button>
          </div>
          {manage ? <OrganizationProfile routing="hash" /> : <TeamDashboard orgId={organization.id} />}
        </>
      )}

      {organization && !admin && (
        <p className="text-sm font-semibold text-muted">Only workspace admins see the team dashboard.</p>
      )}
    </div>
  );
}
