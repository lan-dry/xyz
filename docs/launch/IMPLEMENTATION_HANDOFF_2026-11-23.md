# Aegis launch implementation handoff — 23 Nov 2026

**Audience:** next agent / Claude session continuing the launch plan.  
**Branch:** `feature/launch-gate-0-1` (large uncommitted working tree on top of tip `e2c22e4`).  
**Plan this maps to:** “Aegis launch plan: self-serve pilot” (Gates 0–3).  
**Rule:** Treat rows marked **code done** as implemented in this branch; treat **founder** / **not done** as still open. Do not re-implement green items unless a test is red.

---

## Executive status

| Gate | Cursor/code scope | Status |
|------|-------------------|--------|
| **Gate 0** (stabilise — Cursor items) | Rate limits/quotas, tenant isolation suite, monitoring hooks | **Code done** on this branch |
| **Gate 1** (self-serve sandbox) | All 10 product items | **Code done** on this branch; automated stranger green |
| **Gate 2** (high-priority code-only) | Record-only default, Decided by, feeds UI, realistic rules | **Code done** on this branch |
| **Gate 2** (deferred by plan) | WebAuthn, SSO, self-hosted, load test, status page | **Not started** (explicitly out of scope) |
| **Gate 3** | Website, lawyer, pricing, video | **Founder / others** — not this PR |

**Automated stranger test:** green. Evidence: `docs/launch/_raw/stranger-run-latest.json` (`"ok": true`). Command: `pnpm launch:stranger`.

**Human stranger test (2–3 outsiders unaided):** **not done** — founder. Automated green ≠ ready to send the link to banks.

**Email:** outbound is **off by default** unless `AEGIS_EMAIL_ENABLED=1` in the shell (or production). Invite URLs are still created when mail is off. Demo/test addresses (`*.test`, `example.com`) are never delivered. Do not re-enable mail for local/demo/tests.

---

## Gate 0 — what was implemented (Cursor)

### Done in code

1. **Per-tenant rate limits and quotas**
   - After ingest key resolves `organizationId`, org ingest ceiling (`INGEST_ORG_RATE_LIMIT_PER_MIN`, default 300) on: events, bank-events, bank-batch, collector-events, source-events. Clear **429** + `Retry-After`.
   - Console export create/download: `EXPORT_RATE_LIMIT_PER_HOUR` (default 60), **429**.
   - Sandbox / `is_test`: hard refuse when over `event_quota_daily` or `storage_quota_mb` → **402** (`sandbox_event_quota` / `sandbox_storage_quota`).
   - Real tenants: monthly plan meter stays soft.
   - Public access-request: existing per-IP daily limit kept.
   - Files: `services/aegis-api/src/limits/tenant-limits.ts`, wired in route files above; tests `test/tenant-limits.test.ts`.

2. **Tenant isolation suite (release path)**
   - `services/aegis-api/test/tenant-isolation.test.ts` — **64 tests**: anonymous deny on full route inventory; authenticated Org A cannot read/write Org B (cases, events, approvals, sources, exports, feeds, settings, etc.); kind immutability; synthetic guard.
   - Runs via `pnpm --filter aegis-api test` (quality-gate).

3. **Monitoring hooks**
   - `GET /health`, `GET /ready` unchanged.
   - `GET /metrics` and `GET /v1/ops/status`: error counters, witness heartbeat/batch age, pending timestamps / queue lag, workers.
   - Optional `ALERT_WEBHOOK_URL` when witness not ready or queue lag &gt; `ALERT_QUEUE_LAG_THRESHOLD` (default 500); 15‑min suppress; logs once if webhook unset.
   - Files: `services/aegis-api/src/health/{metrics,alerts,error-counters}.ts`; tests `test/ops-metrics.test.ts`, `test/readiness.test.ts`.

### Gate 0 — still founder / not Cursor in this pass

| Item | Status |
|------|--------|
| Rotate leaked secrets / gitleaks history | **You** |
| Merge branch → main; suite green on main | **Not merged**; working tree uncommitted |
| AWS KMS live + `smoke:kms` + REQUIRE_MANAGED_KEY in prod | **Wiring exists**; flag not flipped live — **You** |
| Staging stack smoked | Script/docs exist (`STAGING.md`); **not live-smoked** |
| Neon PITR restore drill | `pnpm launch:restore-check` — **You** |
| Resend domain verified; mail to Gmail + corporate | **You** (`AEGIS_EMAIL_ENABLED=1` when intentional) |
| Legal on site | **You / lawyer** |

