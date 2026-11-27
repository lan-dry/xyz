#!/usr/bin/env node
/**
 * Create empty + demo-copy DBs via `pg`, migrate both, write logs.
 * Prefer TEMP/TMP on D: if C: is full.
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(root, "services/aegis-api/package.json"));
const pg = require("pg");

const rawDir = join(root, "docs/launch/_raw");
mkdirSync(rawDir, { recursive: true });
mkdirSync(join(root, "tmp"), { recursive: true });
process.env.TEMP = join(root, "tmp");
process.env.TMP = join(root, "tmp");

if (existsSync(join(root, ".env"))) {
  let text = readFileSync(join(root, ".env"), "utf8");
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq < 1) continue;
    const k = t.slice(0, eq).trim();
    if (!process.env[k]) process.env[k] = t.slice(eq + 1).trim();
  }
}

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL required");
  process.exit(1);
}

const base = new URL(process.env.DATABASE_URL);
const srcDb = decodeURIComponent(base.pathname.replace(/^\//, "")) || "aegis";
const emptyName = "aegis_migrate_empty";
const demoCopy = "aegis_migrate_demo_copy";

const adminUrl = new URL(process.env.DATABASE_URL);
adminUrl.pathname = "/postgres";

async function setupDbs() {
  const client = new pg.Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    await client.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
       WHERE datname = ANY($1::text[]) AND pid <> pg_backend_pid()`,
      [[emptyName, demoCopy, srcDb]],
    );
    await client.query(`DROP DATABASE IF EXISTS ${emptyName}`);
    await client.query(`CREATE DATABASE ${emptyName}`);
    await client.query(`DROP DATABASE IF EXISTS ${demoCopy}`);
    await client.query(`CREATE DATABASE ${demoCopy} TEMPLATE ${srcDb}`);
    console.log(`created ${emptyName} (empty) and ${demoCopy} TEMPLATE ${srcDb}`);
  } finally {
    await client.end();
  }
}

function migrate(url, label, outFile) {
  console.log(`Migrating ${label}…`);
  const r = spawnSync(
    "pnpm",
    ["--filter", "aegis-api", "exec", "tsx", "src/db/migrate-cli.ts"],
    {
      cwd: root,
      encoding: "utf8",
      shell: true,
      env: {
        ...process.env,
        DATABASE_URL: url,
        MIGRATION_DATABASE_URL: url,
        TEMP: process.env.TEMP,
        TMP: process.env.TMP,
      },
    },
  );
  const text = `status=${r.status}\n${r.stdout ?? ""}\n${r.stderr ?? ""}`;
  writeFileSync(join(rawDir, outFile), text, "utf8");
  if (r.status !== 0) {
    console.error(`migrate ${label} failed`, r.status);
    process.exit(r.status ?? 1);
  }
  console.log(`OK ${label} → ${outFile}`);
}

await setupDbs();
const emptyUrl = new URL(process.env.DATABASE_URL);
emptyUrl.pathname = `/${emptyName}`;
const demoUrl = new URL(process.env.DATABASE_URL);
demoUrl.pathname = `/${demoCopy}`;
migrate(emptyUrl.toString(), "empty", "round5-stage-c-migrate-empty.txt");
migrate(demoUrl.toString(), "demo-copy", "round5-stage-c-migrate-demo-copy.txt");
console.log("done");
