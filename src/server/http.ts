import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { ProgressError } from "@/lib/progress";
import { databaseUrl } from "./db";
import { validTimezone } from "./progress-repo";

/** The signed-in Clerk user, or null. Every app API route checks this first. */
export async function signedInUserId(): Promise<string | null> {
  const { userId } = await auth();
  return userId ?? null;
}

export const unauthorized = () => Response.json({ error: "Please sign in." }, { status: 401 });

export const noDatabase = () =>
  Response.json({ error: "The database is not configured on this server." }, { status: 503 });

export const hasDatabase = () => !!databaseUrl();

/** Parse a JSON body with a size limit, validating it against a schema. */
export async function readBody<T>(
  req: Request,
  schema: z.ZodType<T>,
  maxBytes = 32_000,
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  const declared = Number(req.headers.get("content-length") ?? 0);
  const raw = declared > maxBytes ? "" : await req.text().catch(() => "");
  if (declared > maxBytes || raw.length > maxBytes) {
    return { ok: false, response: Response.json({ error: "Request too large" }, { status: 413 }) };
  }
  let body: unknown = null;
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    // handled by the schema check
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return { ok: false, response: Response.json({ error: "Invalid request" }, { status: 400 }) };
  return { ok: true, data: parsed.data };
}

/** The browser's time zone, sent on writes so streaks follow the learner's own midnight. */
export function requestTimezone(req: Request): string | null {
  return validTimezone(req.headers.get("x-timezone"));
}

/** Turn repository errors into responses: rule violations are 400s, anything else is logged. */
export function errorResponse(err: unknown, where: string): Response {
  if (err instanceof ProgressError) return Response.json({ error: err.message }, { status: 400 });
  console.error(`[${where}]`, err);
  return Response.json({ error: "Something went wrong saving your progress." }, { status: 500 });
}
