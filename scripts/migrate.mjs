// Creates Better Auth's tables, then applies lib/schema.sql.
//
// Database: DATABASE_URL from the environment, else .env.development.local
// (the local dev database), else .env.local. To migrate production, pass it
// explicitly:  DATABASE_URL="<neon non-pooling url>" npm run migrate
import { readFileSync, existsSync } from "node:fs";
import pg from "pg";
import { getMigrations } from "better-auth/db/migration";

function loadEnv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let val = m[2];
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(m[1] in process.env)) process.env[m[1]] = val;
  }
}

loadEnv(new URL("../.env.development.local", import.meta.url).pathname);
loadEnv(new URL("../.env.local", import.meta.url).pathname);

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

const isLocal =
  connectionString.includes("localhost") ||
  connectionString.includes("127.0.0.1") ||
  connectionString.includes("@/");
const ssl = isLocal ? false : { rejectUnauthorized: false };
console.log(`Migrating ${isLocal ? "LOCAL" : "REMOTE"} database…`);

const pool = new pg.Pool({ connectionString, ssl, max: 1 });
try {
  const { toBeCreated, toBeAdded, runMigrations } = await getMigrations({
    database: pool,
  });
  if (toBeCreated.length || toBeAdded.length) {
    await runMigrations();
    console.log(
      "Auth tables:",
      toBeCreated.map((t) => t.table).join(", ") || "(columns added)",
    );
  }
  const sql = readFileSync(new URL("../lib/schema.sql", import.meta.url).pathname, "utf8");
  await pool.query(sql);
  console.log("Migration applied successfully.");
} catch (err) {
  console.error("Migration failed:", err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
