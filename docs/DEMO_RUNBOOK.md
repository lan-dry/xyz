# Demo runbook (v2)

How to show Aegis to a risk, compliance, or operations person in under 20 minutes.

## Before the call

The first time a simulator or local demo connector connects to a demo or sandbox tenant, it adopts that tenant's sequence if its local counter is behind, logs “Synced local sequence to remote (was X, now Y). Continuing.”, and the first story continues. A later clash (two connectors writing the same source) is still refused. A real tenant is never auto-synced.

Approval and invite email is off. `demo:up` does not send, and addresses at demo.test are never delivered. Turn mail on only when you mean to: Governance → Email, plus `AEGIS_EMAIL_ENABLED=1` in the shell.

1. Start the local stack (or use staging):
   - `pnpm bank:up` (or the equivalent for staging)
   - Confirm API, identity, console, and bank simulator are up
2. Have the demo tenant ready (Demo Bank personas). Rebuild: see `docs/launch/DEMO_RESTORE.md`.
3. Open two browser windows:
   - Console: `http://localhost:3000` (or staging URL)
   - Bank simulator: `http://localhost:4000`

## What you will show

A loan or payment that needs a person, the sealed record that proves what happened, and the evidence file an auditor can check without trusting the system.

## v2 beats (Demo Bank)

Save a screenshot of each beat under `docs/screens/runbook/v2/` (or run `pnpm demo:runbook-v2-beats`).

| Beat | What you do | What they should see |
|------|-------------|----------------------|
| **Routine** | Simulator / Test Events: within-limit loan or payment | Allowed; case sealed; no approval queue |
| **Exception** | Override / exception path on a held payment | Hold → manager path with a documented reason |
| **Sanctions release** | Sanctions hard-stop story | Only **Head of Compliance** can release; who/why on the case |
| **Auditor check** | Download evidence bundle → Verify page (and optional `aegis-verify`) | Checks pass offline; auditor need not log in to approve |
| **Honest limit** | Red Team / honest-limit: false but signed value | Stays **G1**, labelled as a source claim — say what raises to G2/G3 |

## Steps (full room walk)

1. **Sign in as the officer**  
   Use the officer persona. Show the live feed is empty or quiet.

2. **Routine — loan that stays under the limit**  
   In the simulator, run the “within limit” story.  
   Switch to the console. Show the case appears, the decision is allowed, and the receipt is sealed.

3. **Exception — loan that needs a person**  
   In the simulator, run the “needs manager” / override story.  
   In the console, show the case is held.  
   Sign in as the manager (or use the approval link). Approve it with a reason.  
   Show the case is now approved and the receipt includes who approved it.

4. **Sanctions release**  
   Run the sanctions hit. Show the hard stop. Officer/manager cannot release.  
   Sign in as Head of Compliance; release with a documented reason. Point to who/why on the case.

5. **Auditor check**  
   Open the case. Point to what happened, what data was seen, which rule applied, whether a person approved.  
   Download the evidence bundle. Open the Verify page and drop the file. Show it passes. Optionally run `pnpm aegis-verify --bundle …`.

6. **Honest limit**  
   From the simulator Red Team / honest-limit control, send a false but signed value.  
   Show the case stays G1 and is labelled as a source claim. Say aloud what would raise it to G2/G3.

7. **Optional: red-team panel**  
   If the person is technical, run one or two more attacks. Show ungated action refused and recorded.

## Escalation (what it does)

If nobody decides a hold within the configured window, Aegis **raises the required role** to Head of Compliance so the case is not stuck forever with only the original band. Demo Bank default is **30 minutes** (`DEMO_TENANT_ESCALATE_AFTER_MS`). This uses the real clock — there is no demo time travel.

## What to say if they ask

- “This is not a loan system. It sits next to the system that already makes the decision. It records what was decided, what data was used, and who approved it, in a way that cannot be changed later.”
- “The bank keeps its own systems. Aegis only receives the event and returns a signed receipt.”
- “An auditor can check the file without logging into Aegis.”

## After the call

- Note what they asked and where they got stuck.
- If they want a sandbox, use the access-request flow and approve it from Ops.

## Local commands

- Rebuild Demo Bank: `docs/launch/DEMO_RESTORE.md`
- Start everything: `pnpm bank:up`
- Day smoke: `pnpm demo:daycheck`
- Walk the runbook automatically: `pnpm demo:runbook-walk`
- v2 beat screenshots: `pnpm demo:runbook-v2-beats`
- Quickstarts: `pnpm launch:quickstarts`
