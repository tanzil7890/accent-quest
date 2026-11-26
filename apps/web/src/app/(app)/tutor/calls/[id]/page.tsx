import { Suspense } from "react";
import { Skeleton } from "@/components/ui";
import { CallReportPage } from "./report";

/** One call's report. */
export default function CallPage({ params }: PageProps<"/tutor/calls/[id]">) {
  return <Suspense fallback={<Skeleton />}>{params.then(({ id }) => <CallReportPage id={id} />)}</Suspense>;
}
