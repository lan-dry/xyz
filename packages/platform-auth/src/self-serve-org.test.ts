import { describe, expect, it } from "vitest";
import {
  ALLOW_SELF_SERVE_REAL_ORG_ENV,
  SELF_SERVE_ORG_REFUSED_CODE,
  allowSelfServeOrgCreate,
  orgCreateDailyLimit,
  orgCreateRateLimitKey,
} from "./self-serve-org.js";

describe("allowSelfServeOrgCreate", () => {
  it("defaults to false", () => {
    expect(allowSelfServeOrgCreate({})).toBe(false);
  });

  it("accepts true / 1 / yes", () => {
    expect(allowSelfServeOrgCreate({ [ALLOW_SELF_SERVE_REAL_ORG_ENV]: "true" })).toBe(
      true,
    );
    expect(allowSelfServeOrgCreate({ [ALLOW_SELF_SERVE_REAL_ORG_ENV]: "1" })).toBe(true);
    expect(allowSelfServeOrgCreate({ [ALLOW_SELF_SERVE_REAL_ORG_ENV]: "yes" })).toBe(
      true,
    );
  });

  it("refuses other values", () => {
    expect(allowSelfServeOrgCreate({ [ALLOW_SELF_SERVE_REAL_ORG_ENV]: "false" })).toBe(
      false,
    );
    expect(allowSelfServeOrgCreate({ [ALLOW_SELF_SERVE_REAL_ORG_ENV]: "open" })).toBe(
      false,
    );
  });

  it("documents refusal code for API clients", () => {
    expect(SELF_SERVE_ORG_REFUSED_CODE).toBe("self_serve_org_disabled");
  });

  it("rate-limit key is per account", () => {
    expect(orgCreateRateLimitKey("acc-1")).toContain("acc-1");
    expect(orgCreateDailyLimit({})).toBe(3);
  });
});
