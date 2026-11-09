"use client";

import { CheckupPage } from "@/components/checkup/CheckupPage";

/** The quick check-up the first time; the full one after that. */
export default function Checkup() {
  return <CheckupPage kind="auto" />;
}
