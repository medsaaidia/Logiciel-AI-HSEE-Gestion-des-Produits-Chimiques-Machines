<#
  HSEE alert delivery - runs the sweep + mail flush without a browser open.
  Called by the scheduled task created by register-task.ps1, and safe to run by hand:

      powershell -ExecutionPolicy Bypass -File .\tools\alerts\run-alerts.ps1

  Exit code 1 means the sweep failed (the task scheduler will show it as a failed run).
#>
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location $root

# Prefer the headless run: it works even when the web server is down.
& npm run --silent alerts:run
if ($LASTEXITCODE -ne 0) {
  Write-Warning "npm run alerts:run a echoue ($LASTEXITCODE) ; tentative via l'API si le serveur est en ligne."
  try {
    $token = ''
    $envFile = Join-Path $root '.env.local'
    if (Test-Path $envFile) {
      $line = Select-String -Path $envFile -Pattern '^\s*HSEE_ALERT_TOKEN\s*=' | Select-Object -Last 1
      if ($line) { $token = ($line.Line -split '=', 2)[1].Trim().Trim('"') }
    }
    if (-not $token) { throw 'HSEE_ALERT_TOKEN absent de .env.local' }
    $base = if ($env:HSEE_BASE) { $env:HSEE_BASE } else { 'http://127.0.0.1:3000' }
    $r = Invoke-RestMethod -Method Post -Uri "$base/api/alerts/run" -Headers @{ 'x-hsee-token' = $token } -ContentType 'application/json' -Body '{}'
    $r | ConvertTo-Json -Depth 4
  } catch {
    Write-Error "les deux voies ont echoue : $($_.Exception.Message)"
    exit 1
  }
}
