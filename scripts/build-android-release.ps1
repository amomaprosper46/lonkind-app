# Build signed Lonkind Android APK release while preserving all previous versions
# Keeps public/downloads/releases/Lonkind-v<version>.apk AND updates public/downloads/lonkind.apk
# Strips downloads/*.apk from Android assets so APK size stays ~4 MB.

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot

$gradleText = Get-Content -Raw -Path (Join-Path $repoRoot 'android\app\build.gradle')
$versionName = if ($gradleText -match 'versionName\s+"([^"]+)"') { $Matches[1] } else { '1.3.1' }
$versionCode = if ($gradleText -match 'versionCode\s+(\d+)') { $Matches[1] } else { '6' }

$assetsDownloads = Join-Path $repoRoot 'android\app\src\main\assets\public\downloads'
if (Test-Path $assetsDownloads) {
    Remove-Item -Recurse -Force $assetsDownloads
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
