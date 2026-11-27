#!/usr/bin/env node
/**
 * pnpm demo:fresh
 *
 * Gives Demo Bank (slug demo-bank) a clean slate:
 *   1. wipe        pilot:wipe-tenant --slug demo-bank --confirm demo-bank
 *   2. re-provision pilot:provision-demo-tenant
 *   3. re-seed     pilot:seed-history
 *
 * DEMO_BANK_INGEST_KEY is optional. When set, that exact secret is re-stored (same key across
 * refreshes). When unset, a new key is generated once for this run, printed at the end, and used
 * for provision + seed.
 *
 * Needs, in your shell (never in the repo, never printed except the one-time generated key):
 *   AEGIS_ALLOW_TENANT_WIPE=1     explicit operator opt-in for this run (an .env file cannot supply it)
 *   MIGRATION_DATABASE_URL        schema OWNER connection (wipe is owner-only).
 *                                 If unset, falls back to DATABASE_URL with a loud warning —
 *                                 wipe and API must hit the same database or wipe will no-op
 *                                 while provision reuses the existing org.
 *   PLATFORM_BOOTSTRAP_SECRET     authorises tenant provisioning on the ID service
 * and the uncommitted .demo-tenant-emails.local.json (organization.slug must be demo-bank).
 *
 * Flags:
 *   --dry-run   only print what a wipe would remove (row counts); change nothing
 *
 * Production image (Railway): node /app/tools/demo/dist/demo-fresh.mjs
 * Local: pnpm demo:fresh   or   node tools/demo/demo-fresh.mjs
 */
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const runningFromDist = existsSync(join(here, "wipe-tenant.mjs"));
const toolDir = runningFromDist ? here : join(here, "dist");
const sourceDir = runningFromDist ? resolve(here, "..") : here;

function findRepoRoot() {
  let dir = here;
  for (let i = 0; i < 8; i++) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = resolve(dir, "..");
    if (parent === dir) break;
    dir = parent;
  }
  return resolve(here, runningFromDist ? "../.." : "../..");
}

const root = findRepoRoot();
const SLUG = "demo-bank";
const ALLOW_ENV = "AEGIS_ALLOW_TENANT_WIPE";
const argv = new Set(process.argv.slice(2));
const dryRun = argv.has("--dry-run");

function die(message) {
  console.error(`\n  demo:fresh: ${message}\n`);
  process.exit(1);
}

function generateIngestKey() {
  return `aegis_${randomBytes(24).toString("hex")}`;
}

function dbIdentity(url) {
  try {
    const u = new URL(url);
    return {
      host: u.hostname,
      port: u.port || "5432",
      database: decodeURIComponent(u.pathname.replace(/^\//, "")) || "(default)",
    };
  } catch {
    return null;
  }
}

// Fill unset variables from .env, but an .env file can never authorise a wipe.
const allowBefore = process.env[ALLOW_ENV];
for (const name of [".env.local", ".env"]) {
  const path = join(root, name);
  if (!existsSync(path)) continue;
  let text = readFileSync(path, "utf8");
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq === -1) continue;
    const key = t.slice(0, eq).trim();
    if (!process.env[key]) process.env[key] = t.slice(eq + 1).trim();
  }
}
if (allowBefore === undefined) delete process.env[ALLOW_ENV];

// Wipe must use the same database the API uses. Prefer explicit owner URL; else DATABASE_URL.
if (!process.env.MIGRATION_DATABASE_URL?.trim()) {
  if (process.env.DATABASE_URL?.trim()) {
    process.env.MIGRATION_DATABASE_URL = process.env.DATABASE_URL.trim();
    console.warn(
      "\n  demo:fresh: MIGRATION_DATABASE_URL unset — using DATABASE_URL for wipe.\n" +
        "  If wipe and the API ever point at different databases, you get\n" +
        "  “Nothing to wipe” while the org still exists on the API.\n",
    );
  }
}

const missing = [];
if (!dryRun && process.env[ALLOW_ENV]?.trim() !== "1") missing.push(`${ALLOW_ENV}=1 (explicit opt-in)`);
if (!process.env.MIGRATION_DATABASE_URL?.trim()) missing.push("MIGRATION_DATABASE_URL (owner role)");
if (!dryRun) {
  if (!process.env.PLATFORM_BOOTSTRAP_SECRET?.trim()) missing.push("PLATFORM_BOOTSTRAP_SECRET");
}
if (missing.length) die(`missing in your environment: ${missing.join(", ")}. Nothing was changed.`);

const wipeId = dbIdentity(process.env.MIGRATION_DATABASE_URL);
const apiId = process.env.DATABASE_URL?.trim()
  ? dbIdentity(process.env.DATABASE_URL)
  : null;
if (wipeId && apiId) {
  if (
    wipeId.host !== apiId.host ||
    wipeId.port !== apiId.port ||
    wipeId.database !== apiId.database
  ) {
    console.warn(
      `\n  demo:fresh: WARNING — wipe DB (${wipeId.host}:${wipeId.port}/${wipeId.database}) ` +
        `≠ API DB (${apiId.host}:${apiId.port}/${apiId.database}).\n` +
        `  Align MIGRATION_DATABASE_URL with DATABASE_URL or wipe will miss Demo Bank.\n`,
    );
  }
}

