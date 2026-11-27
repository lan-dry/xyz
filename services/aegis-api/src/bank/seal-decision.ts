/**
 * Seal a governed decision as an APS-1 event (D1 — one chain of truth).
 * Requires the exact agent from the request and an active Workflow Bridge key.
 * Never falls back to another agent or org key.
 */
import { randomUUID } from "node:crypto";
import type { ApsEvent } from "@salanor/aegis";
import type pg from "pg";
import { signApsEventWithKey } from "../crypto/signing-provider.js";
import { persistSignedEvent } from "../ingest/persist.js";
import { getSigningKeyMaterial } from "../repo/signing-keys.js";
import type { BankEvent } from "./types.js";
import type { BankOutcome } from "./outcome.js";
import { fromBankOutcome } from "./outcome.js";

export type SealDecisionInput = {
  organization_id: string;
  trace_id: string;
  case_id: string;
  decision_id: string;
  outcome: BankOutcome;
  mode: "enforce" | "record_only";
  would_have?: BankOutcome;
  product?: string;
  event_type?: string;
  tool_name: string;
  attributes: Record<string, unknown>;
  matched_rules: Array<{ rule_id: string; policy_id: string; decision: string }>;
  policy_id?: string | null;
  policy_version?: number | null;
  policy_content_hash?: string | null;
  agent_id?: string;
  key_id?: string;
  idempotency_key?: string;
  /** When set, sealed into the APS event (demo seed uses historical emit times). */
  emitted_at?: string;
};

export type SealDecisionResult = {
  event_id: string;
  event_hash: string;
  sequence_num: number;
};

/**
 * Prefer actor.id / agent_id when already an `agt_…` id.
 * Slugs are resolved via {@link resolveAgentIdForSeal} (any tenant kind).
 */
export function resolveSealAgentId(
  event: Pick<BankEvent, "agent_id" | "actor">,
): string | undefined {
  const fromActor = event.actor?.id?.trim();
  if (fromActor?.startsWith("agt_")) return fromActor;
  const fromField = event.agent_id?.trim();
  if (fromField?.startsWith("agt_")) return fromField;
  return undefined;
}

/** Clear fail-closed error when APS seal cannot proceed. */
export class SealAgentRequiredError extends Error {
  readonly code = "seal_agent_required";
  constructor(message: string) {
    super(message);
    this.name = "SealAgentRequiredError";
  }
}

/**
 * Resolve the agent id used for APS seal for **any** tenant kind.
 * - `agt_…` ids pass through
 * - Agent slugs (e.g. credit-decision) look up `agent` in this org
 * - Sandbox with no agent yet may mint via `ensureSandbox` callback
 * Never invents an agent for a different org; never picks “default” silently.
 */
export async function resolveAgentIdForSeal(
  client: pg.Pool | pg.PoolClient,
  organizationId: string,
  event: Pick<BankEvent, "agent_id" | "actor">,
  options?: {
    /** Sandbox-only: create bridge agent when the body omitted agt_/slug. */
    ensureSandboxAgent?: (
      client: pg.PoolClient,
      organizationId: string,
    ) => Promise<{ agent_id: string } | null>;
  },
): Promise<string> {
  const direct = resolveSealAgentId(event);
  if (direct) return direct;

  const rawSlug = (
    event.actor?.id?.trim() ||
    event.agent_id?.trim() ||
    ""
  ).replace(/^agent:/, "");
  if (rawSlug && !rawSlug.startsWith("agt_")) {
    const bySlug = await client.query<{ agent_id: string }>(
      `SELECT agent_id FROM agent
        WHERE organization_id = $1 AND slug = $2 AND active = true
        LIMIT 1`,
      [organizationId, rawSlug],
    );
    if (bySlug.rows[0]?.agent_id) return bySlug.rows[0].agent_id;
    const byAgentId = await client.query<{ agent_id: string }>(
      `SELECT agent_id FROM agent
        WHERE organization_id = $1 AND agent_id = $2 AND active = true
        LIMIT 1`,
      [organizationId, rawSlug],
    );
    if (byAgentId.rows[0]?.agent_id) return byAgentId.rows[0].agent_id;
    throw new SealAgentRequiredError(
      `No active agent with slug or id "${rawSlug}" in this organisation. ` +
        `Send actor.id / agent_id as an agt_… id, a known slug, or an existing agent id; create the agent and Workflow Bridge key first.`,
    );
  }

  if (options?.ensureSandboxAgent) {
    const minted = await options.ensureSandboxAgent(
      client as pg.PoolClient,
      organizationId,
    );
    if (minted?.agent_id) return minted.agent_id;
  }

  throw new SealAgentRequiredError(
    "Governed intake requires an agent id (agt_…) or a known agent slug so the decision can be sealed. " +
      "Provisional citations are not issued.",
  );
}

