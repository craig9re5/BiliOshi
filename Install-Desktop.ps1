param(
    [string]$ExePath = (Join-Path $PSScriptRoot 'dist\onefile\BiliOshi.exe'),
    [string]$LegacyRoot = $PSScriptRoot,
    [string]$LegacyTaskName = '',
    [switch]$Activate
)
$ErrorActionPreference = 'Stop'
$installDir = Join-Path $env:LOCALAPPDATA 'Programs\BiliOshi'
$legacyDataDir = Join-Path $env:LOCALAPPDATA 'LiveSupport'
$dataDir = if (Test-Path -LiteralPath $legacyDataDir -PathType Container) { $legacyDataDir } else { Join-Path $env:LOCALAPPDATA 'BiliOshi' }
$installedExe = Join-Path $installDir 'BiliOshi.exe'
$sourceExe = (Resolve-Path -LiteralPath $ExePath).Path
$env:BILIOSHI_APP_DATA = $dataDir
New-Item -ItemType Directory -Path $installDir,$dataDir -Force | Out-Null
$settingsFile = Join-Path $dataDir 'settings.json'
$hadSettings = Test-Path -LiteralPath $settingsFile
$account = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
& icacls.exe $dataDir /inheritance:r /grant:r "${account}:(OI)(CI)(F)" '*S-1-5-18:(OI)(CI)(F)' '*S-1-5-32-544:(OI)(CI)(F)' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Cannot protect application data directory' }

