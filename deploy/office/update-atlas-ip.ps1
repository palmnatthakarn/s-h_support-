# Keep this PC's public IP on the MongoDB Atlas project access list.
# Runs at logon (resurrect.cmd) and every 15 minutes (Task Scheduler). See README.md.
#
# Needs deploy\office\.env (git-ignored, filled in by hand - never commit or paste it):
#   ATLAS_PROJECT_ID=<24-hex project id>
#   ATLAS_CLIENT_ID=<service account client id>
#   ATLAS_CLIENT_SECRET=<service account client secret>
# The service account only needs the "Project Network Access Manager" role on that project.
#
# Entries this script adds carry the comment "office-auto". When the IP changes it adds the
# new one, then removes older "office-auto" entries. Entries added by hand are never touched.
param([switch]$Force)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$tag = 'office-auto'
$envFile = Join-Path $PSScriptRoot '.env'
$stateFile = Join-Path $env:USERPROFILE '.pm2\atlas-ip.txt'
$logFile = Join-Path $env:USERPROFILE '.pm2\atlas-ip.log'

function Write-Log([string]$msg) {
  $line = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg
  Add-Content -Path $logFile -Value $line -Encoding utf8
  Write-Host $line
}

try {
  if (-not (Test-Path $envFile)) { throw "missing $envFile" }
  $cfg = @{}
  foreach ($l in Get-Content $envFile) {
    if ($l -match '^\s*([A-Z_]+)\s*=\s*(.*?)\s*$') { $cfg[$Matches[1]] = $Matches[2] }
  }
  foreach ($k in 'ATLAS_PROJECT_ID', 'ATLAS_CLIENT_ID', 'ATLAS_CLIENT_SECRET') {
    if (-not $cfg[$k]) { throw "$k is empty in $envFile" }
  }

  # Right after logon the network may not be up yet (2026-12-14: DNS failed at 08:21 and the
  # backend could not reach Atlas until the next 15-minute run) -> retry for about a minute.
  $ip = $null
  for ($try = 1; -not $ip; $try++) {
    try { $ip = (Invoke-RestMethod -Uri 'https://api.ipify.org' -TimeoutSec 15).ToString().Trim() }
    catch { if ($try -ge 6) { throw }; Start-Sleep -Seconds 10 }
  }
  if ($ip -notmatch '^\d{1,3}(\.\d{1,3}){3}$') { throw "unexpected public IP answer: $ip" }

  $last = if (Test-Path $stateFile) { (Get-Content $stateFile -Raw).Trim() } else { '' }
  if ($ip -eq $last -and -not $Force) { exit 0 }

  # Service account -> short-lived bearer token
  $basic = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("$($cfg.ATLAS_CLIENT_ID):$($cfg.ATLAS_CLIENT_SECRET)"))
  $tok = Invoke-RestMethod -Method Post -Uri 'https://cloud.mongodb.com/api/oauth/token' `
    -Headers @{ Authorization = "Basic $basic"; Accept = 'application/json' } `
    -ContentType 'application/x-www-form-urlencoded' -Body 'grant_type=client_credentials' -TimeoutSec 30
  $h = @{ Authorization = "Bearer $($tok.access_token)"; Accept = 'application/vnd.atlas.2023-01-01+json' }
  $base = "https://cloud.mongodb.com/api/atlas/v2/groups/$($cfg.ATLAS_PROJECT_ID)/accessList"

  $body = ConvertTo-Json -InputObject @(@{ ipAddress = $ip; comment = $tag }) -Compress
  Invoke-RestMethod -Method Post -Uri $base -Headers $h -ContentType 'application/vnd.atlas.2023-01-01+json' -Body $body -TimeoutSec 30 | Out-Null
  Write-Log "added $ip (was '$last')"

  $list = Invoke-RestMethod -Uri "$($base)?itemsPerPage=500" -Headers $h -TimeoutSec 30
  foreach ($e in $list.results) {
    if ($e.comment -eq $tag -and $e.ipAddress -and $e.ipAddress -ne $ip) {
      Invoke-RestMethod -Method Delete -Uri "$base/$([Uri]::EscapeDataString($e.ipAddress))" -Headers $h -TimeoutSec 30 | Out-Null
      Write-Log "removed old $($e.ipAddress)"
    }
  }

  Set-Content -Path $stateFile -Value $ip -Encoding ascii
} catch {
  $detail = if ($_.ErrorDetails.Message) { " $($_.ErrorDetails.Message)" } else { '' }
  Write-Log "ERROR $($_.Exception.Message)$detail"
  exit 1
}
