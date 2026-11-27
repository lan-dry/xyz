# Round 5 — Stage F report

**Status:** In progress (docs + commit hygiene). Stop after PR URL for founder review.

## Pre-F attachments (Stage E accepted as API + limited browser)

### 1. Attachments + CI gate

| Artifact | Path |
|----------|------|
| Stage E report | `docs/launch/ROUND5_STAGE_E_REPORT.md` |
| Slug-seal test raw | `docs/launch/_raw/round5-pre-e-slug-seal-tests.txt` |
| Stranger run JSON | `docs/launch/_raw/stranger-run-latest.json` (`ok: true`) |
| Stranger console log | `docs/launch/_raw/round5-stage-e-stranger.txt` |

**Does `pnpm launch:stranger` block a release in CI?** **Yes.**

- Workflow: `.github/workflows/quality-gate.yml`
- Job step: **“Gate 1 stranger path (sign-up → checklist → verify → reset)”**
- Command: `pnpm launch:stranger`
- CI sets `STRANGER_SKIP_BROWSER=1` (API path is the release gate; Chromium console smoke is skipped for speed/stability)
- Failure of that step fails the quality-gate workflow (non-zero exit when critical steps fail)

### 2. Stranger-test steps that still use API calls (and why)

Accepted Stage E = **API walk** + **limited Chromium pass**, not a full UI funnel.

| Step | Transport | Why API (not browser) |
|------|-----------|------------------------|
| Personal email refused | `POST /v1/public/access-request` | Deterministic refuse; no dedicated marketing UI in this gate |
| Work email access request | same | Same public API the form posts to |
| Ops approve + invite URL | id platform `…/access-requests/:id/approve` | Ops surface is platform admin API |
| Invite accept / set password | id `signup-accept` | Security-critical; cookie session |
| Checklist / sandbox status | console API | Server truth for onboarding ticks |
| Create ingest API key | console API | Secret returned once |
| Test sender: routine, held, sanctions, altered | console `/sandbox/test-events` | Sealed outcomes must assert server-side |
| See sealed case / approve held | console traces + approvals API | Approval hash + role checks |
| Evidence download | console evidence-bundle | Bundle bytes for verify |
| `aegis-verify` + tamper | CLI on downloaded JSON | Offline product promise |
| Auditor portal + membership invite | console / id invites | Invite tokens |
| Checklist auto-ticks + sandbox reset | console API | Repeatability contract |
| Chromium (get-started, approvals, cases, verify, test-events, members) | **Browser** | Screens/video only; held case for UI approve still **seeded via API** |

### 3. Follow-up — full browser stranger path (not blocking Stage F)

**Scope still to automate in Chromium (no API shortcuts):**

1. Marketing/request-access form (personal refuse + work submit)  
2. Platform Ops approve UI + copy invite  
3. Invite accept page → password  
4. Console home / get-started  
5. Settings → create API key in UI  
6. Test Events: routine, held, sanctions, altered  
7. Approvals UI approve held  
8. Download evidence bundle from case UI  
9. Verify page drop + pass; drop tampered copy + fail  
10. Invite approver + auditor; auditor session cannot approve  
11. Reset sandbox from console UI  

**Estimate:** **2–3 focused days** (Playwright fixtures for marketing + Ops + console, stable selectors, video artifact in CI, flake budget). Optional stretch to **~1 week** if CI must run the full browser path on every PR without `STRANGER_SKIP_BROWSER`.

Track as: **“Full browser stranger path (Stage E follow-up)”** — keep `launch:stranger` API gate as release blocker until that lands.

---

## Stage F. Commit hygiene

See remainder of this file after commits / PR (updated when push completes).

## READY_TO_SELL

Updated honestly after Round 5 evidence (see `docs/launch/READY_TO_SELL.md`).
