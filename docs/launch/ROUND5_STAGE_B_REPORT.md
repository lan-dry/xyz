# Round 5 — Stage B report

**Status:** Complete. Waiting for founder go before Stage C.

## Pre-B (accepted with Stage A)

1. **`POST /v1/console/sandbox/enable`** — Ops may convert any org; non-Ops only when the org has **zero** sealed receipts. Real orgs with sealed receipts cannot convert and therefore cannot reset.  
   Raw: `docs/launch/_raw/round5-sandbox-enable-gate.txt` (3/3 pass).
2. **Flag rename** — Prefer `ALLOW_SELF_SERVE_SANDBOX_ORG` / `NEXT_PUBLIC_ALLOW_SELF_SERVE_SANDBOX_ORG`. Legacy `ALLOW_SELF_SERVE_REAL_ORG` remains an alias. Documented in `docs/launch/ENV.md`.

## What changed (Stage B)

### 1. Altered payment = execution-token refusal (not PAY-ALTER rule stop)

- Sandbox scenario `altered_payment` now **allows** RWF 1,200,000, issues a decision token, then confirms execution with a **higher** amount (**RWF 9,000,000**).
- Refusal code: `params_mismatch` / component `execution_token_check`.
- Case attributes + mismatch receipt store `approved_amount`, `attempted_amount`, `refusal_reason`, `refusal_component`.
- Case page headline / “why” copy names the **execution check against the decision token**.
- PAY-ALTER remains in the pack as a **policy rule stop** for payloads that set `payment_altered: true` (relabelled honestly). The sandbox demo no longer uses that path.

### 2. Evidence bundle + aegis-verify

- Confirm mismatch receipts now cite the decision’s sealed event (bundle verify requires it).
- Integration test builds a bundle, runs `verifyBundleFile`, and runs offline `aegis-verify`.

Raw: `docs/launch/_raw/round5-stage-b-altered-refusal.txt`  
Tests: `docs/launch/_raw/round5-stage-b-tests.txt` (31 pass including enable-gate + decision-token + altered-payment).

### 3. Sanctions release — role + who/why

- Pack still: SANC-01 stop; `release_requires_role` / `required_role` = `head_of_compliance`.
- Approvals UI: pending hard stop says **Only Head of Compliance can release with a documented reason**.
- After release: shows **Released by**, required role, reason code, and why (comment).

## Component that refused (honest)

| Path | Component |
|------|-----------|
| Sandbox **Altered payment** scenario | **Execution check against the decision token** (`params_mismatch`) |
| Payload with `payment_altered: true` | Policy rule stop **PAY-ALTER** (not the sandbox demo) |

## Requires for the demo

`AEGIS_RECEIPT_SIGNING_KEY_B64` or managed KMS (`AEGIS_RECEIPT_KMS_KEY_ID`), plus bridge master key, so decision tokens issue. Without receipt signing the altered scenario fails closed with `decision_token_unavailable` rather than falling back to a rule stop. Staging documents this in `STAGING.md`; `/ready` requires the key when `AEGIS_ENV` is `staging` or `production`.

---

Stage B is done. Say **go** for Stage C.
