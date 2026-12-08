<#
  Registers the monthly/periodic HSEE alert run as a Windows scheduled task (no admin
  needed for the current user). Run once, from the repository root:

      powershell -ExecutionPolicy Bypass -File .\tools\alerts\register-task.ps1
      powershell -ExecutionPolicy Bypass -File .\tools\alerts\register-task.ps1 -Hour 7,13,19
      powershell -ExecutionPolicy Bypass -File .\tools\alerts\register-task.ps1 -Remove

  Default: every day at 07:30 and 18:30 local time. The script itself only calls
  `npm run alerts:run`, which is what queues/sends the mails and the monthly count reminder
  (see src/lib/alerts.ts). -AtLogon additionally catches up after a laptop was off.
#>
[CmdletBinding()]
param(
  [int[]] $Hour = @(7, 18),
  [int] $Minute = 30,
  [switch] $AtLogon,
  [switch] $Remove
)

$taskName = 'HSEE-Alerts'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$script = Join-Path $root 'tools\alerts\run-alerts.ps1'

$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing) { Unregister-ScheduledTask -TaskName $taskName -Confirm:$false; Write-Host "Tache existante retiree." }
if ($Remove) { Write-Host "Tache '$taskName' supprimee."; return }

$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$script`"" -WorkingDirectory $root

$triggers = @()
foreach ($h in $Hour) {
  $triggers += New-ScheduledTaskTrigger -Daily -At (Get-Date -Hour $h -Minute $Minute -Second 0)
}
if ($AtLogon) { $triggers += New-ScheduledTaskTrigger -AtLogOn }

$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowDemandOrStart `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 20) -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 5)

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $triggers `
  -Settings $settings -Description "Envoi des alertes HSEE (stock, FDS, conformite, comptage mensuel)" | Out-Null

Write-Host "Tache '$taskName' creee : $(($Hour | ForEach-Object { '{0:D2}:{1:D2}' -f $_, $Minute }) -join ', ')" + $(if ($AtLogon) { " + a l'ouverture de session" } else { "" })
Write-Host "Script appele : $script"
Write-Host "Pour lancer maintenant :  Start-ScheduledTask -TaskName '$taskName'"
Write-Host "Pour suivre les resultats :  Get-ScheduledTaskInfo -TaskName '$taskName'"
