# Round 5 — Stage A report

**Status:** Complete. Waiting for founder go before Stage B.  
**Date:** 2026-11-27  
**Destructive DB actions:** None. Tests used the existing disposable/integration DB path only (no schema reset, no wipe of local `aegis` / Demo Bank).

## What changed

Self-serve organisation creation can no longer open a **real** tenant without Ops.

| Control | Behaviour |
|---------|-----------|
| `ALLOW_SELF_SERVE_REAL_ORG` | Default **off**. When off, create/register refuse with a clear message. |
| When flag **on** | Create/register/OAuth signup create **sandbox** only (quotas, 30-day expiry, synthetic path). Never `tenant_kind=real`. |
| Ops | `POST /v1/id/platform/organizations` still creates real (or demo/test) tenants. Access-request approve still creates sandboxes. |
| UI | Switcher “Create organization”, settings create form, and signup form are hidden unless the flag is on (console uses `/auth/me` capabilities; signup uses `NEXT_PUBLIC_ALLOW_SELF_SERVE_REAL_ORG`). |
| Rate limit | `ORG_CREATE_RATE_LIMIT_PER_USER_PER_DAY` (default 3) on self-serve create/register. |

## Who can create which tenant kind

Plain words (full table: `docs/launch/_raw/round5-stage-a-routes.json`):

1. **Sandbox** — Ops approves an access request; or (only if the flag is on) a signed-in user hits Create organisation / register / first-time OAuth.  
2. **Real** — Ops provision only (`platform:provision`). Not available to ordinary console users.  
3. **Demo / test** — Ops provision flags only.  
4. **Sandbox → real** — Refused (`assertCanSetTenantKind`). A console admin can only enable sandbox on a real org, never the reverse.

## Tests (raw output)

| File | Result |
|------|--------|
| `docs/launch/_raw/round5-stage-a-tests.txt` | 8 passed (flag unit + HTTP gate: refuse when off; sandbox when on; rate limit 429; kind immutable) |
| `docs/launch/_raw/round5-stage-a-sandbox-kind.txt` | 12 passed (includes sandbox → real refused) |
| `docs/launch/_raw/round5-stage-a-routes.json` | Route matrix |

## Founder check (manual, optional)

With the flag unset (default): open the org switcher — “Create organization” should be gone. `POST /v1/id/orgs/create` with a session cookie should return 403 `self_serve_org_disabled`.

## Stop

Stage A is done. Say **go** for Stage B (altered payment / sanctions presentation).
