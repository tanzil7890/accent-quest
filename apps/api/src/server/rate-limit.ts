/*
 * Small in-memory token bucket per client IP. Every paid API route goes through it so a
 * stuck loop or a scraper can't run up the OpenAI / Azure / Anthropic bill.
 * (Per server instance — swap for a shared store such as Redis when you scale out.)
 */

const buckets = new Map<string, { tokens: number; at: number }>();

export function clientId(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
}

/** Returns true when the request is allowed. */
export function allow(key: string, perMinute: number): boolean {
  const now = Date.now();
  const b = buckets.get(key) ?? { tokens: perMinute, at: now };
  b.tokens = Math.min(perMinute, b.tokens + ((now - b.at) / 60_000) * perMinute);
  b.at = now;
  if (b.tokens < 1) {
    buckets.set(key, b);
    return false;
  }
  b.tokens -= 1;
  buckets.set(key, b);
  if (buckets.size > 10_000) buckets.clear();
  return true;
}

export function tooMany() {
  return Response.json({ error: "Too many requests — slow down a little." }, { status: 429 });
}

export function notConfigured(what: string) {
  return Response.json({ error: `${what} is not configured on this server.` }, { status: 503 });
}
