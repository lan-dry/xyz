# Ready to sell — 12-point checklist

Honest status after **Round 5 Stages A–E** (API stranger gate green; full browser funnel still follow-up). **Code on this branch ≠ live staging promote, managed keys, lawyer, or website.**

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 | Single launch branch / provenance merged | **Partly verified** | Working on `staging` / Round 5 PR into `staging`. Tip `feature/provenance-g3-kms` vs `main`: `_raw/g3-kms-vs-main.json`. KMS + G3 paths on `origin/main` (raw: `_raw/round5-kms-g3-on-main.txt`) |
| 2 | Tenant isolation tests in CI path | **Verified** (code + CI) | `tenant-isolation.test.ts`; `.github/workflows/quality-gate.yml` runs `pnpm --filter aegis-api test` |
| 3 | Rate limits + clear 429 + usage page | **Verified** (code) | Per-org ingest + export limits; sandbox daily/storage refuse; `/aegis/usage` |
| 4 | Staging promote gate | **Not verified** (live) | `pnpm launch:release-staging` fail-closed without `STAGING_API_BASE` (raw: `_raw/round5-stage-c-release-staging-fail.txt`). Staging stack smoke = founder |
| 5 | Monitoring / ops page | **Partly verified** | `/metrics` + `/v1/ops/status` require ops token; alerts coded. Webhook/phone delivery = founder |
| 6 | Backup restore drill | **Not verified** | Founder: `pnpm launch:restore-check` |
| 7 | Managed key default / REQUIRE_MANAGED_KEY | **Partly verified** | Guards + `/ready` signing_key; live KMS flip = founder after `pnpm smoke:kms` |
| 8 | Secrets hygiene / ENV.md | **Partly verified** | `ENV.md`; `SECRETS_ROTATION.md` (incl. bridge master + receipt seed); gitleaks in quality-gate |
| 9 | Sandbox tenant + Ops + expiry | **Verified** (code + migrate evidence) | Migrations **016–020**; upgrade 019→020 raw `_raw/round5-upgrade-019-to-020.txt`; banner; synthetic guard; reset (020) |
| 10 | Sign-up approval + email verify | **Partly verified** | `/request-access` → Ops approve → invite; personal email refused in stranger. **Missing:** email verification before first sign-in (mail path optional until `AEGIS_EMAIL_ENABLED=1`; not enforced as a gate) |
| 11 | Onboarding + test sender + quickstarts | **Verified** (code + CI) | Checklist; test sender scenarios; `pnpm launch:quickstarts` in quality-gate |
| 12 | Stranger test | **Partly verified** | `pnpm launch:stranger` **blocks CI** (`.github/workflows/quality-gate.yml`, `STRANGER_SKIP_BROWSER=1`). Local API + limited Chromium: `_raw/stranger-run-latest.json`, `_raw/stranger-browser-latest.json`. Report: `ROUND5_STAGE_E_REPORT.md`. **Missing:** full browser funnel; outsider (human stranger) write-up |

## Gate 2 (code-only)

| Item | Status |
|------|--------|
| Record-only default for new workflows | **Done** (018). Sandbox pack stays **enforce** |
| “Decided by” on cases / traces | **Done** |
| Feeds admin upload screen | **Done** |
| Realistic bank rules | **Done** (`demo.banking` + override/alter/split) |
| Altered payment = decision-token mismatch | **Done** (Round 5 B/C; approve 1.2M / attempt 9M) |
| Demo Bank escalation | **Done** (default **30 min**, `DEMO_TENANT_ESCALATE_AFTER_MS`) |
| Seal fail-closed (slug → agt_…) | **Done** (all tenant kinds; no silent provisional) |

## Enforce vs record-only (sandboxes)

- **Record-only:** evaluate + seal “would have held/stopped”; do **not** block. Default for **new** workflows (018).
- **Enforce:** holds/stops pause for a person. Sandbox starter pack and Demo Bank pack use enforce on purpose.

## Founder manual steps (exact)

1. Apply migrations through **020** on staging/production (check: `SELECT version, applied_at FROM schema_migration ORDER BY version;` — staging was at **019**): `MIGRATION_DATABASE_URL=… pnpm db:migrate`. Keep wipe URL = app DB.
2. Staging stack + `pnpm launch:release-staging` (needs `STAGING_API_BASE` + ready signing key).
3. `REQUIRE_MANAGED_KEY=true` only after `pnpm smoke:kms`.
4. Set `OPS_METRICS_TOKEN` (Bearer / X-Ops-Token).
5. `ALERT_WEBHOOK_URL` (+ optional `ALERT_5XX_SPIKE_THRESHOLD`) to a phone channel.
6. Resend with `AEGIS_EMAIL_ENABLED=1` when you mean to send.
7. `pnpm launch:restore-check` with Neon PITR.
8. Optional human stranger write-up; **full browser stranger path** still open (~2–3 days eng).
9. Legal review of sandbox terms / synthetic banner.
10. DNS + TLS for staging; lawyer / DPA for first design partner.
11. Delete disposable Neon branch `r5-upgrade-019-to-020` when finished reviewing upgrade proof.

## Not in this pass (by design)

SSO, self-hosted package, WebAuthn, load test, public status page, website, pricing, trust-model lawyer note, **full Chromium stranger funnel in CI**.
