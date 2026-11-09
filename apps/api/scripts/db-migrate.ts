/*
 * Applies pending SQL migrations from ./drizzle to the database.
 *
 *   npm run db:generate   # after editing src/server/db/schema.ts
 *   npm run db:migrate
 *
 * Reads NEON_DATABASE_URL (or DATABASE_URL) from .env.local.
 */
import { migrate } from "drizzle-orm/neon-http/migrator";
import { getDb } from "../src/server/db";

try {
  process.loadEnvFile(".env.local");
} catch {
  // Rely on the shell environment.
}

migrate(getDb(), { migrationsFolder: "./drizzle" })
  .then(() => console.log("Database is up to date."))
  .catch((err) => {
    console.error("Migration failed:", err.message);
    process.exit(1);
  });