let generatedKey = false;
let stableKey = process.env.DEMO_BANK_INGEST_KEY?.trim() || "";
if (!dryRun) {
  if (stableKey && (stableKey.length < 32 || /\s/.test(stableKey))) {
    die("DEMO_BANK_INGEST_KEY must be at least 32 characters with no whitespace.");
  }
  if (!stableKey) {
    stableKey = generateIngestKey();
    process.env.DEMO_BANK_INGEST_KEY = stableKey;
    generatedKey = true;
  }
}

if (!dryRun) {
  const tenantPath = resolve(
    process.env.DEMO_TENANT_FILE?.trim() || join(root, ".demo-tenant-emails.local.json"),
  );
  if (!existsSync(tenantPath)) {
    die(`missing ${tenantPath} (copy .demo-tenant-emails.local.example.json). Nothing was changed.`);
  }
  try {
    let raw = readFileSync(tenantPath, "utf8");
    if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
    const slug = JSON.parse(raw)?.organization?.slug?.trim() || SLUG;
    if (slug !== SLUG) {
      die(`${tenantPath} has organization.slug "${slug}"; demo:fresh only resets "${SLUG}". Nothing was changed.`);
    }
  } catch (err) {
    if (err instanceof SyntaxError) die(`${tenantPath} is not valid JSON. Nothing was changed.`);
    throw err;
  }
}

const require = createRequire(join(root, "services/aegis-api/package.json"));
const pg = require("pg");

async function lookupOrgId(connectionString, label) {
  if (!connectionString?.trim()) return null;
  const client = new pg.Client({ connectionString });
  try {
    await client.connect();
    const r = await client.query(
      `SELECT organization_id::text AS id FROM organization WHERE slug = $1`,
      [SLUG],
    );
    return r.rows[0]?.id ?? null;
  } catch (err) {
    console.warn(
      `  demo:fresh: could not read org id via ${label}: ${err instanceof Error ? err.message : err}`,
    );
    return null;
  } finally {
    await client.end().catch(() => undefined);
  }
}

function runTool(label, baseName, args = [], env = {}) {
  console.log(`\n=== ${label} ===`);
  const compiled = join(toolDir, `${baseName}.mjs`);
  const source = join(sourceDir, `${baseName}.mts`);
  /** @type {string[]} */
  let cmd;
  if (existsSync(compiled)) {
    cmd = ["node", compiled, ...args];
  } else if (existsSync(source)) {
    cmd = ["pnpm", "--filter", "@salanor/demo-tools", "exec", "tsx", `${baseName}.mts`, ...args];
  } else {
    die(`Neither ${compiled} nor ${source} found. Run: pnpm --filter @salanor/demo-tools build`);
  }
  const res = spawnSync(cmd[0], cmd.slice(1), {
    cwd: root,
    stdio: "inherit",
    shell: true,
    env: { ...process.env, ...env },
  });
  if (res.status !== 0) die(`${label} failed (exit ${res.status}). Stopped; later steps were not run.`);
}

console.log(`demo:fresh for "${SLUG}"${dryRun ? " (DRY RUN)" : ""}`);

if (dryRun) {
  runTool("1/1 dry run: what a wipe would remove", "wipe-tenant", ["--slug", SLUG]);
  console.log("\nDry run only. Nothing was changed.\n");
  process.exit(0);
}

const orgIdBeforeWipe = await lookupOrgId(
  process.env.MIGRATION_DATABASE_URL,
  "MIGRATION_DATABASE_URL",
);
const orgIdOnApiDb = await lookupOrgId(process.env.DATABASE_URL, "DATABASE_URL");
console.log(
  `  before wipe: owner_db_org=${orgIdBeforeWipe ?? "(none)"} api_db_org=${orgIdOnApiDb ?? "(none)"}`,
);

if (!orgIdBeforeWipe && orgIdOnApiDb) {
  die(
    `Demo Bank exists on DATABASE_URL (${orgIdOnApiDb}) but not on MIGRATION_DATABASE_URL. ` +
      `Wipe would no-op and provision would reuse the old org (“already decided” seed rows). ` +
      `Point MIGRATION_DATABASE_URL at the same database as DATABASE_URL. Nothing was changed.`,
  );
}

if (orgIdBeforeWipe) {
  // Real wipe (no --allow-missing): must delete the row we just saw.
  runTool("1/3 wipe Demo Bank", "wipe-tenant", ["--slug", SLUG, "--confirm", SLUG]);
  const orgIdAfterWipe = await lookupOrgId(
    process.env.MIGRATION_DATABASE_URL,
    "MIGRATION_DATABASE_URL",
  );
  if (orgIdAfterWipe) {
    die(
      `Wipe reported success but organization slug "${SLUG}" still exists (${orgIdAfterWipe}). Stopped.`,
    );
  }
  console.log(`  after wipe: org gone on owner DB (was ${orgIdBeforeWipe})`);
} else {
  console.log(
    `\n=== 1/3 wipe Demo Bank ===\nNothing to wipe: no organisation with slug ${SLUG} on owner DB (first provision).`,
  );
}