---

## Gate 1 — self-serve sandbox (all 10 — code)

| # | Requirement | Implementation notes | Key paths |
|---|-------------|----------------------|-----------|
| 1 | Sign-up with approval | Public form → `POST /v1/public/access-request`; personal domains refused; Ops approve creates sandbox + **Admin invite** (URL always; email if enabled) | Marketing `/request-access`; `services/id/.../platform.ts` approve; Ops access-requests UI |
| 2 | Sandbox tenant type | `tenant_kind=sandbox`, quotas, 30‑day expiry, permanent banner **“Sandbox · synthetic data only”** + day countdown; synthetic guard on bank/source/collector/batch | Migrations `016`–`019`; `console-shell`; `synthetic-guard.ts`; `GET /v1/console/sandbox/status` |
| 3 | Onboarding checklist | Auto-ticks: create_api_key, send_first_event, see_sealed, approve_held, verify_bundle, invite_colleague; shown on `/aegis` home | `onboarding-checklist.ts`; writers on ingest-keys, ingest, traces, approvals, evidence, invite |
| 4 | Built-in test sender | Sandbox-only; scenarios routine / held / override / altered_payment / split_payment; **server signs and delivers** (key not returned) | `sandbox-test-sender.ts`; `POST /v1/console/sandbox/test-events`; UI `aegis/test-events` |
| 5 | Quickstarts + OpenAPI + Postman | curl / TS / Python / Connector Docker docs; CI `pnpm launch:quickstarts`; Postman collection added | `docs/quickstart/`; `salanor-sandbox.postman_collection.json`; `run-quickstarts.mts` |
| 6 | Invites + roles | Admin / Approver / Auditor already in platform-auth; approve path invites requester as Admin; auditor invite in stranger | Members UI; role matrix tests |
| 7 | Sample feed + sample bundle | Sandbox download sample feed; sample evidence bundle after sealed receipt | `GET .../sandbox/sample-feed`, `sample-bundle`; `docs/quickstart/samples/` |
| 8 | Reset my sandbox | `POST /v1/console/sandbox/reset`; refuses non-sandbox; UI button | `sandbox.ts` + get-started/settings UI |
| 9 | Plain-English empty states | Home / cases / approvals copy from `governance_settings.console_copy` with sandbox defaults | `tenant-copy.ts` (API + console) |
| 10 | Automated stranger | `pnpm launch:stranger` → Playwright request + createApp; quality-gate job | `scripts/run-stranger-test.mts`; `tools/launch/stranger-test.spec.ts`; `_raw/stranger-run-latest.json` |

### Gate 1 honesty gaps (known)

- Invite **email** depends on Resend + `AEGIS_EMAIL_ENABLED=1`; without it, invite **URL** is still returned (stranger asserts URL).
- Fresh sandbox may have **no bank pack rules**; held/override scenarios can return `allow` until a pack is applied — UI shows real outcome.
- Postman is a **file + contract check**, not a Newman live run.
- Connector Docker quickstart in CI is largely **doc/contract**, not full image pull in all environments.
- Stranger is API/request-driven; **human UI walk** still recommended (`STRANGER_TEST.md`).
- Migrations **017–019** must be applied on any DB used for demos (`017` wipe coverage, `018` record-only default, `019` sandbox source secret).

### Sealing fix (important)

Sandbox orgs with no policy previously sealed with `policy_id=pol_none` → FK failure → provisional events → no trace → stranger `see-sealed` failed. Fixed by omitting `pol_none` on seal and provisioning a sandbox bridge signing agent (`ensureSandboxSigningAgent`) before seal / test-sender.

---

## Gate 2 — code-only high priority (done)

| Item | Done when | Notes |
|------|-----------|-------|
| Record-only default | New workflows / sandboxes default record-only | Migration `018_record_only_default.sql`; Demo Bank pack keeps `record_only: false` |
| “Decided by” on every case | Unified line on trace / case list / story | `describe-decision.ts` (API + console); fraud override naming |
| Feeds admin screen | List / create / upload ledger files | `apps/web-console/.../aegis/feeds/page.tsx` + nav |
| Realistic rules | Pack behaviour + wording | `demo.banking` v5; `CHN-AGT` channel/time; segment, beneficiary, fraud, AND/OR/NOT already in pack |

### Gate 2 — explicitly not implemented (plan said stop / later)

