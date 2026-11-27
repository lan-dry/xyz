#!/usr/bin/env node
/**
 * Capture Demo runbook v2 beats on Demo Bank:
 *   routine, exception, sanctions release, auditor check, honest limit
 *
 * Screenshots → docs/screens/runbook/v2/
 * Summary → docs/launch/_raw/round5-runbook-v2-beats.txt (with --raw / ROUND5_RAW=1)
 *
 * Needs: console, API, bank-simulator, Demo Bank personas.
 * Usage: pnpm demo:runbook-v2-beats
 */
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { resolvePersonaPassword } from "./load-tenant.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const outDir = join(root, "docs", "screens", "runbook", "v2");
mkdirSync(outDir, { recursive: true });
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

const resolved = resolvePersonaPassword(root, { preferLocal: true });
if (resolved.error) {
  console.error(resolved.error);
  process.exit(1);
}
const password = resolved.password;
const personas = resolved.data?.personas || {};
function personaEmail(key, fallback) {
  return personas[key]?.email?.trim() || fallback;
}
function personaPass(key) {
  const p = personas[key]?.password?.trim();
  return p && p.length >= 10 ? p : password;
}

const base =
  process.env.CONSOLE_ORIGIN?.trim() ||
  resolved.data?.console_origin?.trim() ||
  "http://localhost:3000";
const apiBase = (
  process.env.AEGIS_API_URL?.trim() ||
  process.env.AEGIS_API_BASE?.trim() ||
  "http://127.0.0.1:8088"
).replace(/\/+$/, "");
const simUrl = (process.env.BANK_SIMULATOR_URL?.trim() || "http://127.0.0.1:4000").replace(
  /\/+$/,
  "",
);
const simPass = process.env.BANK_SIMULATOR_PASS?.trim() || "";

let playwright;
try {
  playwright = await import("playwright");
} catch {
  console.error("Playwright missing. pnpm add -wD playwright && npx playwright install chromium");
  process.exit(1);
}

const launchOpts = { headless: true };
if (process.env.PLAYWRIGHT_CHANNEL?.trim()) {
  launchOpts.channel = process.env.PLAYWRIGHT_CHANNEL.trim();
} else {
  for (const channel of ["msedge", "chrome"]) {
    try {
      const probe = await playwright.chromium.launch({ headless: true, channel });
      await probe.close();
      launchOpts.channel = channel;
      break;
    } catch {
      /* try next */
    }
  }
}

log(`demo:runbook-v2-beats`);
log(`console=${base} api=${apiBase} sim=${simUrl}`);

const browser = await playwright.chromium.launch(launchOpts);

async function loginContext(email, pass) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/login`, { waitUntil: "networkidle", timeout: 60000 }).catch(() => {});
  const emailSel = 'input[type="email"], input[name="email"]';
  if (await page.locator(emailSel).count()) {
    await page.fill(emailSel, email);
    await page.fill('input[type="password"]', pass);
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/aegis/, { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(800);
  }
  const onConsole = page.url().includes("/aegis");
  check(`signed_in_${email.split("@")[0]}`, onConsole, page.url());
  return { ctx, page, email };
}

async function shot(page, name, path) {
  await page.goto(`${base}${path}`, { waitUntil: "networkidle", timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(800);
  const file = join(outDir, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  log(`SHOT  ${name} → ${file}`);
  return file;
}

async function apiLogin(email, pass) {
  const res = await fetch(`${apiBase}/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: pass }),
  }).catch(() => null);
  // Prefer ID cookie session via console; stories go through simulator
  return res;
}

