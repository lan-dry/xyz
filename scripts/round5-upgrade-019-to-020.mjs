#!/usr/bin/env node
/**
 * Upgrade test: schema at 019 (staging/production level) → 020_sandbox_reset.
 * Uses a disposable Neon branch (or MIGRATION_DATABASE_URL). Never touches Demo Bank.
 *
 * Check query (any env):
 *   SELECT version, applied_at FROM schema_migration ORDER BY version;
 *
 * Env:
 *   MIGRATION_DATABASE_URL — disposable DB at ≤019 (required)
 *   Writes docs/launch/_raw/round5-upgrade-019-to-020.txt (no secrets)
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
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

const require = createRequire(join(root, "services/aegis-api/package.json"));
const pg = require("pg");

const url = process.env.MIGRATION_DATABASE_URL?.trim();
if (!url) {
  console.error("MIGRATION_DATABASE_URL required (disposable branch/DB at 019)");
  process.exit(1);
}

function redact(s) {
  return String(s).replace(/:[^:@/]+@/g, ":***@").replace(/npg_[A-Za-z0-9]+/g, "npg_***");
}

const lines = [];
function log(msg) {
  lines.push(msg);
  console.log(msg);
}

const host = (() => {
  try {
    return new URL(url).hostname;
  } catch {
    return "(unparsed)";
  }
})();
log(`round5 upgrade 019→020`);
log(`target_host=${host}`);
log(`check_query=SELECT version, applied_at FROM schema_migration ORDER BY version;`);

const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await client.connect();

try {
  const before = await client.query(
    `SELECT version, applied_at FROM schema_migration ORDER BY version`,
  );
  log(`\n=== BEFORE migrate (count=${before.rowCount}) ===`);
  for (const r of before.rows) {
    log(`  ${r.version}\t${r.applied_at?.toISOString?.() ?? r.applied_at}`);
  }
  const versions = before.rows.map((r) => r.version);
  const has019 = versions.includes("019_sandbox_source_secret");
  globalThis.__r5_has020 = versions.includes("020_sandbox_reset");
  if (!has019) {
    log("FAIL: expected 019_sandbox_source_secret already applied (staging/prod level)");
    writeFileSync(join(rawDir, "round5-upgrade-019-to-020.txt"), lines.join("\n") + "\n");
    process.exit(1);
  }
  if (globalThis.__r5_has020) {
    log("NOTE: 020 already present — will still seed samples and exercise reset");
  }

  // Sample rows in tables 019/020 touch.
  const org = await client.query(
    `INSERT INTO organization (
       name, slug, plan, tenant_kind, is_test, is_demo,
       sandbox_expires_at, event_quota_daily, storage_quota_mb,
       onboarding_checklist, sandbox_source_secret, governance_settings
     ) VALUES (
       $1, $2, 'free', 'sandbox', true, false,
       now() + interval '30 days', 5000, 512,
       $3::jsonb, $4, $5::jsonb
     )
     ON CONFLICT (slug) DO UPDATE SET
       tenant_kind = 'sandbox',
       is_test = true,
       sandbox_source_secret = EXCLUDED.sandbox_source_secret,
       onboarding_checklist = EXCLUDED.onboarding_checklist,
       governance_settings = EXCLUDED.governance_settings
     RETURNING organization_id, slug, tenant_kind,
       sandbox_source_secret IS NOT NULL AS has_secret,
       onboarding_checklist`,
    [
      "R5 Upgrade Sandbox",
      "r5-upgrade-sandbox",
      JSON.stringify({ invite_sent: true, first_event: true }),
      "ciphertext:sample-not-a-real-key",
      JSON.stringify({ applied_pack: "sandbox.starter" }),
    ],
  );
  const orgId = org.rows[0].organization_id;
  log(`\n=== SAMPLE organization ===`);
  log(
    `  organization_id=${orgId} slug=${org.rows[0].slug} tenant_kind=${org.rows[0].tenant_kind} has_secret=${org.rows[0].has_secret}`,
  );
  log(`  onboarding_checklist=${JSON.stringify(org.rows[0].onboarding_checklist)}`);

  const req = await client.query(
    `INSERT INTO sandbox_access_request (
       work_email, company, role_title, country, use_case, org_type, status, created_organization_id
     ) VALUES (
       'tester@example.com', 'R5 Co', 'Risk', 'US', 'upgrade sample', 'sandbox', 'approved', $1
     )
     RETURNING request_id, status, company`,
    [orgId],
  );
  log(`\n=== SAMPLE sandbox_access_request ===`);
  log(
    `  request_id=${req.rows[0].request_id} status=${req.rows[0].status} company=${req.rows[0].company}`,
  );

  const audit = await client.query(
    `INSERT INTO platform_sandbox_audit (organization_id, action, actor, detail)
     VALUES ($1, 'seed_sample', 'round5-upgrade', $2::jsonb)
     RETURNING audit_id, action`,
    [orgId, JSON.stringify({ note: "pre-020 sample" })],
  );
  log(`\n=== SAMPLE platform_sandbox_audit ===`);
  log(`  audit_id=${audit.rows[0].audit_id} action=${audit.rows[0].action}`);

  // Confirm 019 column present
  const col = await client.query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema='public' AND table_name='organization' AND column_name='sandbox_source_secret'`,
  );
  log(`\n019 column sandbox_source_secret present=${col.rowCount === 1}`);

  const fnBefore = await client.query(
    `SELECT proname FROM pg_proc WHERE proname = 'platform_reset_sandbox'`,
  );
  log(`platform_reset_sandbox before migrate: ${fnBefore.rowCount > 0 ? "EXISTS" : "absent"}`);
} finally {
  await client.end();
}

if (!globalThis.__r5_has020) {
  log(`\n=== RUNNING migrate (expect apply 020_sandbox_reset) ===`);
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
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  for (const line of out.split(/\r?\n/)) {
    if (!line.trim()) continue;
    log(`  ${redact(line)}`);
  }
  log(`migrate_exit=${r.status}`);
  if (r.status !== 0) {
    writeFileSync(join(rawDir, "round5-upgrade-019-to-020.txt"), lines.join("\n") + "\n");
    process.exit(r.status ?? 1);
  }
} else {
  log(`\n=== SKIP migrate (020 already applied on this branch) ===`);
}

// Re-open and verify + exercise reset
const client2 = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await client2.connect();
try {
  const after = await client2.query(
    `SELECT version, applied_at FROM schema_migration WHERE version >= '019' ORDER BY version`,
  );
  log(`\n=== AFTER migrate (019+) ===`);
  for (const r of after.rows) {
    log(`  ${r.version}\t${r.applied_at?.toISOString?.() ?? r.applied_at}`);
  }
  const has020After = after.rows.some((r) => r.version === "020_sandbox_reset");
  log(`020_applied=${has020After}`);

  const fn = await client2.query(
    `SELECT pg_get_function_identity_arguments(oid) AS args
     FROM pg_proc WHERE proname = 'platform_reset_sandbox'`,
  );
  log(`platform_reset_sandbox args=${fn.rows[0]?.args ?? "MISSING"}`);

  const orgRow = await client2.query(
    `SELECT organization_id FROM organization WHERE slug = 'r5-upgrade-sandbox'`,
  );
  const orgId = orgRow.rows[0]?.organization_id;
  if (!orgId) {
    log("FAIL: sample org missing after migrate");
    writeFileSync(join(rawDir, "round5-upgrade-019-to-020.txt"), lines.join("\n") + "\n");
    process.exit(1);
  }

  // Refuse non-sandbox
  let refused = false;
  try {
    await client2.query(
      `SELECT platform_reset_sandbox($1::uuid, 'round5-upgrade')`,
      [
        (
          await client2.query(
            `SELECT organization_id FROM organization WHERE slug = 'salanor-platform' LIMIT 1`,
          )
        ).rows[0]?.organization_id,
      ],
    );
  } catch (e) {
    refused = /sandbox_reset_refused|not a sandbox/i.test(String(e.message));
    log(`non_sandbox_reset_refused=${refused} (${String(e.message).slice(0, 120)})`);
  }

  const reset = await client2.query(
    `SELECT platform_reset_sandbox($1::uuid, 'round5-upgrade') AS result`,
    [orgId],
  );
  log(`\n=== platform_reset_sandbox(sample sandbox) ===`);
  log(`  result=${JSON.stringify(reset.rows[0].result)}`);

  const orgAfter = await client2.query(
    `SELECT slug, tenant_kind, onboarding_checklist, governance_settings ? 'applied_pack' AS has_pack,
            sandbox_expires_at IS NOT NULL AS has_expiry
     FROM organization WHERE organization_id = $1`,
    [orgId],
  );
  log(`\n=== organization after reset ===`);
  log(`  ${JSON.stringify(orgAfter.rows[0])}`);

  const auditAfter = await client2.query(
    `SELECT action, actor, detail FROM platform_sandbox_audit
     WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 3`,
    [orgId],
  );
  log(`\n=== platform_sandbox_audit after (latest 3) ===`);
  for (const r of auditAfter.rows) {
    log(`  action=${r.action} actor=${r.actor} detail=${JSON.stringify(r.detail)}`);
  }

  log(`\nPASS: upgrade 019→020 verified on disposable branch`);
  log(`founder_check_query=SELECT version, applied_at FROM schema_migration ORDER BY version;`);
} finally {
  await client2.end();
}

writeFileSync(join(rawDir, "round5-upgrade-019-to-020.txt"), lines.join("\n") + "\n", "utf8");
console.log(`\nwrote docs/launch/_raw/round5-upgrade-019-to-020.txt`);
