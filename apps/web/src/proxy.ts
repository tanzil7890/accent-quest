import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

/*
 * Runs Clerk on every request and sends signed-out visitors to sign-in before any app page
 * renders (they come back to the page they asked for afterwards).
 *
 * This is the convenience layer. The security boundary is the backend (apps/api): every
 * route there returns 401 without a valid session token, and pages hold no learner data of
 * their own.
 */

const PUBLIC_PAGES = ["/", "/sign-in", "/sign-up"];

const isPublicPage = (path: string) =>
  PUBLIC_PAGES.some((p) => path === p || (p !== "/" && path.startsWith(`${p}/`)));

export default clerkMiddleware(async (auth, req) => {
  const { pathname } = req.nextUrl;
  // API routes answer 401 themselves; Clerk's own routes must pass through.
  if (pathname.startsWith("/api/") || pathname.startsWith("/__clerk") || isPublicPage(pathname)) return;

  // Development test mode (see lib/api.ts): the local test API stands in for sign-in.
  if (process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_TEST_TOKEN) return;

  const { userId } = await auth();
  if (!userId) {
    const signIn = new URL("/sign-in", req.url);
    signIn.searchParams.set("redirect_url", req.url);
    return NextResponse.redirect(signIn);
  }
});

export const config = {
  matcher: [
    // Skip Next.js internals and static files (including lesson audio).
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest|mp3)).*)",
    // Always run for API routes.
    "/(api|trpc)(.*)",
    // Clerk's frontend API routes.
    "/__clerk/(.*)",
  ],
};
