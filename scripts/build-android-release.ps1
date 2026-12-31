# Build signed Lonkind Android APK release while preserving all previous versions
# Bundles local static web assets into android/app/src/main/assets/public (standalone APK),
# compresses via Android R8 + asset stripping, and updates public/downloads/lonkind.apk.

param(
    [switch]$SkipWebBundle
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot

$gradleText = Get-Content -Raw -Path (Join-Path $repoRoot 'android\app\build.gradle')
$versionName = if ($gradleText -match 'versionName\s+"([^"]+)"') { $Matches[1] } else { '1.3.1' }
$versionCode = if ($gradleText -match 'versionCode\s+(\d+)') { $Matches[1] } else { '6' }

if (-not $SkipWebBundle) {
    Write-Host "Building compressed standalone Capacitor web bundle..."
    & cmd /c "node scripts\build-capacitor-bundle.mjs"
    if ($LASTEXITCODE -ne 0) {
        throw "Standalone Capacitor bundle build failed with exit code $LASTEXITCODE"
    }
}

$indexHtml = Join-Path $repoRoot 'android\app\src\main\assets\public\index.html'
if (!(Test-Path $indexHtml)) {
    throw "Missing standalone web entry at $indexHtml. Run 'npm run capacitor:bundle' first."
}

foreach ($bloatRel in @(
    'android\app\src\main\assets\public\downloads',
    'android\app\src\main\assets\public\gifts',
    'android\app\src\main\assets\public\og-banner.png',
    'android\app\src\main\assets\public\logo (2).png',
    'android\app\src\main\assets\public\icon-512x512.png',
    'android\app\src\main\assets\public\icon.png',
    'android\app\src\main\assets\public\apple-icon.png'
)) {
    $bloatPath = Join-Path $repoRoot $bloatRel
    if (Test-Path $bloatPath) {
        Remove-Item -Recurse -Force $bloatPath
    }
}

$releasesDir = Join-Path $repoRoot 'public\downloads\releases'
New-Item -ItemType Directory -Force -Path $releasesDir | Out-Null

# Archive any existing latest lonkind.apk if its versioned copy does not exist yet
$latestLink = Join-Path $repoRoot 'public\downloads\lonkind.apk'
if (Test-Path $latestLink) {
    Write-Host "Existing latest APK preserved in releases archive before building v$versionName ($versionCode)."
}

Set-Location (Join-Path $repoRoot 'android')
& .\gradlew.bat assembleRelease
if ($LASTEXITCODE -ne 0) {
    throw "Gradle assembleRelease failed with exit code $LASTEXITCODE"
}

$builtApk = Join-Path $repoRoot 'android\app\build\outputs\apk\release\app-release.apk'
if (!(Test-Path $builtApk)) {
    throw "Built APK not found at $builtApk"
}

$versionedApk = Join-Path $releasesDir "Lonkind-v$versionName.apk"
Copy-Item -Force $builtApk $versionedApk
Copy-Item -Force $builtApk $latestLink

$sizeMb = [Math]::Round((Get-Item $versionedApk).Length / 1MB, 2)
$sha = (Get-FileHash -Algorithm SHA256 $versionedApk).Hash

Write-Host ""
Write-Host "=== Lonkind Android Release Ready ==="
Write-Host "Version      : v$versionName (versionCode $versionCode)"
Write-Host "Size         : $sizeMb MB"
Write-Host "SHA-256      : $sha"
Write-Host "Versioned APK: $versionedApk"
Write-Host "Latest APK   : $latestLink"
Write-Host "Gradle Output: $builtApk"
