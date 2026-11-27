# Quickstart — PowerShell

Prerequisites: sandbox org, ingest API key, API base URL.

PowerShell's `curl` is an alias for `Invoke-WebRequest`. Prefer `Invoke-RestMethod`, or call `curl.exe` explicitly.

```powershell
$AegisApiBase = "https://api.salanor.com"   # or staging / http://localhost:8088
$AegisIngestKey = "aegis_…"                 # sandbox ingest key

# 1) Health (local may be not_ready if witness/housekeeping workers are not running)
Invoke-RestMethod -Uri "$AegisApiBase/ready" | ConvertTo-Json -Depth 6

# 2) Send a governed bank event (unsigned ingest path — G0)
# Prefer source-signed envelopes (G1) via the Connector quickstart.
$body = @{
  schema_version   = 1
  case_id          = "SBX-PS-001"
  idempotency_key  = "ps-demo-1"
  event_type       = "loan_decision"
  product          = "retail_loan"
  emitted_at       = (Get-Date).ToUniversalTime().ToString("o")
  actor            = @{ type = "system"; id = "powershell-quickstart" }
  attributes       = @{
    amount               = 1200000
    currency             = "RWF"
    beneficiary_account  = "ACCT-DEMO-001"
    applicant_name       = "Sandbox Test"
  }
  trace_id         = "tr_ps_1"
} | ConvertTo-Json -Depth 6

# Write JSON to a file so quoting stays reliable on Windows.
$payloadPath = Join-Path $env:TEMP "aegis-ps-quickstart.json"
Set-Content -Path $payloadPath -Value $body -Encoding utf8

Invoke-RestMethod `
  -Method Post `
  -Uri "$AegisApiBase/v1/aegis/bank/events" `
  -Headers @{ Authorization = "Bearer $AegisIngestKey" } `
  -ContentType "application/json; charset=utf-8" `
  -InFile $payloadPath
```

Or with `curl.exe` and the same file:

```powershell
curl.exe -sS -X POST "$AegisApiBase/v1/aegis/bank/events" `
  -H "Authorization: Bearer $AegisIngestKey" `
  -H "Content-Type: application/json" `
  --data-binary "@$payloadPath"
```

3. Open the case in the console → download evidence bundle.  
4. Verify: `pnpm aegis-verify --bundle path\to\bundle.json` (or the Verify page).
