# Round 5 — Stage C report

**Status:** Complete. Waiting for founder go before Stage D.

## Pre-C (accepted with Stage B)

1. **Altered payment amounts** — approve **RWF 1,200,000**, attempt **RWF 9,000,000** (clearly higher). Tests + Test Events copy updated.  
   Raw: `docs/launch/_raw/round5-stage-c-altered-refusal.txt`
2. **Staging prerequisites + `/ready`** — `STAGING.md` states receipt signing (KMS or software seed) is required or altered-payment fails closed. `/ready` `checks.signing_key` includes `required_for_altered_payment`; staging/production are **not ready** without a key. Script: `pnpm launch:ready-check`.
3. **Migrations since 015** (016–020):

| Migration | What it changes |
|-----------|-----------------|
| `016_sandbox_tenant` | `tenant_kind` (real/demo/sandbox), sandbox expiry/quotas, access requests, onboarding checklist |
| `017_sandbox_wipe_coverage` | Extends tenant wipe table list (tokens, exceptions, …); access-request org FK `ON DELETE SET NULL` |
| `018_record_only_default` | New `governed_workflow` rows default `record_only=true` (Demo Bank pack still false) |
| `019_sandbox_source_secret` | `organization.sandbox_source_secret` (encrypted test-sender key) |
| `020_sandbox_reset` | `platform_reset_sandbox()` — console Reset sandbox (keeps org + memberships) |

Raw list: `docs/launch/_raw/round5-stage-c-migrations-016-020.txt`

## Demo Bank restore

`pnpm demo:fresh` against local `DATABASE_URL` (owner = same URL). Seeded 59 history cases.  
Raw: `docs/launch/_raw/round5-demo-bank-restore.txt` (ingest key redacted).

## Stage C deliverables

### `/ready` definition

| Check | Meaning |
|-------|---------|
| `database` | `DATABASE_URL` reachable |
| `signing_key` | Receipt key configured + reachable (KMS probe when used). Required on `AEGIS_ENV=staging\|production`. Flagged for altered-payment. |
| `witness` | Worker heartbeat within max age |
| `tsa` | Trusted-time authority (unreachable = warning only) |
| `workers[]` | witness, housekeeping, compliance (configurable) |

Local without workers → `NOT_READY` (expected).  
Raw: `docs/launch/_raw/round5-stage-c-ready-check.txt`  
Tests: `services/aegis-api/test/readiness.test.ts` (includes staging without key → 503).

### Migrations empty + demo copy

- Empty DB: applied 001→020 — `round5-stage-c-migrate-empty.txt` (`status=0`)
- Demo copy (TEMPLATE `aegis`): skipped 001→020 — `round5-stage-c-migrate-demo-copy.txt` (`status=0`)

### STAGING.md dry-run

Doc corrected: prerequisites, env name table, ready-check, release fail-closed. Local second-DB migrate verified (above). Email remains off unless `AEGIS_EMAIL_ENABLED=1`.

### `launch:release-staging` fail closed

Without `STAGING_API_BASE` → exit 2, `FAIL_CLOSED` (no `OK_TO_PROMOTE`).  
Raw: `docs/launch/_raw/round5-stage-c-release-staging-fail.txt`  
Script now also runs ready-check before smoke.

### Secrets rotation + CI scan

- `docs/launch/SECRETS_ROTATION.md` — seven `.env_deploy` findings by type/service + rotation steps (no values)
- Gitleaks already in `.github/workflows/quality-gate.yml` and `security-sbom.yml`

---

Stage C is done. Say **go** for Stage D (demo safety / `demo:fresh` / runbook).
