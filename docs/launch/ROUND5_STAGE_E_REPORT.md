# Round 5 — Stage E report

**Status:** Complete (accepted as API walk + limited browser). Stage F adds CI/attach notes + full-browser follow-up.

## Pre-E fixes (before stranger gate)

### 1. Wipe / `MIGRATION_DATABASE_URL` vs `DATABASE_URL`

Wipe is owner-only on **MIGRATION_DATABASE_URL**; provision and seed use the API (**DATABASE_URL**). When those URLs diverged, Stage D printed “Nothing to wipe” while `demo-bank` still existed on the API database.

Explanation + proof: `docs/launch/_raw/round5-pre-e-wipe-explain.txt`  
Aligned wipe proof: `docs/launch/_raw/round5-pre-e-demo-fresh-wipe.txt` (c3c4db4f… → a47a217c…).

`demo:fresh.mjs` now surfaces owner vs app DB identity, defaults `MIGRATION_DATABASE_URL` from `DATABASE_URL` when unset, and prints honest wipe / id-change lines instead of a fixed “new organisation id” banner.

### 2. Slug → seal (fail-closed)

Demo Bank simulator historically sent agent **slugs**; APS sealing requires resolved `agt_…` ids. Holds stayed provisional and `approval_id` was null.

Fix on `origin/main`: `services/aegis-api/src/bank/handle-event.ts` resolves slug / `agt_…` for every tenant kind (sandbox may mint a bridge agent); never seals as provisional when resolution fails.

Integration proof: `docs/launch/_raw/round5-pre-e-slug-seal-tests.txt` (`real-tenant-slug-seal.integration.test.ts` — 3 tests).

### 3. Stage D raw deliverables (attached by name)

Index: `docs/launch/_raw/round5-pre-e-stage-d-raws-attached.txt`

| Deliverable | Raw |
|-------------|-----|
| `demo:daycheck` | `round5-demo-daycheck.txt` |
| Runbook walk | `round5-stage-d-runbook-walk.txt` |
| Runbook v2 beats | `round5-runbook-v2-beats.txt` |

Also on disk from Stage D / pre-D: `round5-stage-d-demo-fresh.txt`, `round5-upgrade-019-to-020.txt`, `round5-kms-g3-on-main.txt`. Stage D narrative: `docs/launch/ROUND5_STAGE_D_REPORT.md`.

### 4. Docker-unavailable matrix (Stage D honesty)

| Step | Docker required? | When Docker is off |
|------|------------------|-------------------|
| `pnpm demo:fresh` / API + seed | No | Full wipe → provision → 59 signed cases (LOS connector + API). |
| `pnpm demo:daycheck` | No | Stack + org checks OK (raw above). |
| `pnpm demo:runbook-walk` / v2 beats | No | Console + API paths; screenshots under `docs/screens/runbook/`. |
| `pnpm bank:up` | **Yes** (Postgres ledger) | **Partial** — falls back to **in-memory** ledger; simulator stories still run but persistence differs. |
| `pnpm launch:stranger` | No | Uses real DB + in-process API/id apps; optional local Next dev for Chromium. |

Stage D called this out in `ROUND5_STAGE_D_REPORT.md` § Honesty; connector seed in `demo:fresh` does not require Docker.

---

## Stage E — stranger gate

### Pre-run fix: tampered bundle must fail `aegis-verify`

`services/aegis-api/scripts/run-stranger-test.mts` used to append `-TAMPERED` to top-level `case_id`, which **does not** affect receipt signatures or sealed-event refs — verification still passed.

**Fix:** tamper a field the CLI checks (same pattern as Round 4): flip `sealed_events[0].event_hash` (fallback: receipt cite hash or `sig_value_b64`). Local check: intact bundle exit 0; tampered exit 1 with `sealed_event_hash_mismatch`.

### `pnpm launch:stranger`

| Artifact | Path |
|----------|------|
| Full console log (secrets redacted) | `docs/launch/_raw/round5-stage-e-stranger.txt` |
| Step JSON | `docs/launch/_raw/stranger-run-latest.json` — **`ok: true`** |
| Evidence bundle | `docs/launch/_raw/stranger-bundle-latest.json` (and stamped sibling) |
| Tampered bundle | `docs/launch/_raw/stranger-bundle-tampered-*.json` |
| Browser | `docs/launch/_raw/stranger-browser-2026-11-27T12-51-01-007Z/` (7 PNG + `.webm` video) |
| Browser index | `docs/launch/_raw/stranger-browser-latest.json` — **`ok: true`** |

**Exit code:** `0`  
**`allCriticalOk`:** `true` (all steps in `CRITICAL` set green; `chromium-console` is soft-only on failure but passed on the final run).

Notable step — `aegis-verify-tampered-fails`: verify exit **1**, tamper `sealed_events[0].event_hash`, stderr cites `sealed_event_hash_mismatch`.

First run on this machine lacked Playwright Chromium under `PLAYWRIGHT_BROWSERS_PATH`; second run after `pnpm exec playwright install chromium` produced screenshots and video.

---

## API vs browser — what Stage E actually gates

**Release gate = HTTP against in-process `createApp` + id platform app** (`run-stranger-test.mts` header). No live staging URL required.

| Area | Transport | Why not browser-only |
|------|-----------|----------------------|
| Public access request + personal email refused | API | Deterministic; no UI for stranger funnel yet |
| Ops approve + invite URL | id platform API | Same as production ops path |
| Invite signup-accept + session cookie | id API | Password set is security-critical |
| Checklist, ingest key, test sender, traces, approvals | Console API routes | Sealing and held approve are server truth |
| Evidence download + `aegis-verify` + tamper | API + CLI | Offline verify is the product promise |
| Sanctions / altered_payment scenarios | API | Outcome assertions |
| Auditor portal + membership invites | API | Invite tokens |
| Checklist auto-ticks + sandbox reset/reseed | API | Repeatability contract |
| Chromium smoke | **Browser** (local Next on ephemeral port) | Screens/video for founder review — **not** in `CRITICAL` abort set; `note()` only |

During browser smoke, held scenario for UI approve is still **seeded via API** (`context.request.post` test-events); checklist pre-check uses Playwright `request` against API.

---

## Founder decision

Stage E stranger path is green on this laptop (`stranger-run-latest.json` + browser artifacts). **Do not start Stage F** until explicit founder **go**.