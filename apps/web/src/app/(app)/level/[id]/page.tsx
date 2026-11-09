import { Suspense } from "react";
import { ALL_LEVELS } from "@accent-quest/core/curriculum";
import { LevelDetail } from "@/components/LevelDetail";
import { Skeleton } from "@/components/ui";

export function generateStaticParams() {
  return ALL_LEVELS.map((l) => ({ id: l.id }));
}

export default function LevelPage({ params }: PageProps<"/level/[id]">) {
  return <Suspense fallback={<Skeleton />}>{params.then(({ id }) => <LevelDetail id={id} />)}</Suspense>;
}
