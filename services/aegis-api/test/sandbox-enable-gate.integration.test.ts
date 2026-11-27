/**
 * Real orgs with sealed receipts cannot become sandboxes (and therefore cannot reset).
 * Does not wipe or reset any schema.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import "../src/db/load-env.js";
import { createApp } from "../src/app.js";
import { closePool, getPool } from "../src/db/pool.js";
import { migrateUp } from "../src/db/migrate.js";
import { createSession, SALANOR_SESSION_COOKIE } from "@salanor/platform-auth";
import { insertTestAdmin } from "./insert-test-admin.js";
import { insertAgent, insertSigningKey, insertTrace, insertEvent } from "./helpers.js";

const databaseUrl = process.env.DATABASE_URL;
const describeIfDb = databaseUrl ? describe : describe.skip;

describeIfDb("sandbox enable gate — sealed evidence blocks conversion", () => {
  const app = createApp();
  const orgId = randomUUID();
  const slug = `real-sealed-${Date.now().toString(36)}`;
  const agentId = `agt_sealed_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const keyId = `key_sealed_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const traceId = `trc_sealed_${randomUUID().slice(0, 8)}`;
  const eventId = `evt_sealed_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  let cookie = "";

  beforeAll(async () => {
    await migrateUp();
    const client = await getPool().connect();
    try {
      await client.query(
        `INSERT INTO organization (
           organization_id, name, slug, plan, tenant_kind, onboarding_completed_at
         ) VALUES ($1, $2, $3, 'free', 'real', now())`,
        [orgId, `Real Sealed ${slug}`, slug],
      );
      await insertAgent(client, agentId, orgId, "sealed-agent");
      await insertSigningKey(client, keyId, agentId, orgId);
      await insertTrace(client, traceId, orgId, agentId);
      await insertEvent(client, {
        eventId,
        organizationId: orgId,
        traceId,
        agentId,
        keyId,
        sequenceNum: 1,
      });
      await client.query(
        `INSERT INTO forensic_receipt (
           receipt_id, organization_id, seq, receipt_hash, decision_id, case_id,
           outcome, mode, body, key_id, sig_value_b64
         ) VALUES (
           $1, $2, 1, 'sha256:test', $3, $4,
           'allow', 'enforce', '{}'::jsonb, $5, 'c2ln'
         )
         ON CONFLICT DO NOTHING`,
        [
          `rcpt_sealed_${randomUUID().replace(/-/g, "").slice(0, 12)}`,
          orgId,
          `dec_sealed_${randomUUID().slice(0, 8)}`,
          `case_sealed_${randomUUID().slice(0, 8)}`,
          keyId,
        ],
      );
      const admin = await insertTestAdmin(client, {
        organizationId: orgId,
        password: "sealed-enable-pass-12",
      });
      // Ensure not Ops — clear platform_role if set.
      await client.query(
        `UPDATE account SET platform_role = NULL WHERE account_id = $1`,
        [admin.accountId],
      );
      const session = await createSession(client, admin.accountId, orgId);
      cookie = `${SALANOR_SESSION_COOKIE}=${session.token}`;
    } finally {
      client.release();
    }
  });

  afterAll(async () => {
    const client = await getPool().connect();
    try {
      // Leave sealed rows (append-only). Mark disposable for ops reclaim.
      await client.query(
        `UPDATE organization SET is_test = true, active = false WHERE organization_id = $1`,
        [orgId],
      );
    } finally {
      client.release();
    }
    await closePool();
  });

  it("refuses enable when the real org has sealed receipts", async () => {
    const res = await app.request("/v1/console/sandbox/enable", {
      method: "POST",
      headers: {
        Cookie: cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(403);
    const body = (await res.json()) as { code?: string; error?: string };
    expect(body.code ?? body.error).toBe("has_sealed_evidence");

    const kind = await getPool().query<{ tenant_kind: string }>(
      `SELECT COALESCE(tenant_kind, 'real') AS tenant_kind
         FROM organization WHERE organization_id = $1`,
      [orgId],
    );
    expect(kind.rows[0]?.tenant_kind).toBe("real");
  });

  it("refuses reset because the org is still not a sandbox", async () => {
    const res = await app.request("/v1/console/sandbox/reset", {
      method: "POST",
      headers: {
        Cookie: cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ confirm_name: "RESET SANDBOX" }),
    });
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toBe("not_sandbox");
  });

  it("status reports can_enable_sandbox=false", async () => {
    const res = await app.request("/v1/console/sandbox/status", {
      headers: { Cookie: cookie },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      can_enable_sandbox?: boolean;
      sealed_evidence_count?: number;
      is_sandbox?: boolean;
    };
    expect(body.is_sandbox).toBe(false);
    expect(body.can_enable_sandbox).toBe(false);
    expect((body.sealed_evidence_count ?? 0) > 0).toBe(true);
  });
});
