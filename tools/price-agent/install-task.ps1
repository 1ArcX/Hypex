# Start de Hypex prijs-agent automatisch als je inlogt op Windows (Taakplanner), zonder zwart venster.
# Eenmalig uitvoeren in PowerShell vanuit deze map:  powershell -ExecutionPolicy Bypass -File .\install-task.ps1
# Weghalen:  Unregister-ScheduledTask -TaskName "Hypex prijs-agent" -Confirm:$false

$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$pythonw = (Get-Command pythonw.exe -ErrorAction SilentlyContinue).Source
if (-not $pythonw) { Write-Error "pythonw.exe niet gevonden. Installeer Python 3 (vink 'Add to PATH' aan)."; exit 1 }
if (-not (Test-Path (Join-Path $dir 'config.json'))) { Write-Error "config.json ontbreekt in $dir (kopieer config.example.json)."; exit 1 }

$action = New-ScheduledTaskAction -Execute $pythonw -Argument "`"$dir\agent.py`"" -WorkingDirectory $dir
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable
Register-ScheduledTask -TaskName "Hypex prijs-agent" -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName "Hypex prijs-agent"
Write-Host "Klaar: de agent draait nu en start voortaan vanzelf bij het inloggen. Log: $dir\agent.log"
