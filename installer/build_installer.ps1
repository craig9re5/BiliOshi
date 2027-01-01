param(
    [string]$ExePath = (Join-Path (Split-Path $PSScriptRoot -Parent) 'dist\onefile\BiliOshi.exe'),
    [string]$SignToolName = ''
)
$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path $PSScriptRoot -Parent
$resolvedExe = (Resolve-Path -LiteralPath $ExePath).Path
$sourceDir = Split-Path -Path $resolvedExe -Parent
$outputDir = Join-Path $repoRoot 'dist\installer'
New-Item -ItemType Directory -Path $outputDir -Force | Out-Null

$iscc = Get-Command iscc -ErrorAction SilentlyContinue
if (-not $iscc) {
    $candidates = @(
        "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
        "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
        "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe"
    )
    $found = $candidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
    if (-not $found) {
        throw 'Inno Setup 6 (ISCC.exe) not found. Install Inno Setup 6 first: https://jrsoftware.org/isinfo.php'
    }
    $isccPath = $found
} else {
    $isccPath = $iscc.Source
}

$version = (python -c "from bilioshi.runtime import APP_VERSION; print(APP_VERSION)").Trim()
if ($LASTEXITCODE -ne 0 -or -not $version) {
    throw 'Cannot read APP_VERSION from bilioshi.runtime'
}

$argsList = @(
    "/DAppVersion=$version",
    "/DSourceExe=$resolvedExe",
    "/DSourceDir=$sourceDir",
    "/DOutputDir=$outputDir"
)
if ($SignToolName) {
    $argsList += "/DSignToolName=$SignToolName"
}
$argsList += (Join-Path $PSScriptRoot 'BiliOshi.iss')

& $isccPath @argsList
if ($LASTEXITCODE -ne 0) {
    throw "ISCC failed with exit code $LASTEXITCODE"
}

$installer = Join-Path $outputDir "BiliOshi-Setup-$version-x64.exe"
if (Test-Path -LiteralPath $installer -PathType Leaf) {
    $hash = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant()
    Write-Host "Built installer: $installer"
    Write-Host "SHA256: $hash"
}