/**
 * Load the Workflow Bridge signing key for this exact agent in the org.
 * No fallback to Default / oldest / any other agent.
 */
async function lookupBridgeKeyForAgent(
  client: pg.Pool | pg.PoolClient,
  organizationId: string,
  agentId: string,
  preferredKeyId?: string | null,
): Promise<{ agent_id: string; key_id: string } | null> {
  const result = await client.query<{ agent_id: string; key_id: string }>(
    `SELECT a.agent_id, sk.key_id
     FROM agent a
     JOIN signing_key sk
       ON sk.agent_id = a.agent_id
      AND sk.organization_id = a.organization_id
      AND sk.revoked = false
      AND sk.bridge_enabled = true
      AND sk.private_key_ciphertext IS NOT NULL
      AND sk.valid_from <= now()
      AND (sk.valid_until IS NULL OR sk.valid_until > now())
     WHERE a.organization_id = $1
       AND a.agent_id = $2
       AND a.active = true
       AND ($3::text IS NULL OR sk.key_id = $3)
     ORDER BY sk.created_at DESC
     LIMIT 1`,
    [organizationId, agentId, preferredKeyId ?? null],
  );
  return result.rows[0] ?? null;
}

async function resolveAgentKey(
  client: pg.Pool | pg.PoolClient,
  organizationId: string,
  agentId?: string,
  preferredKeyId?: string,
): Promise<{ agent_id: string; key_id: string } | null> {
  // Exact agent only — never pick Default / oldest / first key in the org.
  if (!agentId?.trim()) return null;
  return lookupBridgeKeyForAgent(
    client,
    organizationId,
    agentId.trim(),
    preferredKeyId,
  );
}

export async function sealGovernedDecision(
  client: pg.PoolClient,
  input: SealDecisionInput,
): Promise<SealDecisionResult | null> {
  const resolved = await resolveAgentKey(
    client,
    input.organization_id,
    input.agent_id,
    input.key_id,
  );
  if (!resolved) return null;

  const keyMaterial = await getSigningKeyMaterial(
    client,
    input.organization_id,
    resolved.key_id,
  );
  if (!keyMaterial?.private_key_ciphertext) return null;

  const policyDecision = fromBankOutcome(input.outcome);
  const event: ApsEvent = {
    schema_version: 1,
    event_id: `evt_${randomUUID().replace(/-/g, "").slice(0, 24)}`,
    organization_id: input.organization_id,
    trace_id: input.trace_id,
    agent_id: resolved.agent_id,
    key_id: resolved.key_id,
    emitted_at: input.emitted_at?.trim() || new Date().toISOString(),
    actor_type: "system",
    actor_principal: "aegis.governed.decide",
    action_kind: "policy_decision",
    policy_decision: policyDecision,
    // pol_none is a placeholder when the org has no active policy — never write it
    // (event.policy_id has an FK to policy).
    policy_id:
      input.policy_id && input.policy_id !== "pol_none"
        ? input.policy_id
        : undefined,
    tool_name: input.tool_name,
    payload: {
      case_id: input.case_id,
      decision_id: input.decision_id,
      outcome: input.outcome,
      mode: input.mode,
      ...(input.would_have ? { would_have: input.would_have } : {}),
      ...(input.product ? { product: input.product } : {}),
      ...(input.event_type ? { event_type: input.event_type } : {}),
      matched_rules: input.matched_rules,
      attributes: input.attributes,
      ...(input.policy_version != null
        ? { policy_version: input.policy_version }
        : {}),
      ...(input.policy_content_hash
        ? { policy_content_hash: input.policy_content_hash }
        : {}),
      investor_summary: `Governed decision ${input.outcome} for case ${input.case_id}`,
    },
  };

  const signed = await signApsEventWithKey(event, keyMaterial);
  const persisted = await persistSignedEvent(
    client,
    signed,
    input.idempotency_key
      ? `governed:${input.idempotency_key}`
      : undefined,
  );
  return {
    event_id: persisted.eventId,
    event_hash: persisted.eventHash,
    sequence_num: persisted.sequenceNum,
  };
}
