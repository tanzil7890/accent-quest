/*
 * A local API for trying the iPhone app in the simulator without signing in: everything is
 * real (database, Azure, Whisper, Claude) except sign-in, which accepts one token for a
 * temporary learner. The learner is deleted when the server stops (Ctrl+C).
 *
 *   TEST_TOKEN=<any long random string> npm run test-server      (http://localhost:4100)
 *
 * Then launch a Debug build of the app with AQ_API_URL=http://localhost:4100 and
 * AQ_TEST_TOKEN=<the same string> (Xcode: Scheme → Run → Environment Variables). Optional:
 * AQ_MIC_FILE=/path/to/speech.wav plays a recording instead of the microphone.
 */
import { randomUUID } from "node:crypto";
import { serve } from "@hono/node-server";
import { eq } from "drizzle-orm";
import { WebSocketServer } from "ws";
import { createApp } from "../src/app";
import { getDb, schema } from "../src/server/db";
import { warmUp } from "../src/server/tutor-ai";

try {
  process.loadEnvFile(".env.local");
} catch {
  // Use the shell environment.
}

const token = process.env.TEST_TOKEN ?? "";
if (token.length < 16) {
  console.error("Set TEST_TOKEN to a random string of at least 16 characters.");
  process.exit(1);
}
const port = Number(process.env.TEST_PORT ?? 4100);
const userId = `test_${randomUUID()}`;
const origins = (process.env.WEB_ORIGINS ?? "http://localhost:3457").split(",").map((o) => o.trim());

const app = createApp({
  authenticate: async (req) => (req.headers.get("authorization") === `Bearer ${token}` ? { userId, orgId: null, orgRole: null } : null),
  origins,
  // The learner isn't a Clerk user: "delete account" only removes its saved data.
  deleteSignIn: async () => {},
});
const server = serve({ fetch: app.fetch, port, websocket: { server: new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 }) } }, () => {
  console.log(`Test API on http://localhost:${port}/v1 for a temporary learner (${userId}). Ctrl+C deletes it.`);
  void warmUp().catch(() => {});
});

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  server.close();
  try {
    await getDb().delete(schema.users).where(eq(schema.users.id, userId));
    console.log("Temporary learner deleted.");
  } catch (err) {
    console.error("Couldn't delete the temporary learner:", (err as Error).message);
  }
  process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
