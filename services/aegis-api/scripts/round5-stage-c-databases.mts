/**
 * Round 5 stage C: recreate migrate test databases via pg (maintenance DB).
 */
import pg from "pg";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../../..");
const envPath = resolve(root, ".env");
if (existsSync(envPath)) {
  let text = readFileSync(envPath, "utf8");
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    process.env[key] = trimmed.slice(eq + 1).trim();
  }
}

const sourceUrl = process.env.DATABASE_URL?.trim();
if (!sourceUrl) {
  console.error("DATABASE_URL required");
  process.exit(1);
}

const u = new URL(sourceUrl);
const admin = new URL(sourceUrl);
admin.pathname = "/postgres";
const srcDb = decodeURIComponent(u.pathname.replace(/^\//, "") || "aegis");
const EMPTY = "aegis_migrate_empty";
const DEMO = "aegis_migrate_demo_copy";

console.log("source_db", srcDb);
console.log("host", u.hostname, "port", u.port || "5432");

async function terminate(c: pg.Client, ...datnames: string[]) {
  for (const d of datnames) {
    await c
      .query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [d],
      )
      .catch(() => undefined);
  }
}

async function recreate(name: string, template: string | null) {
  const c = new pg.Client({ connectionString: admin.toString() });
  await c.connect();
  const victims = template ? [name, template] : [name];
  await terminate(c, ...victims);
  await c.query(`DROP DATABASE IF EXISTS "${name}"`);
  if (template) {
    await c.query(`CREATE DATABASE "${name}" TEMPLATE "${template}"`);
    console.log(`created ${name} TEMPLATE ${template}`);
  } else {
    await c.query(`CREATE DATABASE "${name}"`);
    console.log(`created ${name} (empty)`);
  }
  await c.end();
}

await recreate(EMPTY, null);
await recreate(DEMO, srcDb);
console.log("db_setup_ok");