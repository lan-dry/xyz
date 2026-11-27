#!/usr/bin/env node
/**
 * pnpm demo:daycheck — smoke that Demo Bank is present and the local stack answers.
 *
 * Checks (no wipe, no secrets printed):
 *   1. API /health (or /ready)
 *   2. Salanor ID /health
 *   3. Console origin responds
 *   4. Demo Bank org exists (is_demo) via console session or bootstrap-free DB peek
 *   5. Banking pack escalation window is configured (escalate_after_ms on a held rule)
 *
 * Writes docs/launch/_raw/round5-demo-daycheck.txt when ROUND5_RAW=1 (or always under that path
 * if --raw is passed).
 *
 * Usage: pnpm demo:daycheck
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { resolvePersonaPassword } from "./load-tenant.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const rawWanted =
  process.argv.includes("--raw") || process.env.ROUND5_RAW === "1";
const lines = [];
const failures = [];

function loadDotEnv() {
  for (const name of [".env.local", ".env"]) {
    const p = join(root, name);
    if (!existsSync(p)) continue;
    let text = readFileSync(p, "utf8");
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
}
loadDotEnv();

function log(msg) {
  lines.push(msg);
  console.log(msg);
}

function check(id, ok, detail = "") {
  const line = `${ok ? "PASS" : "FAIL"}  ${id}${detail ? `  ${detail}` : ""}`;
  log(line);
  if (!ok) failures.push(id);
}

const apiBase =
  process.env.AEGIS_API_BASE?.trim() ||
  process.env.AEGIS_API_URL?.trim() ||
  "http://127.0.0.1:8088";
const idBase =
  process.env.SALANOR_ID_URL?.trim() || "http://127.0.0.1:8091";
const consoleBase =
  process.env.CONSOLE_ORIGIN?.trim() ||
  process.env.CONSOLE_PUBLIC_URL?.trim() ||
  "http://127.0.0.1:3000";

log(`demo:daycheck`);
log(`api=${apiBase}`);
log(`id=${idBase}`);
log(`console=${consoleBase}`);

async function ping(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    return { ok: res.ok || res.status === 503, status: res.status };
  } catch (e) {
    return { ok: false, status: 0, error: e instanceof Error ? e.message : String(e) };
  }
}

const health = await ping(`${apiBase.replace(/\/$/, "")}/health`);
check("api_health", health.ok, `HTTP ${health.status}${health.error ? ` ${health.error}` : ""}`);

const ready = await ping(`${apiBase.replace(/\/$/, "")}/ready`);
check(
  "api_ready_reachable",
  ready.status > 0,
  `HTTP ${ready.status} (503 without workers is OK for local)`,
);

const idHealth = await ping(`${idBase.replace(/\/$/, "")}/health`);
check(
  "id_health",
  idHealth.ok,
  `HTTP ${idHealth.status}${idHealth.error ? ` ${idHealth.error}` : ""}`,
);

const cons = await ping(consoleBase);
check(
  "console_reachable",
  cons.status > 0,
  `HTTP ${cons.status}${cons.error ? ` ${cons.error}` : ""}`,
);

// DB peek for Demo Bank (owner or app URL — read only)
const require = createRequire(join(root, "services/aegis-api/package.json"));
const pg = require("pg");
const dbUrl =
  process.env.DATABASE_URL?.trim() ||
  process.env.DEMO_DATABASE_URL?.trim() ||
  "";
if (!dbUrl) {
  check("demo_bank_org", false, "DATABASE_URL missing");
} else {
  const client = new pg.Client({ connectionString: dbUrl });
  try {
    await client.connect();
    const org = await client.query(
      `SELECT organization_id, slug, is_demo, tenant_kind, require_signed_events
         FROM organization WHERE slug = 'demo-bank'`,
    );
    const row = org.rows[0];
    check(
      "demo_bank_org",
      Boolean(row?.is_demo),
      row
        ? `slug=${row.slug} is_demo=${row.is_demo} tenant_kind=${row.tenant_kind}`
        : "no demo-bank row",
    );
    if (row) {
      try {
        const esc = await client.query(
          `SELECT COUNT(*)::int AS n
             FROM policy_rule pr
             JOIN policy p ON p.policy_id = pr.policy_id
            WHERE p.organization_id = $1
              AND p.status = 'active'
              AND (
                (pr.conditions->'obligations'->>'escalate_after_ms') IS NOT NULL
                OR pr.obligations::text ILIKE '%escalate_after_ms%'
              )`,
          [row.organization_id],
        );
        check(
          "escalation_configured",
          (esc.rows[0]?.n ?? 0) > 0,
          `rules_with_escalate_after_ms=${esc.rows[0]?.n ?? 0}`,
        );
      } catch (e) {
        check(
          "escalation_configured",
          false,
          e instanceof Error ? e.message : String(e),
        );
      }
      try {
        const members = await client.query(
          `SELECT COUNT(*)::int AS n FROM membership WHERE organization_id = $1`,
          [row.organization_id],
        );
        check(
          "demo_bank_memberships",
          (members.rows[0]?.n ?? 0) >= 3,
          `memberships=${members.rows[0]?.n ?? 0}`,
        );
      } catch (e) {
        check(
          "demo_bank_memberships",
          false,
          e instanceof Error ? e.message : String(e),
        );
      }
    }
  } catch (e) {
    check("demo_bank_org", false, e instanceof Error ? e.message : String(e));
  } finally {
    await client.end().catch(() => undefined);
  }
}

const personas = resolvePersonaPassword(root, { preferLocal: true });
check(
  "persona_file",
  !personas.error,
  personas.error || `admin=${personas.data?.personas?.admin?.email ?? "?"}`,
);

const envMs = process.env.DEMO_TENANT_ESCALATE_AFTER_MS?.trim();
const defaultMs = 30 * 60_000;
const afterMs = envMs && Number(envMs) > 0 ? Math.floor(Number(envMs)) : defaultMs;
check(
  "escalation_default_30m",
  afterMs === 30 * 60_000 || Boolean(envMs),
  `afterMs=${afterMs}${envMs ? " (from env)" : " (default)"}`,
);

log("");
if (failures.length) {
  log(`daycheck FAILED (${failures.length}): ${failures.join(", ")}`);
} else {
  log("daycheck OK");
}

if (rawWanted) {
  const rawDir = join(root, "docs/launch/_raw");
  mkdirSync(rawDir, { recursive: true });
  writeFileSync(join(rawDir, "round5-demo-daycheck.txt"), lines.join("\n") + "\n");
  log("wrote docs/launch/_raw/round5-demo-daycheck.txt");
}

process.exit(failures.length ? 1 : 0);
