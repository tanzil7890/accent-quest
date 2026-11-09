"use client";

import { AppPage } from "@/components/AppShell";
import { WeeklyReport } from "@/components/report/WeeklyReport";

export default function ReportPage() {
  return <AppPage>{(state) => <WeeklyReport state={state} />}</AppPage>;
}
