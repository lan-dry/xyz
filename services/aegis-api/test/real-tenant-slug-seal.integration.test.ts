/**
 * Real (non-sandbox, non-demo) tenants: agent slug must resolve to agt_… and seal.
 * Missing slug / missing bridge key → clear error (no provisional evt_gov_).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import "../src/db/load-env.js";
import { createApp } from "../src/app.js";
import { closePool, getPool } from "../src/db/pool.js";
import { migrateUp } from "../src/db/migrate.js";
import { hashIngestKey } from "../src/repo/ingest-keys.js";
import {
  ensureDevBridgeKey,
  ensureDevSigningKey,
  insertSigningKey,
} from "./helpers.js";
import {
  resolveAgentIdForSeal,
  SealAgentRequiredError,
} from "../src/bank/seal-decision.js";

const databaseUrl = process.env.DATABASE_URL;
const describeIfDb = databaseUrl ? describe : describe.skip;

describeIfDb("real tenant slug → seal (fail-closed)", () => {
  const app = createApp();
  const orgId = randomUUID();
  const agentId = `agt_${randomUUID().replace(/-/g, "").slice(0, 24)}`;
  const keyId = `key_${randomUUID().replace(/-/g, "").slice(0, 24)}`;
  const slug = `real-slug-${Date.now().toString(36)}`;
  const agentSlug = "credit-decision";
  const rawKey = `aegis_test_real_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const ingestKeyRowId = randomUUID();
  const privateKeyB64 =
    process.env.DEV_SIGNING_PRIVATE_KEY_B64 ??
    "mqUA8ONIg7SN0gL8luCakqehaIzp8Lys6ZHMjAoBx/M=";
  const savedBridge = process.env.AEGIS_BRIDGE_MASTER_KEY;

  beforeAll(async () => {
    if (!process.env.AEGIS_BRIDGE_MASTER_KEY?.trim()) {
      process.env.AEGIS_BRIDGE_MASTER_KEY = Buffer.from(
        "test-bridge-master-key-32-bytes!!",
        "utf8",
      ).toString("base64");
    }
    process.env.DEV_SIGNING_PRIVATE_KEY_B64 = privateKeyB64;
    await migrateUp();
    const pool = getPool();
    const client = await pool.connect();
    try {
      await client.query(
        `INSERT INTO organization (
           organization_id, name, slug, plan, tenant_kind, is_demo, is_test,
           onboarding_completed_at
         ) VALUES ($1, $2, $3, 'free', 'real', false, true, now())`,
        [orgId, `Real Slug ${slug}`, slug],
      );
      await client.query(
        `INSERT INTO agent (agent_id, organization_id, did, slug, active)
         VALUES ($1, $2, $3, $4, true)`,
        [agentId, orgId, `did:test:${agentId}`, agentSlug],
      );
      await insertSigningKey(client, keyId, agentId, orgId);
      await ensureDevSigningKey(pool, privateKeyB64, keyId, agentId, orgId);
      await ensureDevBridgeKey(pool, privateKeyB64, keyId, agentId, orgId);
      await client.query(
        `INSERT INTO ingest_api_key (
           key_id, organization_id, name, key_prefix, key_hash, active
         ) VALUES ($1, $2, 'real-slug-test', $3, $4, true)`,
        [ingestKeyRowId, orgId, rawKey.slice(0, 8), hashIngestKey(rawKey)],
      );
    } finally {
      client.release();
    }
  });

  afterAll(async () => {
    if (savedBridge === undefined) delete process.env.AEGIS_BRIDGE_MASTER_KEY;
    else process.env.AEGIS_BRIDGE_MASTER_KEY = savedBridge;
    const client = await getPool().connect();
    try {
      await client.query(`DELETE FROM ingest_api_key WHERE key_id = $1`, [
        ingestKeyRowId,
      ]);
      await client.query(
        `UPDATE organization SET active = false WHERE organization_id = $1`,
        [orgId],
      );
    } finally {
      client.release();
    }
    await closePool();
  });

  it("resolveAgentIdForSeal maps slug to agt_ on a real tenant", async () => {
    const client = await getPool().connect();
    try {
      const id = await resolveAgentIdForSeal(client, orgId, {
        actor: { type: "system", id: agentSlug },
      });
      expect(id).toBe(agentId);
    } finally {
      client.release();
    }
  });

  it("resolveAgentIdForSeal errors on unknown slug (no provisional)", async () => {
    const client = await getPool().connect();
    try {
      await expect(
        resolveAgentIdForSeal(client, orgId, {
          actor: { type: "system", id: "no-such-agent" },
        }),
      ).rejects.toBeInstanceOf(SealAgentRequiredError);
    } finally {
      client.release();
    }
  });

  it("POST bank/events with agent slug seals (not evt_gov_)", async () => {
    const res = await app.request("/v1/aegis/bank/events", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        schema_version: 1,
        case_id: `REAL-SLUG-${Date.now().toString(36).toUpperCase()}`,
        idempotency_key: `real-slug-${randomUUID()}`,
        event_type: "loan_decision",
        product: "retail_loan",
        emitted_at: new Date().toISOString(),
        actor: { type: "system", id: agentSlug },
        attributes: {
          amount: 500_000,
          currency: "RWF",
          beneficiary_account: "ACCT-REAL-001",
          applicant_name: "Real Tenant",
        },
        trace_id: `tr_real_${Date.now().toString(36)}`,
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      event_id?: string;
      flags?: { provisional?: boolean };
    };
    expect(body.flags?.provisional).not.toBe(true);
    expect(body.event_id).toBeTruthy();
    expect(body.event_id!.startsWith("evt_gov_")).toBe(false);

    const stored = await getPool().query<{ agent_id: string }>(
      `SELECT agent_id FROM event WHERE organization_id = $1 AND event_id = $2`,
      [orgId, body.event_id],
    );
    expect(stored.rows[0]?.agent_id).toBe(agentId);
  });
});