runTool("2/3 re-provision Demo Bank", "provision-demo-tenant", ["--force-pack"]);
runTool("3/3 re-seed history", "seed-history", [], {
  AEGIS_INGEST_KEY: process.env.DEMO_BANK_INGEST_KEY,
});

const orgIdAfterProvision = await lookupOrgId(
  process.env.MIGRATION_DATABASE_URL,
  "MIGRATION_DATABASE_URL",
);

/** Always rewrite the loopback tenant file so ingest key + personas match this run. */
function rewriteLocalStackTenant(orgId) {
  const emailsPath = resolve(
    process.env.DEMO_TENANT_FILE?.trim() || join(root, ".demo-tenant-emails.local.json"),
  );
  let emails = {};
  if (existsSync(emailsPath)) {
    let raw = readFileSync(emailsPath, "utf8");
    if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
    emails = JSON.parse(raw);
  }
  const apiBase =
    process.env.AEGIS_API_BASE?.trim() ||
    process.env.AEGIS_API_URL?.trim() ||
    "http://127.0.0.1:8088";
  const idBase =
    process.env.AEGIS_ID_BASE?.trim() ||
    process.env.ID_BASE_URL?.trim() ||
    "http://127.0.0.1:8091";
  const consoleOrigin =
    process.env.AEGIS_CONSOLE_ORIGIN?.trim() ||
    process.env.CONSOLE_ORIGIN?.trim() ||
    "http://127.0.0.1:3000";
  const personas =
    emails.personas && typeof emails.personas === "object"
      ? emails.personas
      : {
          admin: {
            email: "admin@demo.test",
            display_name: "Theogene Rugamba",
            password: process.env.DEMO_ADMIN_PASSWORD || "DemoPass123!",
          },
          officer: {
            email: "officer@demo.test",
            display_name: "Patience Ingabire",
            password: process.env.DEMO_ADMIN_PASSWORD || "DemoPass123!",
          },
          manager: {
            email: "manager@demo.test",
            display_name: "Jean Mutabazi",
            password: process.env.DEMO_ADMIN_PASSWORD || "DemoPass123!",
          },
          head: {
            email: "head@demo.test",
            display_name: "Olivier Kayitesi",
            password: process.env.DEMO_ADMIN_PASSWORD || "DemoPass123!",
          },
        };
  let orgMarker = null;
  const markerPath = join(root, ".demo-tenant-org.local.json");
  if (existsSync(markerPath)) {
    try {
      orgMarker = JSON.parse(readFileSync(markerPath, "utf8"));
    } catch {
      orgMarker = null;
    }
  }
  const resolvedOrgId =
    orgId ||
    (orgMarker && orgMarker.organization_id) ||
    emails.organization_id ||
    emails.organization?.id ||
    null;
  const out = {
    api_base: apiBase.replace(/\/+$/, ""),
    id_base: idBase.replace(/\/+$/, ""),
    console_origin: consoleOrigin.replace(/\/+$/, ""),
    organization: { name: "Demo Bank", slug: SLUG },
    ...(resolvedOrgId ? { organization_id: resolvedOrgId } : {}),
    personas,
    ingest_key: stableKey,
    rewritten_at: new Date().toISOString(),
    rewritten_by: "demo:fresh",
  };
  const path = join(root, ".demo-tenant-local-stack.local.json");
  writeFileSync(path, `${JSON.stringify(out, null, 2)}\n`, { mode: 0o600 });
  try {
    chmodSync(path, 0o600);
  } catch {
    /* windows */
  }
  console.log(`\n  Rewrote ${path} (ingest_key + personas for this run).`);
  return path;
}

rewriteLocalStackTenant(orgIdAfterProvision);

if (generatedKey) {
  console.log(
    [
      "",
      "  ============================================================",
      "  INGEST KEY (generated for this fresh run; shown once).",
      "  Save it as DEMO_BANK_INGEST_KEY if you want the same key next time:",
      "",
      `    DEMO_BANK_INGEST_KEY=${stableKey}`,
      "  ============================================================",
    ].join("\n"),
  );
}

const wiped = Boolean(orgIdBeforeWipe);
const newId = orgIdAfterProvision;
const changed = wiped && newId && orgIdBeforeWipe !== newId;
console.log(
  [
    "",
    `demo:fresh complete.`,
    wiped
      ? `  wiped org id:  ${orgIdBeforeWipe}`
      : `  wipe: no prior Demo Bank row on owner DB`,
    newId ? `  new org id:    ${newId}` : `  new org id:    (unknown — check provision output)`,
    changed
      ? `  organisation id changed (expected after a real wipe).`
      : wiped
        ? `  WARNING: organisation id did not change — investigate wipe/provision.`
        : `  first provision on this database (no prior wipe target).`,
    generatedKey
      ? `  a new ingest key was printed above.`
      : `  the ingest key is unchanged (DEMO_BANK_INGEST_KEY).`,
    `Local stack tenant file rewritten. Point bank-simulator at its ingest_key / org id.`,
    "",
  ].join("\n"),
);
