#!/usr/bin/env node
/**
 * Create empty + demo-copy databases on the local cluster, migrate both, save logs.
 * Uses DATABASE_URL. Does not print passwords.
 */
import { spawnSync } from "node:child_process";
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const rawDir = join(root, "docs/launch/_raw");
mkdirSync(rawDir, { recursive: true });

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
const admin = new URL(process.env.DATABASE_URL);
admin.pathname = "/postgres";
const srcDb = decodeURIComponent(base.pathname.replace(/^\//, "")) || "aegis";
const emptyName = "aegis_migrate_empty";
const demoCopy = "aegis_migrate_demo_copy";

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, {
    encoding: "utf8",
    env: process.env,
    cwd: root,
    // Avoid shell:true for psql — cmd.exe treats `>` in SQL as redirect.
    shell: opts.shell === true,
    ...opts,
  });
  return r;
}

function psql(url, sql) {
  return spawnSync("psql", [url.toString(), "-v", "ON_ERROR_STOP=1", "-c", sql], {
    encoding: "utf8",
    env: process.env,
    cwd: root,
    shell: false,
  });
}

function mustOk(r, label) {
  if (r.status !== 0) {
    console.error(label, r.stderr || r.stdout);
    process.exit(r.status ?? 1);
  }
}

mustOk(
  psql(
    admin,
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ('${emptyName}','${demoCopy}') AND pid <> pg_backend_pid();`,
  ),
  "terminate",
);
mustOk(psql(admin, `DROP DATABASE IF EXISTS ${emptyName};`), "drop empty");
mustOk(psql(admin, `CREATE DATABASE ${emptyName};`), "create empty");
mustOk(
  psql(
    admin,
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${srcDb}' AND pid <> pg_backend_pid();`,
  ),
  "terminate src",
);
mustOk(psql(admin, `DROP DATABASE IF EXISTS ${demoCopy};`), "drop demo copy");
mustOk(
  psql(admin, `CREATE DATABASE ${demoCopy} TEMPLATE ${srcDb};`),
  "create demo copy",
);

const emptyUrl = new URL(process.env.DATABASE_URL);
emptyUrl.pathname = `/${emptyName}`;
const demoUrl = new URL(process.env.DATABASE_URL);
demoUrl.pathname = `/${demoCopy}`;

console.log(`Migrating empty DB ${emptyName}…`);
const emptyMig = run(
  "pnpm",
  ["--filter", "aegis-api", "exec", "tsx", "src/db/migrate-cli.ts"],
  {
    shell: true,
    env: {
      ...process.env,
      DATABASE_URL: emptyUrl.toString(),
      MIGRATION_DATABASE_URL: emptyUrl.toString(),
    },
  },
);
writeFileSync(
  join(rawDir, "round5-stage-c-migrate-empty.txt"),
  `status=${emptyMig.status}\n${emptyMig.stdout ?? ""}\n${emptyMig.stderr ?? ""}`,
  "utf8",
);
mustOk(emptyMig, "migrate empty");

console.log(`Migrating demo-copy DB ${demoCopy} (should skip applied)…`);
const demoMig = run(
  "pnpm",
  ["--filter", "aegis-api", "exec", "tsx", "src/db/migrate-cli.ts"],
  {
    shell: true,
    env: {
      ...process.env,
      DATABASE_URL: demoUrl.toString(),
      MIGRATION_DATABASE_URL: demoUrl.toString(),
    },
  },
);
writeFileSync(
  join(rawDir, "round5-stage-c-migrate-demo-copy.txt"),
  `status=${demoMig.status}\n${demoMig.stdout ?? ""}\n${demoMig.stderr ?? ""}`,
  "utf8",
);
mustOk(demoMig, "migrate demo copy");

console.log("OK — empty and demo-copy migration logs saved under docs/launch/_raw/");
