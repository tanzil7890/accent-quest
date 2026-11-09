"use client";

import { useState } from "react";
import { updateProfile } from "@/lib/store";
import { Button, Card } from "../ui";

/** The learner's own choice: share a progress summary with their workspace admins, or not. */
export function SharingCard({ orgName, sharing }: { orgName: string; sharing: "shared" | "private" | null }) {
  const [busy, setBusy] = useState(false);
  const set = (v: "shared" | "private") => {
    setBusy(true);
    void updateProfile({ orgSharing: v }).finally(() => setBusy(false));
  };
  return (
    <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
      <div className="flex-1">
        <p className="font-black">
          {sharing === "shared"
            ? `You share your progress with ${orgName}`
            : sharing === "private"
              ? `Your progress is private from ${orgName}`
              : `Share your progress with ${orgName}?`}
        </p>
        <p className="text-sm font-semibold text-muted">
          Admins would see your lessons, streak, check-up scores and focus areas — never recordings or what you said. You can change
          this any time.
        </p>
      </div>
      <div className="flex gap-2">
        <Button size="sm" variant={sharing === "shared" ? "good" : "outline"} disabled={busy} onClick={() => set("shared")}>
          Share
        </Button>
        <Button size="sm" variant={sharing === "private" ? "primary" : "outline"} disabled={busy} onClick={() => set("private")}>
          Keep private
        </Button>
      </div>
    </Card>
  );
}
