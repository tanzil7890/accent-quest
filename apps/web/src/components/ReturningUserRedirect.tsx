"use client";

import { useAuth } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Signed-in learners skip the landing page and go straight to their lessons. */
export function ReturningUserRedirect() {
  const { isSignedIn } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (isSignedIn) router.replace("/learn");
  }, [isSignedIn, router]);
  return null;
}
