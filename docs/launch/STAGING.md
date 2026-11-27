# Staging environment

A second full stack: own database, own keys, own domains. Production is never pointed at staging secrets.

## Prerequisites (must be true before stranger tests)

| Requirement | Why |
|-------------|-----|
| Separate Postgres (Neon project/branch) | Never share production data |
| `AEGIS_ENV=staging` | Staging boot / readiness rules |
| **Receipt signing key** — `AEGIS_RECEIPT_KMS_KEY_ID` (preferred) **or** `AEGIS_RECEIPT_SIGNING_KEY_B64` + `AEGIS_RECEIPT_KEY_ID` | Without it, evidence bundles do not seal and the **altered-payment** sandbox scenario **fails closed** (`decision_token_unavailable`). `/ready` reports `checks.signing_key` and is **not ready** on staging when unset. |
| Bridge master key `AEGIS_BRIDGE_MASTER_KEY` | Sandbox test sender / seal |
| Workers running (witness, housekeeping, compliance) | `/ready` heartbeats |
| Email off unless `AEGIS_EMAIL_ENABLED=1` | Staging must not mail real people by accident |

Confirm with:

```bash
pnpm launch:ready-check
# or: curl -sS "$STAGING_API_BASE/ready" | jq .
```

## What to create

| Piece | Staging example |
|-------|-----------------|
| Neon / Postgres | Separate project or branch |
| Railway `aegis-api` | `staging-api.salanor.com` |
| Railway `aegis-witness` | No public URL |
| Railway `salanor-id` | `staging-id.salanor.com` |
| Vercel console | `staging-app.salanor.com` |
| Vercel Platform Ops | Staging ops project (or local `:3003` pointed at `staging-id`) — **not** `ops.salanor.com` |
| Marketing / request-access | **Not** a separate staging site. `www.salanor.com/request-access` is production and only works when Vercel has `AEGIS_API_URL` set to the **production** API. For staging stranger tests, submit directly to the staging API (below) or run marketing locally with `AEGIS_API_URL=https://staging-api.salanor.com`. |
| Receipt / witness keys | Distinct from production (**required** — see prerequisites) |

## Staging access-request

Production marketing (`www.salanor.com/request-access`) always posts to the **production** API when `AEGIS_API_URL` is production. Do **not** point that site at staging.

### Option A — curl the staging API (always works)

```bash
curl -sS -X POST https://staging-api.salanor.com/v1/public/access-request \
  -H "content-type: application/json" \
  -d "{\"work_email\":\"you@yourcompany.com\",\"company\":\"Acme\",\"role\":\"Risk\",\"country\":\"US\",\"use_case\":\"Stranger test on staging\",\"website\":\"\"}"
```

### Option B — local marketing UI against staging API

```bash
cd apps/web-marketing
# Windows PowerShell:
$env:AEGIS_API_URL = "https://staging-api.salanor.com"
pnpm dev
# open http://localhost:3001/request-access (or the port Next prints)
```

The form posts to `/api/access-request`, which proxies to `$AEGIS_API_URL/v1/public/access-request`.

Then approve in **staging** Platform Ops (Access requests), copy the invite URL, and continue in a private window on `staging-app.salanor.com`.

Copy variable **names** from `ENV.md`. Use new values only.

## Environment variables staging needs (names only)

| Name | Service |
|------|---------|
| `DATABASE_URL` | aegis-api, salanor-id (staging DB) |
| `MIGRATION_DATABASE_URL` | migrate / wipe (owner) |
| `AEGIS_ENV` | `staging` |
| `AEGIS_RECEIPT_KMS_KEY_ID` or `AEGIS_RECEIPT_SIGNING_KEY_B64` + `AEGIS_RECEIPT_KEY_ID` | aegis-api (**required**) |
| `AEGIS_BRIDGE_MASTER_KEY` | aegis-api |
| `CONSOLE_ORIGIN` / `CONSOLE_PUBLIC_URL` | staging-app origin |
| `PLATFORM_BOOTSTRAP_SECRET` | salanor-id / Ops |
| `AUTH_SECRET` | salanor-id |
| `AEGIS_API_URL` / `AEGIS_API_BASE` | console, id, smoke |
| `STAGING_API_BASE` | `launch:release-staging` / `launch:ready-check` |
| `AEGIS_EMAIL_ENABLED` | leave unset/`0` unless testing mail |
| `RESEND_API_KEY` | only if email enabled |
| `AEGIS_REQUIRED_WORKERS` | default witness,housekeeping,compliance |
| Witness / TSA vars | as in `ENV.md` when used |

## Release script

```bash
pnpm launch:release-staging
```

Runs: **`launch:ready-check`** against `STAGING_API_BASE`, then `smoke:production`.  
Prints `OK_TO_PROMOTE` only when **every** check passes. Fail closed otherwise (missing base URL, not ready, or smoke fail). Does **not** deploy production.

Required env for the script:

- `STAGING_API_BASE` (e.g. `https://staging-api.salanor.com`)
- Smoke vars pointed at staging (same names as production smoke)

## Local dry-run (second database)

Verified on the laptop cluster (not production Neon):

1. Create `aegis_migrate_empty` and `aegis_migrate_demo_copy` (TEMPLATE of local `aegis`).
2. Migrate both — logs: `docs/launch/_raw/round5-stage-c-migrate-empty.txt`, `round5-stage-c-migrate-demo-copy.txt`.
3. `pnpm launch:ready-check` — local often `NOT_READY` (missing worker heartbeats); staging with workers + receipt key must be `READY`.
4. `pnpm launch:release-staging` without `STAGING_API_BASE` → `FAIL_CLOSED` (see `docs/launch/_raw/round5-stage-c-release-staging-fail.txt`).

## Rule

Never set production `DATABASE_URL` or production KMS key id on the staging service.
