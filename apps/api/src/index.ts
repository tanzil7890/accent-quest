import { serve } from "@hono/node-server";
import { WebSocketServer } from "ws";
import { createApp } from "./app";
import { clerkAuthenticator } from "./auth";
import { warmUp } from "./server/tutor-ai";

/*
 * Starts the API on Node. Locally it reads apps/api/.env.local; on Railway the same names
 * are set as service variables (PORT is provided by Railway).
 *
 *   WEB_ORIGINS   comma-separated website origins allowed to call the API from a browser
 *                 (default http://localhost:3457)
 *   PORT          default 4000
 *   AUDIO_BASE_URL  where the voice clips are served (default: the first web origin)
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

// Voice clips are static files on the website; AUDIO_BASE_URL points elsewhere (e.g. a CDN).
const app = createApp({ authenticate: clerkAuthenticator(origins), origins, audioBase: process.env.AUDIO_BASE_URL });

// Live speech scoring (/v1/speech/stream) runs over WebSockets on the same port.
// Audio arrives in small chunks; 256 KB per message is far more than any client sends.
const websocket = { server: new WebSocketServer({ noServer: true, maxPayload: 256 * 1024, perMessageDeflate: false }) };

serve({ fetch: app.fetch, port, websocket }, (info) => {
  console.log(`Accent Quest API listening on http://localhost:${info.port}/v1 (web origins: ${origins.join(", ")})`);
  void warmUp().catch(() => {});
});
