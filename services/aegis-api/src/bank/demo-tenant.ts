/**
 * Hosted demo tenant (organization.is_demo). Quiet tag + escalation config only.
 * sales demos use a normal API and is_demo tenants.
 */
import type pg from "pg";

export const DEMO_BANK_SLUG = "demo-bank";
export const DEMO_BANK_REHEARSAL_SLUG = "demo-bank-rehearsal";

/**
 * Gate for public Demo Bank sample bundles.
 * Slug allow-list first, then organization.is_demo.
 */
export function sampleBundlesAccess(
  slug: string,
  isDemo: boolean | null | undefined,
):
  | { ok: true }
  | { ok: false; status: 403 | 404; error: "not_a_demo_org" } {
  if (slug !== DEMO_BANK_SLUG && slug !== DEMO_BANK_REHEARSAL_SLUG) {
    return { ok: false, status: 404, error: "not_a_demo_org" };
  }
  if (isDemo !== true) {
    return { ok: false, status: 403, error: "not_a_demo_org" };
  }
  return { ok: true };
}

/**
 * Held approvals escalate after this real elapsed time: raise `required_role` to
 * `toRole` (Head of Compliance) so a stuck hold is not left with only the
 * original band. Config lands on rule obligations / approval metadata; uses
 * the system clock only.
 *
 * Override with `DEMO_TENANT_ESCALATE_AFTER_MS` (milliseconds). Default **30
 * minutes** for Demo Bank demos; tests may set a shorter window.
 */
function demoEscalateAfterMs(): number {
  const raw = process.env.DEMO_TENANT_ESCALATE_AFTER_MS?.trim();
  if (raw) {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) return Math.floor(n);
  }
  return 30 * 60_000;
}

export const DEMO_TENANT_ESCALATION = {
  get afterMs() {
    return demoEscalateAfterMs();
  },
  toRole: "head_of_compliance",
} as const;

/** False when the column does not exist yet (migration 018 not applied). */
export async function isOrganizationDemo(
  client: pg.Pool | pg.PoolClient,
  organizationId: string,
): Promise<boolean> {
  try {
    const r = await client.query<{ is_demo: boolean }>(
      `SELECT is_demo FROM organization WHERE organization_id = $1`,
      [organizationId],
    );
    return r.rows[0]?.is_demo === true;
  } catch {
    return false;
  }
}
