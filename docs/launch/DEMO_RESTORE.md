# Rebuild Demo Bank on a laptop

One page. Exact order. No production secrets.

## Prerequisites

- Local Postgres reachable (`DATABASE_URL`, e.g. `postgresql://…@127.0.0.1:5435/aegis`)
- Schema owner URL: `MIGRATION_DATABASE_URL` (same as `DATABASE_URL` on a laptop owner role)
- Uncommitted `.demo-tenant-emails.local.json` (copy from `.demo-tenant-emails.local.example.json`); `organization.slug` must be `demo-bank`
- `PLATFORM_BOOTSTRAP_SECRET` matching the local identity service
- Optional stable ingest secret: `DEMO_BANK_INGEST_KEY` (≥32 chars) so the key survives refresh

## Commands (in order)

```powershell
# 0) Temp on a drive with space (Windows)
$env:TEMP = "D:\PROJECTS\salanor\tmp"
$env:TMP  = $env:TEMP

# 1) Schema through 020
# Check first:
#   SELECT version, applied_at FROM schema_migration ORDER BY version;
pnpm db:migrate

# 2) Start stack (API + ID + console + Postgres as your usual path)
pnpm demo:up
# Or: bank:up / separate terminals for aegis-api, salanor-id, web-console

# 3) Wipe → provision → seed Demo Bank (opt-in wipe MUST be in the shell)
$env:AEGIS_ALLOW_TENANT_WIPE = "1"
pnpm demo:fresh

# 4) Day smoke
pnpm demo:daycheck --raw

# 5) Optional: simulator + click-path screenshots
pnpm bank:up
pnpm demo:runbook-walk
```

## Escalation

Held approvals raise `required_role` to Head of Compliance after the configured window so a stuck hold is not left with only the original band. Demo Bank default: **30 minutes** (`DEMO_TENANT_ESCALATE_AFTER_MS`).

## Safety

- `demo:fresh` only touches slug `demo-bank`.
- Wipe requires `AEGIS_ALLOW_TENANT_WIPE=1` in the **shell** (`.env` alone is not enough).
- **`MIGRATION_DATABASE_URL` must be the same database as `DATABASE_URL`.** If wipe points elsewhere you get “Nothing to wipe” while the API still has Demo Bank, then provision reuses the old org and seed prints “already decided”.
- Never point these commands at staging/production without an explicit owner decision and a matching wipe allow.

## When Docker is unavailable (`pnpm bank:up`)

| Works | Does not work |
|-------|----------------|
| bank-simulator on `:4000` (stories, Red Team API, honest-limit) | Postgres `bank-core` on `:5436` (Docker compose) |
| demo-bureau on `:4100` | Logical replication / CDC against Docker bank-core |
| In-memory core ledger for disbursement permit demos | Persistent bank-core ledger across restarts |
| Aegis Connector signing via `.data/connectors/` keys | Collector CDC smoke that needs Docker Postgres WAL |
| Console + API + Demo Bank runbook / v2 beats (as long as Aegis API is up) | Anything that assumes `BANK_CORE_DATABASE_URL` → Docker |

`bank:up` prints `Partial: Docker unavailable… memory ledger only` and still exits 0 when the simulator binds.
