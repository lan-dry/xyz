# Round 5 — Stage D report

**Status:** Complete. Waiting for founder go before Stage E.

## Pre-D (accepted before Stage D)

### 1. Upgrade to migration 020 from production/staging level

**Check query (any environment):**

```sql
SELECT version, applied_at FROM schema_migration ORDER BY version;
```

Staging Neon (`plain-lake-21694004`, default branch) was at **`019_sandbox_source_secret`** (no 020).  
Disposable branch `r5-upgrade-019-to-020` seeded sample rows (`organization` sandbox + `sandbox_source_secret`, `sandbox_access_request`, `platform_sandbox_audit`), then `pnpm db:migrate` applied **`020_sandbox_reset`**. `platform_reset_sandbox` refused a real org and reset the sample sandbox.

Raw: `docs/launch/_raw/round5-upgrade-019-to-020.txt`

### 2. Demo Bank escalation delay = 30 minutes

Held approvals raise `required_role` to **Head of Compliance** after `escalate_after_ms` so a stuck hold is not left with only the original band. Uses the **real clock** (no demo time travel).

- Default: **30 minutes** (`1800000` ms) via `DEMO_TENANT_ESCALATION.afterMs`
- Override: `DEMO_TENANT_ESCALATE_AFTER_MS`
- Documented in `docs/launch/ENV.md`, `docs/DEMO.md`, `docs/DEMO_RUNBOOK.md`
- `demo:fresh` pack apply: “escalate after **30 min** to head_of_compliance”

### 3. KMS signer + G3 collector on `origin/main`

| Piece | Path on `origin/main` |
|-------|------------------------|
| KMS Ed25519 receipt signer | `services/aegis-api/src/crypto/kms-ed25519.ts` |
| G3 / collector match | `services/aegis-api/src/reconciliation/collector-match.ts` |
| Collector package | `packages/aegis-collector-pg/` |

Raw: `docs/launch/_raw/round5-kms-g3-on-main.txt`

### 4. SECRETS_ROTATION — bridge master + receipt seed

`docs/launch/SECRETS_ROTATION.md` §§8–9: safe rotation for `AEGIS_BRIDGE_MASTER_KEY` and `AEGIS_RECEIPT_SIGNING_KEY_B64` / KMS (no values).

### 5. Staging request-access

`docs/launch/STAGING.md`: Option A curl staging API; Option B local marketing UI with `AEGIS_API_URL=https://staging-api.salanor.com`.

### 6. READY_TO_SELL migration range

Item 9 and founder step 1: migrations **016–020**, check query + apply through `020_sandbox_reset`.

---

## Stage D deliverables

### `demo:fresh`

Wipe → provision → seed Demo Bank. Pack escalation **30 min**. Seeded 59 history cases.  
Raw: `docs/launch/_raw/round5-stage-d-demo-fresh.txt` (ingest key redacted).

**Fix shipped with Stage D:** Demo Bank simulator sent agent **slugs**; APS seal required `agt_…`, so holds were provisional and `approval_id` was null. `handle-event.ts` now resolves slug → agent for `is_demo` / `tenant_kind=demo` (sandbox path unchanged).

### `demo:daycheck`

New script + `pnpm demo:daycheck`. Stack + Demo Bank org + escalation rules + memberships.  
Raw: `docs/launch/_raw/round5-demo-daycheck.txt` — **daycheck OK**.

### `demo:runbook-walk`

Raw: `docs/launch/_raw/round5-stage-d-runbook-walk.txt` — **Runbook walk OK** (screens under `docs/screens/runbook/`).

### Runbook v2 beats + screenshots

Beats: routine, exception, sanctions release, auditor check, honest limit.  
Script: `pnpm demo:runbook-v2-beats`.  
Screens: `docs/screens/runbook/v2/01-routine.png` … `05-honest-limit-live.png`.  
Raw: `docs/launch/_raw/round5-runbook-v2-beats.txt` — **v2 beats OK**.

### `DEMO_RESTORE.md`

`docs/launch/DEMO_RESTORE.md` — exact laptop rebuild order.

### Runbook doc

`docs/DEMO_RUNBOOK.md` updated to **v2** (beats table + escalation explanation).

---

## Honesty / partials

- Local `/ready` remains **not_ready** without witness/housekeeping/compliance workers (expected on a laptop).
- `bank:up` Partial: Docker unavailable → in-memory ledger (stories still ran).
- Disposable Neon upgrade branch `r5-upgrade-019-to-020` was left in project `plain-lake-21694004` for founder review/delete; **default staging branch was not migrated** (still 019 until founder applies 020).

---

Stage D is done. Say **go** for Stage E (browser stranger test).