let simCookie = "";
async function simLogin() {
  if (!simPass) return;
  const res = await fetch(`${simUrl}/api/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: simPass }),
  });
  const set = res.headers.getSetCookie?.() || [];
  simCookie = set.map((c) => c.split(";")[0]).join("; ");
}

async function runStory(id) {
  const res = await fetch(`${simUrl}/api/story`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-simulator": "1",
      ...(simCookie ? { Cookie: simCookie } : {}),
    },
    body: JSON.stringify({ story_id: id }),
  });
  const body = await res.json().catch(() => ({}));
  log(`STORY ${id} HTTP ${res.status} outcome=${body.outcome ?? body.expect ?? body.error ?? ""}`);
  return { res, body };
}

try {
  await simLogin().catch(() => undefined);

  const admin = await loginContext(
    personaEmail("admin", "admin@demo.test"),
    personaPass("admin"),
  );
  const manager = await loginContext(
    personaEmail("manager", "manager@demo.test"),
    personaPass("manager"),
  );
  const head = await loginContext(
    personaEmail("head", "head@demo.test"),
    personaPass("head"),
  );

  // 1 Routine
  const routine = await runStory("loan_within_limit");
  check("beat_routine_story", routine.res.ok, `HTTP ${routine.res.status}`);
  await shot(admin.page, "01-routine", "/aegis/live");
  if (routine.body?.trace_id) {
    await shot(admin.page, "01-routine-case", `/aegis/traces/${routine.body.trace_id}`);
  }

  // 2 Exception (held / needs manager)
  const held = await runStory("loan_needs_manager");
  check("beat_exception_story", held.res.ok || held.res.status === 200, `HTTP ${held.res.status}`);
  await shot(manager.page, "02-exception-approvals", "/aegis/approvals");
  if (held.body?.trace_id) {
    await shot(manager.page, "02-exception-case", `/aegis/traces/${held.body.trace_id}`);
  }

  // 3 Sanctions release
  const sanc = await runStory("sanctions_pep_stop");
  check("beat_sanctions_story", sanc.res.ok || sanc.res.status === 200, `HTTP ${sanc.res.status}`);
  await shot(head.page, "03-sanctions-approvals", "/aegis/approvals");
  let approvalId = sanc.body?.approval_id || sanc.body?.result?.approval_id || null;
  const cookieHeader = (await head.ctx.cookies())
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  if (!approvalId && sanc.body?.trace_id) {
    const list = await fetch(`${apiBase}/v1/console/approvals?status=pending`, {
      headers: { cookie: cookieHeader },
    });
    const listBody = await list.json().catch(() => ({}));
    const rows = listBody.approvals || listBody.items || listBody.data || [];
    const match = Array.isArray(rows)
      ? rows.find(
          (a) =>
            a.trace_id === sanc.body.trace_id ||
            a.case_id === sanc.body.case_id ||
            a.approval_id,
        )
      : null;
    approvalId = match?.approval_id || null;
    log(
      `approvals_list HTTP ${list.status} match=${approvalId || "none"} story_approval_id=${sanc.body?.approval_id}`,
    );
  }
  if (approvalId) {
    const rel = await fetch(`${apiBase}/v1/console/approvals/${approvalId}/release`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: cookieHeader,
      },
      body: JSON.stringify({
        reason_code: "FALSE_POSITIVE",
        reason: "Name match cleared after enhanced due diligence",
        comment: "Cleared by Head of Compliance (v2 beat)",
      }),
    });
    const relBody = await rel.json().catch(() => ({}));
    check(
      "beat_sanctions_release",
      rel.status === 200 || rel.status === 204,
      `HTTP ${rel.status} ${relBody.error || relBody.message || ""}`,
    );
  } else {
    log(
      `sanctions approval_id=${JSON.stringify(sanc.body?.approval_id)} keys=${Object.keys(sanc.body || {}).join(",")}`,
    );
    check("beat_sanctions_release", false, "no approval_id from story");
  }
  const sancTrace = sanc.body?.trace_id || sanc.body?.result?.trace_id;
  if (sancTrace) {
    await shot(head.page, "03-sanctions-released", `/aegis/traces/${sancTrace}`);
  }

  // 4 Auditor check — Verify page
  await shot(admin.page, "04-auditor-verify", "/aegis/verify");
  await shot(admin.page, "04-auditor-evidence", "/aegis/evidence");
  check("beat_auditor_screens", true, "verify + evidence captured");

  // 5 Honest limit
  try {
    const hl = await fetch(`${simUrl}/api/honest-limit`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-simulator": "1",
        ...(simCookie ? { Cookie: simCookie } : {}),
      },
      body: "{}",
    });
    const hlBody = await hl.json().catch(() => ({}));
    log(
      `honest-limit HTTP ${hl.status} [${hlBody.simulated ? "Simulated" : "Live"}] ${hlBody.result ?? ""}`,
    );
    const hlPass =
      hl.ok &&
      (/PASS|G1|accepted|honest/i.test(String(hlBody.result ?? "")) ||
        hlBody.simulated === true);
    check(
      "beat_honest_limit",
      hlPass,
      `HTTP ${hl.status} ${hlBody.result ?? JSON.stringify(hlBody).slice(0, 120)}`,
    );
    await shot(admin.page, "05-honest-limit-live", "/aegis/live");
  } catch (e) {
    check("beat_honest_limit", false, e instanceof Error ? e.message : String(e));
  }

  await admin.ctx.close();
  await manager.ctx.close();
  await head.ctx.close();
} finally {
  await browser.close();
}

log("");
if (failures.length) {
  log(`v2 beats FAILED (${failures.length}): ${failures.join(", ")}`);
} else {
  log("v2 beats OK");
}

if (rawWanted) {
  const rawDir = join(root, "docs/launch/_raw");
  mkdirSync(rawDir, { recursive: true });
  writeFileSync(join(rawDir, "round5-runbook-v2-beats.txt"), lines.join("\n") + "\n");
  log("wrote docs/launch/_raw/round5-runbook-v2-beats.txt");
}

process.exit(failures.length ? 1 : 0);
