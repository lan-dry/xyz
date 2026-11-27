#!/usr/bin/env node
/**
 * pnpm launch:ready-check
 *
 * Prints each GET /ready check and its state. Exit 0 only when status is ready.
 *
 * Env:
 *   READY_CHECK_URL or AEGIS_API_URL / AEGIS_API_BASE  (default http://127.0.0.1:8088)
 *   READY_CHECK_TIMEOUT_MS                             (default 8000)
 *
 * Local tip: without worker heartbeats /ready is often not_ready. That is expected
 * until demo-up or workers are running. Staging/production must also have a receipt
 * signing key (KMS or AEGIS_RECEIPT_SIGNING_KEY_B64) or altered-payment fails closed.
 */
const base = (
  process.env.READY_CHECK_URL ||
  process.env.AEGIS_API_BASE ||
  process.env.AEGIS_API_URL ||
  "http://127.0.0.1:8088"
).replace(/\/+$/, "");
const url = base.endsWith("/ready") ? base : `${base}/ready`;
const timeoutMs = Number(process.env.READY_CHECK_TIMEOUT_MS ?? "8000");

function line(label, state, detail = "") {
  const pad = label.padEnd(28);
  const extra = detail ? `  ${detail}` : "";
  console.log(`${pad} ${state}${extra}`);
}

function stateOf(ok, configured) {
  if (configured === false) return "not_configured";
  if (ok === true) return "ok";
  if (ok === false) return "fail";
  return "unknown";
}

async function main() {
  console.log(`launch:ready-check → ${url}`);
  let body;
  try {
    const res = await fetch(url, {
      method: "GET",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: "application/json" },
    });
    body = await res.json().catch(() => ({}));
    console.log(`http_status                  ${res.status}`);
  } catch (err) {
    console.error(`unreachable: ${err instanceof Error ? err.message : String(err)}`);
    console.error(
      "Is aegis-api running? Start with pnpm demo:up or point READY_CHECK_URL at staging.",
    );
    process.exit(2);
  }

  const checks = body.checks ?? {};
  const db = checks.database ?? {};
  const witness = checks.witness ?? {};
  const tsa = checks.tsa ?? {};
  const signing = checks.signing_key ?? {};
  const workers = Array.isArray(body.workers) ? body.workers : [];

  line("overall", body.status ?? "unknown", body.reason ? `reason=${body.reason}` : "");
  line(
    "database",
    stateOf(db.ok, db.configured !== false),
    db.configured === false ? "DATABASE_URL unset" : "",
  );
  line(
    "signing_key",
    stateOf(signing.ok, signing.configured),
    [
      signing.custody ? `custody=${signing.custody}` : null,
      signing.key_id ? `key_id=${signing.key_id}` : null,
      signing.required_for_altered_payment
        ? "required_for_altered_payment=yes"
        : null,
      signing.configured === false
        ? "altered_payment fails closed without a key"
        : null,
    ]
      .filter(Boolean)
      .join(" "),
  );
  line(
    "witness",
    stateOf(witness.ok, witness.configured),
    witness.last_run_age_minutes != null
      ? `heartbeat_age_min=${witness.last_run_age_minutes}`
      : witness.configured === false
        ? "not required or no heartbeat yet"
        : "no heartbeat",
  );
  line(
    "tsa",
    stateOf(tsa.ok, tsa.configured),
    tsa.configured === false
      ? "optional"
      : `reachable=${tsa.reachable} pending=${tsa.pending_timestamps ?? "?"}`,
  );

  for (const w of workers) {
    line(
      `worker:${w.name}`,
      w.ready ? "ok" : "fail",
      `status=${w.status} age_min=${w.age_minutes ?? "n/a"} max=${w.max_age_minutes}`,
    );
  }

  if (Array.isArray(body.warnings) && body.warnings.length) {
    console.log("warnings:");
    for (const w of body.warnings) console.log(`  - ${w}`);
  }

  console.log("");
  if (body.status === "ready") {
    console.log("READY");
    process.exit(0);
  }
  console.log("NOT_READY");
  if (
    workers.some((w) => !w.ready) &&
    (body.status === "not_ready" || body.status === undefined)
  ) {
    console.log(
      "Hint: local missing worker heartbeats are expected until demo-up / workers run.",
    );
  }
  if (signing.configured === false) {
    console.log(
      "Hint: set AEGIS_RECEIPT_KMS_KEY_ID or AEGIS_RECEIPT_SIGNING_KEY_B64 (staging/production require it).",
    );
  }
  process.exit(1);
}

main();
