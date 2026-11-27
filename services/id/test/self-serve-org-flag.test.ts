import { describe, expect, it } from "vitest";
import {
  ALLOW_SELF_SERVE_REAL_ORG_ENV,
  ALLOW_SELF_SERVE_SANDBOX_ORG_ENV,
  SELF_SERVE_ORG_REFUSED_CODE,
  allowSelfServeOrgCreate,
  orgCreateDailyLimit,
  orgCreateRateLimitKey,
} from "@salanor/platform-auth";

describe("ALLOW_SELF_SERVE_SANDBOX_ORG flag", () => {
  it("defaults to false", () => {
    expect(allowSelfServeOrgCreate({})).toBe(false);
  });

  it("accepts the preferred name", () => {
    expect(
      allowSelfServeOrgCreate({ [ALLOW_SELF_SERVE_SANDBOX_ORG_ENV]: "true" }),
    ).toBe(true);
    expect(allowSelfServeOrgCreate({ [ALLOW_SELF_SERVE_SANDBOX_ORG_ENV]: "1" })).toBe(
      true,
    );
  });

  it("accepts the legacy alias ALLOW_SELF_SERVE_REAL_ORG", () => {
    expect(allowSelfServeOrgCreate({ [ALLOW_SELF_SERVE_REAL_ORG_ENV]: "1" })).toBe(
      true,
    );
  });

  it("documents refusal code and daily limit", () => {
    expect(SELF_SERVE_ORG_REFUSED_CODE).toBe("self_serve_org_disabled");
    expect(orgCreateRateLimitKey("acc-1")).toContain("acc-1");
    expect(orgCreateDailyLimit({})).toBe(3);
  });
});
