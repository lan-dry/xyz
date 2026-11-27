/**
 * Stage A: self-serve cannot create a real tenant.
 * Uses the ID Hono app + shared test DB when DATABASE_URL is set.
 * Does not reset or wipe any schema.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ALLOW_SELF_SERVE_SANDBOX_ORG_ENV,
  SELF_SERVE_ORG_REFUSED_CODE,
  createSession,
} from "@salanor/platform-auth";
import "../src/db/load-env.js";
import { app } from "../src/app.js";
import { closePool, getPool } from "../src/db/pool.js";
import {
  applyIntegrationFixture,
  INTEGRATION_MEMBERSHIP_A,
  INTEGRATION_ORG_A,
} from "../../aegis-api/test/integration-fixture.js";
import { insertTestAdmin } from "../../aegis-api/test/insert-test-admin.js";
import { assertCanSetTenantKind } from "../../aegis-api/src/tenants/tenant-kind.js";

const databaseUrl = process.env.DATABASE_URL;
const describeIfDb = databaseUrl ? describe : describe.skip;

const VITEST_PASSWORD = "vitest-id-pass-12";

describeIfDb("self-serve org gate (Stage A)", () => {
  const prev = process.env[ALLOW_SELF_SERVE_SANDBOX_ORG_ENV];
  const prevLegacy = process.env.ALLOW_SELF_SERVE_REAL_ORG;
  let cookie = "";

  beforeAll(async () => {
    delete process.env[ALLOW_SELF_SERVE_SANDBOX_ORG_ENV];
    delete process.env.ALLOW_SELF_SERVE_REAL_ORG;
    await applyIntegrationFixture(getPool());
    const admin = await insertTestAdmin(getPool(), {
      organizationId: INTEGRATION_ORG_A,
      membershipId: INTEGRATION_MEMBERSHIP_A,
      password: VITEST_PASSWORD,
    });
    const session = await createSession(
      getPool(),
      admin.accountId,
      INTEGRATION_ORG_A,
    );
    cookie = `salanor_session=${session.token}`;
  });

  afterAll(async () => {
    if (prev === undefined) delete process.env[ALLOW_SELF_SERVE_SANDBOX_ORG_ENV];
    else process.env[ALLOW_SELF_SERVE_SANDBOX_ORG_ENV] = prev;
    if (prevLegacy === undefined) delete process.env.ALLOW_SELF_SERVE_REAL_ORG;
    else process.env.ALLOW_SELF_SERVE_REAL_ORG = prevLegacy;
    await closePool();
  });

  it("POST /orgs/create refuses when flag is off", async () => {
    delete process.env[ALLOW_SELF_SERVE_SANDBOX_ORG_ENV];
    delete process.env.ALLOW_SELF_SERVE_REAL_ORG;
    const res = await app.request("/v1/id/orgs/create", {
      method: "POST",
      headers: {
        Cookie: cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ organization_name: "Should Not Exist" }),
    });
    expect(res.status).toBe(403);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe(SELF_SERVE_ORG_REFUSED_CODE);
  });

  it("POST /auth/register refuses when flag is off", async () => {
    delete process.env[ALLOW_SELF_SERVE_SANDBOX_ORG_ENV];
    delete process.env.ALLOW_SELF_SERVE_REAL_ORG;
    const res = await app.request("/v1/id/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: `nosignup.${Date.now()}@example-bank.test`,
        password: "StrangerAdmin1!",
        organization_name: "Should Not Exist",
      }),
    });
    expect(res.status).toBe(403);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe(SELF_SERVE_ORG_REFUSED_CODE);
  });

  it("when flag is on, create is sandbox never real", async () => {
    process.env[ALLOW_SELF_SERVE_SANDBOX_ORG_ENV] = "1";
    const name = `Sbx Gate ${Date.now().toString(36)}`;
    const res = await app.request("/v1/id/orgs/create", {
      method: "POST",
      headers: {
        Cookie: cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ organization_name: name }),
    });
    expect(res.status).toBe(201);
    const me = (await res.json()) as {
      organization?: { organization_id?: string; slug?: string };
    };
    const orgId = me.organization?.organization_id;
    expect(orgId).toBeTruthy();
    const row = await getPool().query<{
      tenant_kind: string;
      sandbox_expires_at: Date | null;
      event_quota_daily: number | null;
    }>(
      `SELECT COALESCE(tenant_kind, 'real') AS tenant_kind,
              sandbox_expires_at, event_quota_daily
         FROM organization WHERE organization_id = $1`,
      [orgId],
    );
    expect(row.rows[0]?.tenant_kind).toBe("sandbox");
    expect(row.rows[0]?.sandbox_expires_at).toBeTruthy();
    expect(row.rows[0]?.event_quota_daily).toBe(5000);
  });

  it("rate-limits org create per account", async () => {
    process.env[ALLOW_SELF_SERVE_SANDBOX_ORG_ENV] = "1";
    process.env.ORG_CREATE_RATE_LIMIT_PER_USER_PER_DAY = "1";
    // Prior test already created one org for this account under the same rate-limit key.
    const res = await app.request("/v1/id/orgs/create", {
      method: "POST",
      headers: {
        Cookie: cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        organization_name: `Sbx Rate ${Date.now().toString(36)}`,
      }),
    });
    expect(res.status).toBe(429);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe("rate_limited");
    delete process.env.ORG_CREATE_RATE_LIMIT_PER_USER_PER_DAY;
  });

  it("sandbox cannot be promoted to real", () => {
    expect(assertCanSetTenantKind("sandbox", "real").ok).toBe(false);
  });
});