- Verified step-up (WebAuthn)
- SSO (OIDC/SAML)
- Self-hosted / private-cloud package
- Load test / queue mode numbers
- Public status page
- Retention/legal-hold productization beyond what already exists
- SIEM / core-banking integration notes as a product package

---

## Gate 3 — not in this implementation

Website publish, lawyer agreements, trust-model note, demo video, pricing sentence, one-page pilot needs — **founder / lawyer**. Docs site can be generated later from repo docs.

---

## Related work on the same branch (not Gate 1 checklist, but present)

- **DEMO_RUNBOOK** v2 content in `docs/DEMO_RUNBOOK.md` (presenter runbook; includes seq catch-up + email-off notes).
- **Demo connector seq catch-up:** `demo_seq_catchup` on bank-simulator / demo connectors only; first connection syncs local `last_seq` to remote for demo/sandbox; production connectors unchanged.
- **Outbound email safety:** `isOutboundEmailEnabled` / `isDeliverableMailbox`; governance `email_enabled` defaults **false**; `demo:up` strips Resend unless shell opted in.
- Earlier suite greening: APS-1 ledger SDK fixtures, bank-sim G1/refuse, sandbox wipe tables (`017`), insurance policies scaffold, deprecated `apps/web` test skip, Windows pytest launcher.

---

## Migrations on this branch

| Version | Purpose |
|---------|---------|
| `016_sandbox_tenant` | Sandbox kind, access requests, quotas, expiry (prior) |
| `017_sandbox_wipe_coverage` | Wipe allowlist: `platform_sandbox_audit`, etc. |
| `018_record_only_default` | New workflows default record-only |
| `019_sandbox_source_secret` | Encrypted private key for sandbox test sender |

Apply with normal migrate on local/staging/prod before relying on test sender / record-only defaults.

---

## How to verify (commands)

```bash
# Gate 0/1 focused
pnpm --filter aegis-api exec vitest run test/tenant-isolation.test.ts test/tenant-limits.test.ts test/ops-metrics.test.ts test/sandbox-tenant.test.ts

# Full API suite (serial — shared Postgres)
pnpm --filter aegis-api test

# Stranger (needs DATABASE_URL; email may be off)
pnpm launch:stranger
# → docs/launch/_raw/stranger-run-latest.json

# Quickstarts CI contract
pnpm launch:quickstarts
```

Email must stay off for local runs unless intentionally testing delivery: do **not** set `AEGIS_EMAIL_ENABLED=1` casually.

---

## What the next agent should / should not do

**Do next (if continuing launch):**
1. Commit / split PR(s) on `feature/launch-gate-0-1` if founder asks (large uncommitted tree).
2. Apply migrations 017–019 on staging; smoke staging promote.
3. Help founder with human stranger walk checklist only if asked.
4. Gate 2 remaining items **only when a signed pilot asks** (SSO, WebAuthn, etc.).

**Do not:**
- Re-build Gate 1 surfaces that already exist.
- Turn email on for tests/demo by default.
- Promise self-hosted / SOC 2 / HSM / multi-region from this branch.
- Mark “ready to sell” complete until founder ticks the 12-point checklist including website, lawyer, and human stranger.

---

## Ready-to-sell 12-point map (honest)

| Checklist item | Code? | Live/founder? |
|----------------|-------|---------------|
| Sign-up, approval email, first sign-in from corporate inbox | Form + approve + invite URL | **Email/domain verify = You** |
| Banner, quotas, expiry | Yes | Apply migrations |
| Checklist to verified bundle without CLI | Yes (test sender + verify) | Human walk optional |
| Quickstarts in CI | Yes | Confirm CI on main after merge |
| Invited colleagues + roles | Yes | Live email optional |
| Tenant isolation on release | Yes (64 tests) | Merge to main |
| Managed signing key; secrets rotated | Wiring | **You** |
| Staging, backups, alerts to phone | Hooks + scripts | **You** smoke |
| Decided by + realistic scenarios | Yes | Re-apply pack for CHN-AGT on old tenants |
| Website / security / trust note | No | **You** |
| Lawyer pilot agreement | No | **You** |
| Cost / coverage one-liners | No | **You** |

---

## Evidence pointers

- Stranger: `docs/launch/_raw/stranger-run-latest.json`
- Ready checklist: `docs/launch/READY_TO_SELL.md`
- Ops: `docs/launch/OPERATIONS.md`
- Staging: `docs/launch/STAGING.md`
- Env: `docs/launch/ENV.md`, `.env.example` (email opt-in notes)
- Demo presenter: `docs/DEMO_RUNBOOK.md`
