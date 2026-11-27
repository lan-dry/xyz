/**
 * Gate 1: self-serve organization creation.
 *
 * ALLOW_SELF_SERVE_SANDBOX_ORG (default false):
 *   - false → refuse self-serve create / register that would open a tenant
 *   - true  → allow, always as sandbox (quotas, expiry, synthetic), never real
 *
 * Legacy alias: ALLOW_SELF_SERVE_REAL_ORG (same truthy values). Prefer the new name.
 * Ops / platform provision still creates real (or demo/test) tenants.
 */

import type pg from "pg";

/** Preferred env: self-serve create is allowed and always yields a sandbox. */
export const ALLOW_SELF_SERVE_SANDBOX_ORG_ENV = "ALLOW_SELF_SERVE_SANDBOX_ORG";

/** @deprecated Alias for ALLOW_SELF_SERVE_SANDBOX_ORG — kept so older deploys still work. */
export const ALLOW_SELF_SERVE_REAL_ORG_ENV = "ALLOW_SELF_SERVE_REAL_ORG";

function envFlagTruthy(raw: string | undefined): boolean {
  const v = raw?.trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes";
}

export function allowSelfServeOrgCreate(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (envFlagTruthy(env[ALLOW_SELF_SERVE_SANDBOX_ORG_ENV])) return true;
  // Legacy alias (Round 5 Stage A name). Prefer ALLOW_SELF_SERVE_SANDBOX_ORG.
  return envFlagTruthy(env[ALLOW_SELF_SERVE_REAL_ORG_ENV]);
}

export const SELF_SERVE_ORG_REFUSED_CODE = "self_serve_org_disabled";

export const SELF_SERVE_ORG_REFUSED_MESSAGE =
  "Self-serve organisation creation is off. Request a sandbox from the marketing site, or ask Salanor Ops to create your organisation.";

export function orgCreateRateLimitKey(accountId: string): string {
  return `org-create:account:${accountId}`;
}

export function orgCreateRateLimitKeyByEmail(email: string): string {
  return `org-create:email:${email.trim().toLowerCase()}`;
}

/** Default daily cap for self-serve org creates per account (or email on register). */
export function orgCreateDailyLimit(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const raw = env.ORG_CREATE_RATE_LIMIT_PER_USER_PER_DAY?.trim();
  const n = raw ? Number(raw) : 3;
  return Number.isFinite(n) && n > 0 ? n : 3;
}

/**
 * Mark an org as a Gate 1 sandbox: synthetic-only, quotas, 30-day clock.
 * Idempotent for already-sandbox rows.
 */
export async function applySandboxTenantDefaults(
  client: pg.Pool | pg.PoolClient,
  organizationId: string,
): Promise<void> {
  await client.query(
    `UPDATE organization
        SET tenant_kind = 'sandbox',
            is_test = true,
            sandbox_expires_at = COALESCE(sandbox_expires_at, now() + interval '30 days'),
            event_quota_daily = COALESCE(event_quota_daily, 5000),
            storage_quota_mb = COALESCE(storage_quota_mb, 512),
            sandbox_archived_at = NULL,
            sandbox_read_only_until = NULL,
            updated_at = now()
      WHERE organization_id = $1`,
    [organizationId],
  );
}
