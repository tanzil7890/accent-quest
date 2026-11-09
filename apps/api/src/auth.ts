import { createClerkClient, type ClerkClient } from "@clerk/backend";

/*
 * Sign-in for every client. The website and the iPhone app send the learner's Clerk session
 * token as `Authorization: Bearer <token>`; Clerk verifies it here. No cookies are used, so
 * any client that can attach a header works the same way.
 */

export interface AuthInfo {
  userId: string;
  /** The active company workspace, if any (company dashboard). */
  orgId: string | null;
  orgRole: string | null;
}

/** Who sent this request, or null if not signed in. Swappable so tests can run without Clerk. */
export type Authenticate = (req: Request) => Promise<AuthInfo | null>;

const read = (name: string) => process.env[name]?.split(/\s+#/)[0].trim() || undefined;

let client: ClerkClient | null = null;

/** Clerk's server client (reads CLERK_SECRET_KEY and the publishable key from the environment). */
export function clerk(): ClerkClient {
  client ??= createClerkClient({
    secretKey: read("CLERK_SECRET_KEY"),
    publishableKey: read("CLERK_PUBLISHABLE_KEY") ?? read("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"),
  });
  return client;
}

/**
 * Verifies the session token. `authorizedParties` lists the web origins allowed to have
 * issued it (Clerk's protection against tokens minted for another site).
 */
export function clerkAuthenticator(authorizedParties: string[]): Authenticate {
  return async (req) => {
    try {
      const state = await clerk().authenticateRequest(req, { authorizedParties, acceptsToken: "session_token" });
      if (!state.isAuthenticated) return null;
      const auth = state.toAuth();
      return auth.userId ? { userId: auth.userId, orgId: auth.orgId ?? null, orgRole: auth.orgRole ?? null } : null;
    } catch (err) {
      console.warn("[auth]", (err as Error).message);
      return null;
    }
  };
}
