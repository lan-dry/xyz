import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadDemoPack } from "../src/packs/load.js";
import {
  assertCanSetTenantKind,
  isWipeableOrg,
} from "../src/tenants/tenant-kind.js";
import { rejectNonSyntheticPayload, blockSandboxIngest } from "../src/tenants/synthetic-guard.js";
import { buildSandboxTestEvent, SANDBOX_TEST_SCENARIOS } from "../src/tenants/sandbox-test-sender.js";
import { sandboxDaysRemaining } from "../src/tenants/tenant-copy.js";

describe("sandbox tenant policy", () => {
  it("sandbox is wipeable; real is not", () => {
    expect(isWipeableOrg({ tenant_kind: "sandbox" })).toBe(true);
    expect(isWipeableOrg({ tenant_kind: "real", is_demo: false, is_test: false })).toBe(
      false,
    );
  });

  it("cannot promote sandbox to real", () => {
    expect(assertCanSetTenantKind("sandbox", "real").ok).toBe(false);
  });

  it("allows real → sandbox and refuses demo → real", () => {
    expect(assertCanSetTenantKind("real", "sandbox").ok).toBe(true);
    expect(assertCanSetTenantKind("demo", "real").ok).toBe(false);
  });

  it("test-events route rejects anonymous", async () => {
    const app = createApp();
    const res = await app.request("/v1/console/sandbox/test-events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenario: "routine" }),
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it("sandbox reset rejects anonymous", async () => {
    const app = createApp();
    const res = await app.request("/v1/console/sandbox/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirm_name: "RESET SANDBOX" }),
    });
    expect(res.status).toBe(401);
  });

  it("access-request refuses gmail and yahoo.fr", async () => {
    const app = createApp();
    for (const work_email of ["a@gmail.com", "a@yahoo.fr", "a@hotmail.fr"]) {
      const res = await app.request("/v1/public/access-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          work_email,
          company: "Co",
          role: "Risk",
          country: "RW",
          use_case: "Try sandbox",
        }),
      });
      expect(res.status, work_email).toBe(422);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toBe("work_email_required");
    }
  });

  it("synthetic guard allows demo accounts", () => {
    expect(
      rejectNonSyntheticPayload({
        attributes: { beneficiary_account: "ACCT-DEMO-001", amount: 100 },
      }),
    ).toBeNull();
  });

  it("refuses personal email and real-looking phone numbers in sandbox payloads", () => {
    expect(
      rejectNonSyntheticPayload({
        attributes: { requester_email: "person@gmail.com" },
      })?.code,
    ).toBe("synthetic_data_required");
    expect(
      blockSandboxIngest(
        { tenant_kind: "sandbox" },
        { attributes: { phone: "078812345678" } },
      )?.code,
    ).toBe("synthetic_data_required");
    expect(
      blockSandboxIngest({ tenant_kind: "real" }, { attributes: { phone: "078812345678" } }),
    ).toBeNull();
  });

  it("builds synthetic scenarios the guard accepts", () => {
    expect(SANDBOX_TEST_SCENARIOS).toContain("sanctions_hit");
    for (const scenario of SANDBOX_TEST_SCENARIOS) {
      const built = buildSandboxTestEvent(scenario);
      expect(built.scenario).toBe(scenario);
      expect(rejectNonSyntheticPayload(built.event)).toBeNull();
    }
  });

  it("access-request refuses widened personal domains", async () => {
    const app = createApp();
    for (const work_email of ["a@pm.me", "a@orange.fr", "a@qq.com", "a@tuta.com"]) {
      const res = await app.request("/v1/public/access-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          work_email,
          company: "Co",
          role: "Risk",
          country: "RW",
          use_case: "Try sandbox",
        }),
      });
      expect(res.status, work_email).toBe(422);
    }
  });

  it("counts sandbox days remaining", () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    expect(sandboxDaysRemaining("2026-01-03T00:00:00.000Z", now)).toBe(2);
    expect(sandboxDaysRemaining("2025-12-01T00:00:00.000Z", now)).toBe(0);
    expect(sandboxDaysRemaining(null)).toBeNull();
  });

  it("banking pack: PAY-ALTER is policy stop; sanctions release is Head of Compliance", () => {
    const pack = loadDemoPack("banking");
    const alter = pack.rules.find((r) => r.rule_id === "PAY-ALTER");
    expect(alter?.decision).toBe("deny");
    expect(
      alter?.conditions &&
        typeof alter.conditions === "object" &&
        (alter.conditions as { hard_stop?: boolean }).hard_stop,
    ).toBe(true);
    expect(pack.labels?.rule_titles?.["PAY-ALTER"]).toMatch(/policy rule stop/i);
    const sanc = pack.rules.find((r) => r.rule_id === "SANC-01");
    expect(sanc?.decision).toBe("deny");
    const obl = sanc?.obligations as
      | { release_requires_role?: string; required_role?: string }
      | undefined;
    expect(obl?.release_requires_role).toBe("head_of_compliance");
    expect(obl?.required_role).toBe("head_of_compliance");
    expect(pack.labels?.role_labels?.head_of_compliance).toBe(
      "Head of Compliance",
    );
    expect(pack.labels?.rule_titles?.["PAY-SPLIT"]).toMatch(
      /counts only activity reported to Aegis/i,
    );
  });
});
