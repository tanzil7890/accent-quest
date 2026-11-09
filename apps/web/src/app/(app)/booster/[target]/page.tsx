import { Suspense } from "react";
import { TARGETS } from "@accent-quest/core/targets";
import { CONFIDENT_AREAS } from "@accent-quest/core/confident";
import { SessionPage } from "@/components/session/SessionPage";
import { Skeleton } from "@/components/ui";

export function generateStaticParams() {
  return [...TARGETS, ...CONFIDENT_AREAS].map((t) => ({ target: t.id }));
}

/** A 3-minute booster for one focus area that has stopped improving. */
export default function BoosterPage({ params }: PageProps<"/booster/[target]">) {
  return (
    <Suspense fallback={<Skeleton />}>
      {params.then(({ target }) => <SessionPage mode="booster" target={target} />)}
    </Suspense>
  );
}
