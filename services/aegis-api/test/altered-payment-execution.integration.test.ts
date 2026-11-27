/**
 * Stage B: altered payment exercises decision-token confirm (params_mismatch),
 * not the PAY-ALTER policy rule stop. Bundle shows both amounts and verifies.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import * as ed from "@noble/ed25519";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import "../src/db/load-env.js";
import { closePool, getPool } from "../src/db/pool.js";
import { migrateUp } from "../src/db/migrate.js";
import { ensureSandboxStarterPack } from "../src/tenants/sandbox-starter-pack.js";
import {
  ALTERED_PAYMENT_APPROVED_AMOUNT,
  ALTERED_PAYMENT_ATTEMPTED_AMOUNT,
  buildSandboxTestEvent,
  deliverSandboxTestEvent,
} from "../src/tenants/sandbox-test-sender.js";
import {
  loadEvidenceBundle,
  verifyBundleFile,
} from "../src/forensic/evidence-bundle.js";
import { publishReceiptSigningKey } from "../src/repo/receipt-keys.js";
import { resolveReceiptSigning } from "../src/crypto/receipt-signing.js";

const databaseUrl = process.env.DATABASE_URL;
const describeIfDb = databaseUrl ? describe : describe.skip;

describeIfDb("altered payment — execution-token refusal + verified bundle", () => {
  const orgId = randomUUID();
  const slug = `sbx-alter-${Date.now().toString(36)}`;
  const savedBridge = process.env.AEGIS_BRIDGE_MASTER_KEY;
  const savedReceipt = process.env.AEGIS_RECEIPT_SIGNING_KEY_B64;
  const savedReceiptKeyId = process.env.AEGIS_RECEIPT_KEY_ID;
  let privateKeyB64 = "";

  beforeAll(async () => {
    if (!process.env.AEGIS_BRIDGE_MASTER_KEY?.trim()) {
      process.env.AEGIS_BRIDGE_MASTER_KEY = Buffer.from(
        "test-bridge-master-key-32-bytes!!",
        "utf8",
      ).toString("base64");
    }
    const privateKey = ed.utils.randomPrivateKey();
    privateKeyB64 = Buffer.from(privateKey).toString("base64");
    process.env.AEGIS_RECEIPT_SIGNING_KEY_B64 = privateKeyB64;
    process.env.AEGIS_RECEIPT_KEY_ID = "receipt_altered_payment_test";

    await migrateUp();
    const client = await getPool().connect();
    try {
      await client.query(
        `INSERT INTO organization (
           organization_id, name, slug, plan, tenant_kind,
           sandbox_expires_at, onboarding_completed_at
         ) VALUES ($1, $2, $3, 'free', 'sandbox', now() + interval '30 days', now())`,
        [orgId, `Sandbox Altered ${slug}`, slug],
      );
      await ensureSandboxStarterPack(client, orgId, { force: true });
      const signing = await resolveReceiptSigning({
        override: {
          key_id: "receipt_altered_payment_test",
          private_key_b64: privateKeyB64,
        },
      });
      await publishReceiptSigningKey(client, signing);
    } finally {
      client.release();
    }
  });

  afterAll(async () => {
    if (savedBridge === undefined) delete process.env.AEGIS_BRIDGE_MASTER_KEY;
    else process.env.AEGIS_BRIDGE_MASTER_KEY = savedBridge;
    if (savedReceipt === undefined) delete process.env.AEGIS_RECEIPT_SIGNING_KEY_B64;
    else process.env.AEGIS_RECEIPT_SIGNING_KEY_B64 = savedReceipt;
    if (savedReceiptKeyId === undefined) delete process.env.AEGIS_RECEIPT_KEY_ID;
    else process.env.AEGIS_RECEIPT_KEY_ID = savedReceiptKeyId;

    const client = await getPool().connect();
    try {
      await client.query(
        `UPDATE organization SET is_test = true, active = false WHERE organization_id = $1`,
        [orgId],
      );
    } finally {
      client.release();
    }
    await closePool();
  });

  it("buildSandboxTestEvent does not use payment_altered (policy stop)", () => {
    const built = buildSandboxTestEvent("altered_payment");
    const attrs = built.event.attributes as Record<string, unknown>;
    expect(attrs.payment_altered).toBeUndefined();
    expect(attrs.amount).toBe(ALTERED_PAYMENT_APPROVED_AMOUNT);
    expect(attrs.attempted_amount).toBe(ALTERED_PAYMENT_ATTEMPTED_AMOUNT);
  });

  it("delivers allow then refuses at execution; bundle verifies with both amounts", async () => {
    const client = await getPool().connect();
    let delivery: Awaited<ReturnType<typeof deliverSandboxTestEvent>>;
    try {
      delivery = await deliverSandboxTestEvent(client, orgId, "altered_payment");
    } finally {
      client.release();
    }

    expect(delivery.decision.outcome).toBe("allow");
    expect(delivery.execution_refusal).toBeTruthy();
    expect(delivery.execution_refusal!.code).toBe("params_mismatch");
    expect(delivery.execution_refusal!.refusal_component).toBe(
      "execution_token_check",
    );
    expect(delivery.execution_refusal!.approved_amount).toBe(
      ALTERED_PAYMENT_APPROVED_AMOUNT,
    );
    expect(delivery.execution_refusal!.attempted_amount).toBe(
      ALTERED_PAYMENT_ATTEMPTED_AMOUNT,
    );
    expect(delivery.execution_refusal!.message).toMatch(
      /execution check against the decision token/i,
    );
    expect(delivery.execution_refusal!.message).toMatch(/1[,.]?200[,.]?000/);
    expect(delivery.execution_refusal!.message).toMatch(/9[,.]?000[,.]?000/);

    const caseAttrs = await getPool().query<{
      attributes: Record<string, unknown>;
    }>(
      `SELECT attributes FROM bank_case
       WHERE organization_id = $1 AND case_id = $2`,
      [orgId, delivery.decision.case_id],
    );
    expect(caseAttrs.rows[0]?.attributes.execution_refused).toBe(true);
    expect(caseAttrs.rows[0]?.attributes.approved_amount).toBe(
      ALTERED_PAYMENT_APPROVED_AMOUNT,
    );
    expect(caseAttrs.rows[0]?.attributes.attempted_amount).toBe(
      ALTERED_PAYMENT_ATTEMPTED_AMOUNT,
    );
    expect(caseAttrs.rows[0]?.attributes.refusal_component).toBe(
      "execution_token_check",
    );

    const mismatchCount = await getPool().query<{ n: string }>(
      `SELECT COUNT(*)::text AS n FROM forensic_receipt
       WHERE organization_id = $1 AND case_id = $2 AND outcome = 'execution_mismatch'`,
      [orgId, delivery.decision.case_id],
    );
    expect(Number(mismatchCount.rows[0]?.n ?? 0)).toBeGreaterThan(0);

    const bundle = await loadEvidenceBundle(
      getPool(),
      orgId,
      delivery.trace_id,
    );
    expect(bundle).toBeTruthy();
    const verified = await verifyBundleFile(bundle!);
    expect(verified.ok, verified.message ?? "bundle verify failed").toBe(true);

    const mismatchReceipt = bundle!.receipts.find(
      (r) => r.outcome === "execution_mismatch",
    );
    expect(mismatchReceipt).toBeTruthy();
    const rAttrs =
      mismatchReceipt!.attributes &&
      typeof mismatchReceipt!.attributes === "object"
        ? (mismatchReceipt!.attributes as Record<string, unknown>)
        : {};
    expect(rAttrs.approved_amount).toBe(ALTERED_PAYMENT_APPROVED_AMOUNT);
    expect(rAttrs.attempted_amount).toBe(ALTERED_PAYMENT_ATTEMPTED_AMOUNT);
    expect(rAttrs.refusal_component).toBe("execution_token_check");
    expect(String(mismatchReceipt!.plain_summary ?? "")).toMatch(
      /execution check against the decision token/i,
    );

    // Offline aegis-verify CLI on the same file.
    const dir = mkdtempSync(join(tmpdir(), "altered-bundle-"));
    const bundlePath = join(dir, "altered-evidence-bundle.json");
    writeFileSync(bundlePath, JSON.stringify(bundle, null, 2), "utf8");
    const verifyDir = join(process.cwd(), "..", "..", "tools", "aegis-verify");
    const out = execFileSync(
      "pnpm",
      ["exec", "tsx", "cli.mts", bundlePath],
      {
        encoding: "utf8",
        cwd: verifyDir,
        env: process.env,
        shell: true,
      },
    );
    expect(out).toMatch(/^OK /m);
  });
});
