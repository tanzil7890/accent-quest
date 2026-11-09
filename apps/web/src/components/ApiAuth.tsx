"use client";

import { useEffect } from "react";
import { useAuth } from "@clerk/nextjs";
import { setTokenGetter } from "@/lib/api";

/** Hands Clerk's session-token getter to the API client once Clerk has loaded. Renders nothing. */
export function ApiAuth() {
  const { isLoaded, getToken } = useAuth();
  useEffect(() => {
    if (isLoaded) setTokenGetter(() => getToken());
  }, [isLoaded, getToken]);
  return null;
}
