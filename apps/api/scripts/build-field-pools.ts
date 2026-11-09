/*
 * Pre-fills the shared practice-sentence pools for every field of work and sound area,
 * using the Message Batches API (half the price of live calls, results within the hour).
 * Accounts without batch access (for example HIPAA-configured organizations) fall back to
 * live calls, four at a time, at the normal price.
 *
 *   npm run pools:build            # submit, wait, verify, save
 *   npm run pools:build -- --dry   # just show which pools would be filled
 *
 * The app also tops pools up live after lessons; this makes sure every learner starts
 * with fresh sentences in their own field. Every sentence is checked against the CMU
 * Pronouncing Dictionary before it's saved. Reads ANTHROPIC_API_KEY and NEON_DATABASE_URL
 * from .env.local.
 */
import Anthropic from "@anthropic-ai/sdk";
import { and, count, eq } from "drizzle-orm";
import { FIELDS } from "@accent-quest/core/bank";
import { CONTENT_MODEL } from "../src/server/claude";
import { generatePool, POOL_JSON_SCHEMA, poolPrompt, poolRows, SOUND_DESCRIPTIONS } from "../src/server/content";
import { getDb, schema } from "../src/server/db";

try {
  process.loadEnvFile(".env.local");
} catch {
  // Rely on the shell environment.
}

const PER_POOL = 12;
/** Pools with at least this many sentences are left alone. */
const FULL = 20;
const dry = process.argv.includes("--dry");

async function main() {
  const db = getDb();
  const fields = [...FIELDS.map((f) => f.id), "general"];
  const targets = [...Object.keys(SOUND_DESCRIPTIONS), "intonation"];
  const todo: { field: string; target: string }[] = [];
  for (const field of fields) {
    for (const target of targets) {
      const [{ n }] = await db
        .select({ n: count() })
        .from(schema.contentItems)
        .where(and(eq(schema.contentItems.field, field), eq(schema.contentItems.targetId, target)));
      if (n < FULL) todo.push({ field, target });
    }
  }
  console.log(`${todo.length} of ${fields.length * targets.length} pools need sentences.`);
  if (dry || !todo.length) return;

  const client = new Anthropic();
  let batch;
  try {
    batch = await client.messages.batches.create({
    requests: todo.map(({ field, target }) => {
      const prompt = poolPrompt(field, target, PER_POOL);
      return {
        custom_id: `${field}__${target}`,
        params: {
          model: CONTENT_MODEL,
          max_tokens: 4000,
          system: prompt.system,
          messages: [{ role: "user", content: prompt.user }],
          output_config: {
            effort: "low",
            format: { type: "json_schema", schema: target === "intonation" ? POOL_JSON_SCHEMA.intonation : POOL_JSON_SCHEMA.phrase },
          },
        },
      };
    }),
    });
  } catch (err) {
    if (!(err instanceof Anthropic.BadRequestError)) throw err;
    console.log(`Batches aren't available for this account (${err.message.slice(0, 120)}). Generating live instead, at the normal price.`);
    return live(todo);
  }
  console.log(`Batch ${batch.id} submitted.`);

  let status = batch;
  while (status.processing_status !== "ended") {
    await new Promise((r) => setTimeout(r, 30_000));
    status = await client.messages.batches.retrieve(batch.id);
    const c = status.request_counts;
    console.log(`  ${status.processing_status}: ${c.succeeded} done, ${c.processing} processing, ${c.errored} errored`);
  }

  let saved = 0;
  let failed = 0;
  // Results arrive in any order: match them by custom_id.
  for await (const item of await client.messages.batches.results(batch.id)) {
    const [field, target] = item.custom_id.split("__");
    if (item.result.type !== "succeeded" || item.result.message.stop_reason === "refusal") {
      failed++;
      continue;
    }
    const text = item.result.message.content.find((b) => b.type === "text");
    let raw: unknown = null;
    try {
      raw = text && text.type === "text" ? JSON.parse(text.text) : null;
    } catch {
      raw = null;
    }
    const rows = poolRows(field, target, raw);
    if (rows.length) {
      await db.insert(schema.contentItems).values(rows).onConflictDoNothing({ target: schema.contentItems.text });
      saved += rows.length;
    }
  }
  console.log(`Saved ${saved} verified sentences. ${failed ? `${failed} pools failed (retry later).` : ""}`);
}

/** Live fallback: 4 pools at a time, each verified and saved as it arrives. */
async function live(todo: { field: string; target: string }[]) {
  const db = getDb();
  let saved = 0;
  let failed = 0;
  const queue = [...todo];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        try {
          const rows = poolRows(job.field, job.target, await generatePool(job.field, job.target, PER_POOL));
          if (rows.length) {
            await db.insert(schema.contentItems).values(rows).onConflictDoNothing({ target: schema.contentItems.text });
            saved += rows.length;
          }
          process.stdout.write(".");
        } catch (e) {
          failed++;
          console.log(`\n  ${job.field} / ${job.target} failed: ${(e as Error).message.slice(0, 100)}`);
        }
      }
    }),
  );
  console.log(`\nSaved ${saved} verified sentences. ${failed ? `${failed} pools failed (run again to retry).` : ""}`);
}

main().catch((err) => {
  console.error("Pool build failed:", err.message);
  process.exit(1);
});
