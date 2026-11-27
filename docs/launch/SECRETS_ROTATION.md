# Secrets rotation (historical `.env_deploy`)

Seven gitleaks hits on an old committed `.env_deploy` (commit `8d0b726…`, later untracked). Treat every value from that file as **compromised**. This page lists **type and service only** — no values.

Source inventory (redacted): `docs/provenance/_raw/gitleaks_history_round3_redacted.txt`.

## The seven findings

| # | Type | Env name (historical) | Service / use |
|---|------|----------------------|---------------|
| 1 | Tenant ingest API key | `INGEST_DEV_KEY` / `AEGIS_INGEST_KEY` | `aegis-api` ingest + bank simulator |
| 2 | Demo signing key id | `DEMO_KEY_ID` | Demo / connector key id (rotate with the key material) |
| 3 | Session signing secret | `AUTH_SECRET` | `salanor-id` cookies / sessions |
| 4 | GitHub OAuth client id | `AUTH_GITHUB_ID` | `salanor-id` OAuth |
| 5 | GitHub OAuth client secret | `AUTH_GITHUB_SECRET` | `salanor-id` OAuth |
| 6 | Platform bootstrap secret | `PLATFORM_BOOTSTRAP_SECRET` (was `BOOTSTRAP_SECRET`) | Ops provision / smoke / wipe authorisation |
| 7 | Transactional email API key | `RESEND_API_KEY` | `salanor-id` / alerts via Resend |

Also rotate anything else that lived in that file even if gitleaks did not flag it (database passwords, bridge master key, receipt signing seed, witness keys).

## Exact rotation steps

### 1. Ingest API key (`aegis-api` + bank simulator)

1. In console **Settings → Keys** (or Ops), create a new ingest key for the affected org; copy once.
2. Store the new value in the secret store / Railway / Vercel env for the simulator and any automation.
3. Revoke or delete the old key in the console.
4. Restart consumers that cached the old bearer.
5. Confirm a test ingest with the new key returns 200; old key returns 401.

### 2. Demo signing key id (+ private key material)

1. Generate a new Ed25519 key pair for the demo connector / LOS source.
2. Register the new `key_id` + public key on the source; retire the old key (revoke).
3. Update local connector state / `DEMO_KEY_ID` in the secret store only (never commit).
4. Send a sealed test event; confirm Live feed seals with the new key.

### 3. `AUTH_SECRET` (`salanor-id`)

1. Generate a new high-entropy secret (≥32 bytes).
2. Set `AUTH_SECRET` on the identity service; deploy.
3. Expect all existing sessions to invalidate; users sign in again.
4. Confirm login + console session cookie work on the new secret.

### 4–5. GitHub OAuth (`AUTH_GITHUB_ID` / `AUTH_GITHUB_SECRET`)

1. In GitHub Developer Settings, create a **new** OAuth App (or rotate the client secret on the existing app).
2. Update callback URLs for staging/production as needed.
3. Set both env vars on `salanor-id`; deploy.
4. Revoke the old client secret in GitHub.
5. Smoke: “Sign in with GitHub” on console and Platform Ops.

### 6. `PLATFORM_BOOTSTRAP_SECRET`

1. Generate a new secret; set on `salanor-id` and any Ops / CI that calls bootstrap APIs.
2. Deploy identity first, then update callers.
3. Confirm `pilot:provision-demo-tenant` / Platform Ops bootstrap paths still authorise; old value must fail.

### 7. `RESEND_API_KEY`

1. In Resend, create a new API key; restrict to the sending domain.
2. Set `RESEND_API_KEY` on identity (and alert sender if separate); deploy.
3. Delete the old Resend key.
4. Keep `AEGIS_EMAIL_ENABLED` unset/`0` on staging unless intentionally testing mail.
5. Send one invite or test email in an environment where email is enabled.

### 8. Bridge master key (`AEGIS_BRIDGE_MASTER_KEY`)

Encrypts connector / sandbox source private keys at rest. Rotating it without re-wrapping existing ciphertext **breaks decrypt** for every stored bridge key.

1. Generate a new master key (≥32 random bytes, base64). Keep the old value until every ciphertext is re-wrapped.
2. Deploy a dual-read window if supported: decrypt with old, encrypt new writes with new (or run a one-shot re-wrap job).
3. For each org with `sandbox_source_secret` / bridge-enabled `signing_key.private_key_ciphertext`: decrypt with old master → encrypt with new → update row.
4. Set `AEGIS_BRIDGE_MASTER_KEY` to the new value on aegis-api; restart.
5. Confirm sandbox test sender and connector seal still work; remove the old master from all secret stores.
6. Never log or commit the master key. Prefer a secrets manager over long-lived `.env` files.

### 9. Receipt signing seed (`AEGIS_RECEIPT_SIGNING_KEY_B64`) / managed key

Software seed signs forensic receipts and decision tokens. Prefer KMS (`AEGIS_RECEIPT_KMS_KEY_ID`) in staging/production.

**Software seed rotation**

1. Generate a new Ed25519 seed; set a new `AEGIS_RECEIPT_KEY_ID` for the new key.
2. Publish the new public key (API publishes on first use / `receipt_signing_key` table).
3. Deploy aegis-api with the new seed + key id. Old receipts keep verifying against the old public key retained in the DB / bundle `keys` map.
4. Do **not** delete the old public key row until no open evidence bundles need it offline.
5. Remove the old seed from secret stores. Set `REQUIRE_MANAGED_KEY=true` once KMS is live.

**KMS rotation**

1. Create a new KMS Ed25519 key (or new key version per AWS guidance).
2. Update `AEGIS_RECEIPT_KMS_KEY_ID` (+ region); deploy.
3. Confirm `/ready` `checks.signing_key.ok` and `pnpm smoke:kms`.
4. Schedule disable/schedule-deletion of the old KMS key only after evidence retention allows.

## After rotation

- Ensure `.env_deploy` is **not** tracked (`git check-ignore -v .env_deploy`).
- Run CI secret scan: `.github/workflows/quality-gate.yml` and `security-sbom.yml` (`gitleaks detect`).
- Local: `pnpm exec gitleaks detect --no-git --config=.gitleaks.toml --source=.` (if CLI installed under `.tools/gitleaks`).

## CI

Secret scan is already wired:

- `.github/workflows/quality-gate.yml` — gitleaks on the tree
- `.github/workflows/security-sbom.yml` — `secret-scan` job