$running = @(Get-CimInstance Win32_Process -Filter "Name='BiliOshi.exe'" | Where-Object { $_.ExecutablePath -eq $installedExe })
if ((Test-Path -LiteralPath $installedExe) -and $running) {
    Start-Process -FilePath $installedExe -ArgumentList '--command exit' -WindowStyle Hidden -Wait
    for ($attempt=0; $attempt -lt 70; $attempt++) {
        $running = @(Get-CimInstance Win32_Process -Filter "Name='BiliOshi.exe'" | Where-Object { $_.ExecutablePath -eq $installedExe })
        if (-not $running) { break }
        Start-Sleep -Milliseconds 500
    }
    if ($running) { throw 'Existing BiliOshi process has not exited; installation stopped' }
}
$backupExe = $null
if (Test-Path -LiteralPath $installedExe) {
    $backupExe = Join-Path $installDir ('BiliOshi.previous-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.exe')
    Copy-Item -LiteralPath $installedExe -Destination $backupExe
    Get-ChildItem -LiteralPath $installDir -Filter 'BiliOshi.previous-*.exe' -File |
        Sort-Object -Property Name -Descending |
        Select-Object -Skip 2 |
        Remove-Item -Force -ErrorAction SilentlyContinue
}
Copy-Item -LiteralPath $sourceExe -Destination $installedExe -Force
$sourceDir = Split-Path -Path $sourceExe -Parent
$sourceInternal = Join-Path $sourceDir '_internal'
$destInternal = Join-Path $installDir '_internal'
if (Test-Path -LiteralPath $sourceInternal -PathType Container) {
    if (Test-Path -LiteralPath $destInternal) {
        Remove-Item -LiteralPath $destInternal -Recurse -Force
    }
    Copy-Item -LiteralPath $sourceInternal -Destination $destInternal -Recurse -Force
} elseif (Test-Path -LiteralPath $destInternal) {
    Remove-Item -LiteralPath $destInternal -Recurse -Force
}
$sourceBuildInfo = Join-Path $sourceDir 'build-info.json'
if (Test-Path -LiteralPath $sourceBuildInfo -PathType Leaf) {
    Copy-Item -LiteralPath $sourceBuildInfo -Destination (Join-Path $installDir 'build-info.json') -Force
}
$sourceLicenses = Join-Path $sourceDir 'third_party_licenses'
if (Test-Path -LiteralPath $sourceLicenses -PathType Container) {
    $destLicenses = Join-Path $installDir 'third_party_licenses'
    if (Test-Path -LiteralPath $destLicenses) {
        Remove-Item -LiteralPath $destLicenses -Recurse -Force
    }
    Copy-Item -LiteralPath $sourceLicenses -Destination $destLicenses -Recurse -Force
}
$obsoleteExtension = Join-Path $installDir 'browser-extension'
if (Test-Path -LiteralPath $obsoleteExtension) {
    $resolvedExtension = (Resolve-Path -LiteralPath $obsoleteExtension).Path
    $expectedExtension = [System.IO.Path]::GetFullPath((Join-Path $installDir 'browser-extension'))
    if ($resolvedExtension -ine $expectedExtension) { throw 'Unexpected extension cleanup path' }
    Remove-Item -LiteralPath $resolvedExtension -Recurse -Force
}
$diagTempDir = Join-Path ([System.IO.Path]::GetTempPath()) ('bilioshi-diag-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $diagTempDir -Force | Out-Null
try {
    $env:BILIOSHI_APP_DATA = $diagTempDir
    $diagnostic = Start-Process -FilePath $installedExe -ArgumentList '--diagnostic' -WindowStyle Hidden -Wait -PassThru
    if ($diagnostic.ExitCode -ne 0) {
        if ($backupExe -and (Test-Path -LiteralPath $backupExe)) {
            Copy-Item -LiteralPath $backupExe -Destination $installedExe -Force
        }
        throw 'Installed EXE diagnostic failed (previous executable restored)'
    }
} finally {
    $env:BILIOSHI_APP_DATA = $dataDir
    Remove-Item -LiteralPath $diagTempDir -Recurse -Force -ErrorAction SilentlyContinue
}

$legacyCookie = Join-Path (Split-Path $LegacyRoot -Parent) '.asoul-support-data\.cookies.json'
$migrationArgs = @('--protect-credentials')
if (Test-Path -LiteralPath $legacyCookie) {
    $migrationArgs += @('--legacy-credentials', ('"' + (Resolve-Path -LiteralPath $legacyCookie).Path + '"'))
}
$migration = Start-Process -FilePath $installedExe -ArgumentList $migrationArgs -WindowStyle Hidden -Wait -PassThru
if ($migration.ExitCode -ne 0) { throw 'Protected credential migration failed' }
$settings = Get-Content -LiteralPath $settingsFile -Raw -Encoding utf8 | ConvertFrom-Json
$hasPaused = $null -ne $settings.PSObject.Properties['paused']
$currentPaused = if ($hasPaused) { [bool]$settings.paused } else { $null }
$targetPaused = if (-not $hadSettings) { -not [bool]$Activate } elseif ($Activate -and ($currentPaused -eq $true)) { $false } else { $null }
if ($null -ne $targetPaused -and (-not $hasPaused -or $currentPaused -ne $targetPaused)) {
    $settings | Add-Member -NotePropertyName paused -NotePropertyValue $targetPaused -Force
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($settingsFile, (($settings | ConvertTo-Json -Depth 10) + [Environment]::NewLine), $utf8NoBom)
}

if ($Activate) {
    try {
    # Only take over the known legacy task and its verified heartbeat workers.
    $legacyTask = if ($LegacyTaskName) { Get-ScheduledTask -TaskName $LegacyTaskName -ErrorAction SilentlyContinue } else { $null }
    if ($legacyTask) {
        if (-not (Test-Path -LiteralPath (Join-Path $dataDir 'legacy-task.xml'))) {
            Export-ScheduledTask -TaskName $legacyTask.TaskName | Set-Content -LiteralPath (Join-Path $dataDir 'legacy-task.xml') -Encoding utf8
        }
        Disable-ScheduledTask -TaskName $legacyTask.TaskName | Out-Null
        Stop-ScheduledTask -TaskName $legacyTask.TaskName -ErrorAction SilentlyContinue
    }
    $members = Get-Content -LiteralPath (Join-Path $dataDir 'members.json') -Raw | ConvertFrom-Json
    foreach ($member in $members) {
        $legacyLock = Join-Path $env:TEMP ('asoul-support\locks\' + $member.room + '.lock')
        if (Test-Path -LiteralPath $legacyLock) {
            $workerId = 0
            if ([int]::TryParse((Get-Content -LiteralPath $legacyLock -Raw).Trim(), [ref]$workerId)) {
                $worker = Get-CimInstance Win32_Process -Filter "ProcessId=$workerId" -ErrorAction SilentlyContinue
                if ($worker -and $worker.CommandLine -match 'scripts[\\/]heartbeat\.py' -and $worker.CommandLine -match '--until-offline') {
                    Stop-Process -Id $workerId -ErrorAction Stop
                }
            }
        }
    }
    $action = New-ScheduledTaskAction -Execute $installedExe -Argument '--supervisor --start' -WorkingDirectory $installDir
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $account
    $trigger.Delay = 'PT20S'
    $principal = New-ScheduledTaskPrincipal -UserId $account -LogonType Interactive -RunLevel Limited
    $taskSettings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    Register-ScheduledTask -TaskName 'BiliOshi-Desktop' -Action $action -Trigger $trigger -Principal $principal -Settings $taskSettings -Description 'BiliOshi guardian; starts after Windows login.' -Force | Out-Null
    # The task is authoritative; remove the old parallel Run entry if present.
    Remove-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'BiliOshi' -ErrorAction SilentlyContinue
    Start-ScheduledTask -TaskName 'BiliOshi-Desktop'
    } catch {
        if ($legacyTask) {
            Enable-ScheduledTask -TaskName $legacyTask.TaskName | Out-Null
            Start-ScheduledTask -TaskName $legacyTask.TaskName
        }
        throw
    }
}
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut((Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\BiliOshi.lnk'))
$shortcut.TargetPath = $installedExe
$shortcut.WorkingDirectory = $installDir
$shortcut.IconLocation = $installedExe + ',0'
$shortcut.Save()
Write-Output "Installed: $installedExe"
Write-Output "Data: $dataDir"
Write-Output "Auto-start active: $Activate"
