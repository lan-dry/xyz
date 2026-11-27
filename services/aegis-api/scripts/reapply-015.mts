import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const url = process.env.MIGRATION_DATABASE_URL?.trim();
if (!url) {
  console.error("MIGRATION_DATABASE_URL required");
  process.exit(1);
}
const here = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(here, "../migrations/015_demo_tenant_ops.sql"), "utf8");
const client = new pg.Client({ connectionString: url });
await client.connect();
await client.query(sql);
const check = await client.query(
  `SELECT pg_get_functiondef(oid) AS def
   FROM pg_proc WHERE proname = 'platform_record_demo_tenant_action' LIMIT 1`,
);
const def = check.rows[0]?.def ?? "";
console.log("has_return_refused", /refused.*true/i.test(def) || /'refused'/i.test(def));
console.log("still_raises_after_insert", /INSERT[\s\S]*RAISE EXCEPTION 'tenant_wipe_refused/i.test(def));
await client.end();
