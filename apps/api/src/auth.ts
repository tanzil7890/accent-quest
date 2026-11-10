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
 * Which tokens to accept, by their `azp` claim (the web page that had the token minted).
 * Website tokens carry it and must come from one of our web origins; tokens from the iPhone
 * app (Clerk's native SDK) carry none and are accepted. (Clerk's own `authorizedParties`
 * option rejects a missing azp, which would lock the iPhone app out.)
 */
export function partyAllowed(azp: unknown, webOrigins: string[]): boolean {
  if (azp === undefined || azp === null || azp === "") return true;
  return typeof azp === "string" && webOrigins.includes(azp);
}

type Verify = (req: Request) => Promise<{ isAuthenticated: boolean; toAuth: () => { userId: string | null; orgId?: string | null; orgRole?: string | null; sessionClaims?: Record<string, unknown> | null } }>;

/** Verifies the session token (signature, expiry) with Clerk, then where it was issued. */
export function clerkAuthenticator(webOrigins: string[], verify?: Verify): Authenticate {
  const check: Verify = verify ?? ((req) => clerk().authenticateRequest(req, { acceptsToken: "session_token" }) as ReturnType<Verify>);
  return async (req) => {
    try {
      const state = await check(req);
      if (!state.isAuthenticated) return null;
      const auth = state.toAuth();
      if (!auth.userId) return null;
      if (!partyAllowed(auth.sessionClaims?.azp, webOrigins)) {
        console.warn("[auth] token issued for another site:", auth.sessionClaims?.azp);
        return null;
      }
      return { userId: auth.userId, orgId: auth.orgId ?? null, orgRole: auth.orgRole ?? null };
    } catch (err) {
      console.warn("[auth]", (err as Error).message);
      return null;
    }
  };
}
