import { Suspense } from "react";
import { ALL_LEVELS } from "@accent-quest/core/curriculum";
import { SessionPage } from "@/components/session/SessionPage";
import { Skeleton } from "@/components/ui";

export function generateStaticParams() {
  return ALL_LEVELS.map((l) => ({ id: l.id }));
}

export default function ExamPage({ params }: PageProps<"/level/[id]/exam">) {
  return (
    <Suspense fallback={<Skeleton />}>
      {params.then(({ id }) => <SessionPage mode="exam" levelId={id} />)}
    </Suspense>
  );
}
