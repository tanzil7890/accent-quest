import { Suspense } from "react";
import { ALL_LEVELS } from "@accent-quest/core/curriculum";
import { SessionPage } from "@/components/session/SessionPage";
import { Skeleton } from "@/components/ui";

export function generateStaticParams() {
  return ALL_LEVELS.map((l) => ({ id: l.id }));
}

export default function PracticePage({ params }: PageProps<"/level/[id]/practice">) {
  return (
    <Suspense fallback={<Skeleton />}>
      {params.then(({ id }) => <SessionPage mode="practice" levelId={id} />)}
    </Suspense>
  );
}
