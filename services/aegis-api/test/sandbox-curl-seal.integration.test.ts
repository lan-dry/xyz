/**
 * Curl / unsigned bank/events on a sandbox must create the signing agent and
 * seal (not provisional evt_gov_), even when the body has no agt_… actor.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import "../src/db/load-env.js";
import { createApp } from "../src/app.js";
import { closePool, getPool } from "../src/db/pool.js";
import { migrateUp } from "../src/db/migrate.js";
import { hashIngestKey } from "../src/repo/ingest-keys.js";
import { ensureSandboxStarterPack } from "../src/tenants/sandbox-starter-pack.js";

const databaseUrl = process.env.DATABASE_URL;
const describeIfDb = databaseUrl ? describe : describe.skip;

describeIfDb("sandbox curl path seals without caller agent_id", () => {
  const app = createApp();
  const orgId = randomUUID();
  const slug = `sbx-curl-${Date.now().toString(36)}`;
  const rawKey = `aegis_test_curl_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const keyId = randomUUID();
  const savedBridge = process.env.AEGIS_BRIDGE_MASTER_KEY;

  beforeAll(async () => {
    if (!process.env.AEGIS_BRIDGE_MASTER_KEY?.trim()) {
      process.env.AEGIS_BRIDGE_MASTER_KEY = Buffer.from(
        "test-bridge-master-key-32-bytes!!",
        "utf8",
      ).toString("base64");
    }
    await migrateUp();
    const client = await getPool().connect();
    try {
      await client.query(
        `INSERT INTO organization (
           organization_id, name, slug, plan, tenant_kind,
           sandbox_expires_at, onboarding_completed_at
         ) VALUES ($1, $2, $3, 'free', 'sandbox', now() + interval '30 days', now())`,
        [orgId, `Sandbox Curl ${slug}`, slug],
      );
      await ensureSandboxStarterPack(client, orgId, { force: true });
      await client.query(
        `INSERT INTO ingest_api_key (
           key_id, organization_id, name, key_prefix, key_hash, active
         ) VALUES ($1, $2, 'curl-test', $3, $4, true)`,
        [keyId, orgId, rawKey.slice(0, 8), hashIngestKey(rawKey)],
      );
    } finally {
      client.release();
    }
  });

  afterAll(async () => {
    if (savedBridge === undefined) delete process.env.AEGIS_BRIDGE_MASTER_KEY;
    else process.env.AEGIS_BRIDGE_MASTER_KEY = savedBridge;
    // Leave sealed rows; mark wipeable so ops tooling can reclaim.
    const client = await getPool().connect();
    try {
      await client.query(
        `UPDATE organization SET is_test = true, active = false WHERE organization_id = $1`,
        [orgId],
      );
      await client.query(`DELETE FROM ingest_api_key WHERE key_id = $1`, [keyId]);
    } finally {
      client.release();
    }
    await closePool();
  });

  it("POST /v1/aegis/bank/events without agt_ creates agent and seals", async () => {
    const agentsBefore = await getPool().query<{ n: string }>(
      `SELECT COUNT(*)::text AS n FROM agent WHERE organization_id = $1`,
      [orgId],
    );
    expect(Number(agentsBefore.rows[0]?.n ?? 0)).toBe(0);

    const idem = `curl-seal-${randomUUID()}`;
    const res = await app.request("/v1/aegis/bank/events", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        schema_version: 1,
        case_id: `SBX-CURL-${Date.now().toString(36).toUpperCase()}`,
        idempotency_key: idem,
        event_type: "loan_decision",
        product: "retail_loan",
        emitted_at: new Date().toISOString(),
        actor: { type: "system", id: "curl-quickstart" },
        attributes: {
          amount: 1_200_000,
          currency: "RWF",
          beneficiary_account: "ACCT-DEMO-001",
          applicant_name: "Sandbox Test",
        },
        trace_id: `tr_curl_${Date.now().toString(36)}`,
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      event_id?: string;
      outcome?: string;
      flags?: { provisional?: boolean };
    };
    expect(body.flags?.provisional).not.toBe(true);
    expect(body.event_id).toBeTruthy();
    expect(body.event_id!.startsWith("evt_gov_")).toBe(false);

    const agentsAfter = await getPool().query<{ agent_id: string }>(
      `SELECT agent_id FROM agent WHERE organization_id = $1`,
      [orgId],
    );
    expect(agentsAfter.rows.length).toBeGreaterThan(0);

    const stored = await getPool().query<{ agent_id: string }>(
      `SELECT agent_id FROM event WHERE organization_id = $1 AND event_id = $2`,
      [orgId, body.event_id],
    );
    expect(stored.rows[0]?.agent_id).toBe(agentsAfter.rows[0]!.agent_id);
  });
});
