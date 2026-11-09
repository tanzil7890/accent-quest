import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema";

/*
 * Neon Postgres over HTTP: no connection pool to manage, works the same locally and on
 * serverless hosts. Multi-statement writes use db.batch(), which runs as one transaction.
 */

export type Db = NeonHttpDatabase<typeof schema>;

export function databaseUrl(): string | undefined {
  return (process.env.NEON_DATABASE_URL ?? process.env.DATABASE_URL)?.split(/\s+#/)[0].trim() || undefined;
}

let instance: Db | null = null;

/** Created on first use, so builds and pages that don't touch the database never need the URL. */
export function getDb(): Db {
  if (!instance) {
    const url = databaseUrl();
    if (!url) throw new Error("NEON_DATABASE_URL is not set");
    instance = drizzle({ client: neon(url), schema });
  }
  return instance;
}

export { schema };
