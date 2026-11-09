import { Suspense } from "react";
import { SCENARIOS } from "@accent-quest/core/roleplay";
import { SessionPage } from "@/components/session/SessionPage";
import { Skeleton } from "@/components/ui";

export function generateStaticParams() {
  return SCENARIOS.map((s) => ({ scenario: s.id }));
}

/** A live role-play: a short spoken conversation with an AI character. */
export default function RoleplaySessionPage({ params }: PageProps<"/roleplay/[scenario]">) {
  return (
    <Suspense fallback={<Skeleton />}>
      {params.then(({ scenario }) => <SessionPage mode="roleplay" target={scenario} />)}
    </Suspense>
  );
}
