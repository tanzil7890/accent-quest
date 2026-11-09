import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { clerkAuthenticator } from "./auth";

/*
 * Starts the API on Node. Locally it reads apps/api/.env.local; on Railway the same names
 * are set as service variables (PORT is provided by Railway).
 *
 *   WEB_ORIGINS   comma-separated website origins allowed to call the API from a browser
 *                 (default http://localhost:3457)
 *   PORT          default 4000
 */

try {
  process.loadEnvFile(".env.local");
} catch {
  // No .env.local: the environment already has the variables (Railway, CI).
}

const origins = (process.env.WEB_ORIGINS ?? "http://localhost:3457")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);
const port = Number(process.env.PORT ?? 4000);

const app = createApp({ authenticate: clerkAuthenticator(origins), origins });

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`Accent Quest API listening on http://localhost:${info.port}/v1 (web origins: ${origins.join(", ")})`);
});
