#!/usr/bin/env node
/**
 * Gate 0: deploy-to-staging checklist + ready + smoke. Does not touch production.
 * Prints OK_TO_PROMOTE only when every check passes. Fail closed otherwise.
 */
import { spawnSync } from "node:child_process";

const api = (process.env.STAGING_API_BASE ?? "").replace(/\/+$/, "");
if (!api) {
  console.error("Set STAGING_API_BASE (e.g. https://staging-api.example.com)");
  console.error("release-staging: FAIL_CLOSED (missing STAGING_API_BASE)");
  process.exit(2);
}

console.log("release-staging: API base", api);

console.log("release-staging: 1/2 ready-check…");
const ready = spawnSync("node", ["scripts/launch-ready-check.mjs"], {
  env: {
    ...process.env,
    READY_CHECK_URL: `${api}/ready`,
    AEGIS_API_URL: api,
    AEGIS_API_BASE: api,
  },
  encoding: "utf8",
  stdio: "inherit",
});
if (ready.status !== 0) {
  console.error("release-staging: ready-check failed — do not promote");
  console.error("release-staging: FAIL_CLOSED (ready)");
  process.exit(ready.status ?? 1);
}

console.log("release-staging: 2/2 smoke…");
const smoke = spawnSync("node", ["tools/smoke/smoke-production.mjs"], {
  env: {
    ...process.env,
    SMOKE_API_BASE: api,
    AEGIS_API_URL: api,
    PUBLIC_API_BASE: api,
  },
  encoding: "utf8",
  stdio: "inherit",
});

if (smoke.status !== 0) {
  console.error("release-staging: smoke failed — do not promote");
  console.error("release-staging: FAIL_CLOSED (smoke)");
  process.exit(smoke.status ?? 1);
}

console.log("OK_TO_PROMOTE");
console.log("release-staging: promote by deploying the same commit to production (manual).");
