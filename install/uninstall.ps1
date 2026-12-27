<#
  BBDC uninstaller - removes BBDC, the Basalt server and every file they leave behind.

  Registered in Settings > Apps as "BBDC Basalt server" (silent, everything is removed);
  run by hand it asks before deleting Basalt and the data folder.

    powershell -ExecutionPolicy Bypass -File .\install\uninstall.ps1
    powershell -ExecutionPolicy Bypass -File .\install\uninstall.ps1 -Silent
    powershell -ExecutionPolicy Bypass -File .\install\uninstall.ps1 -KeepBasalt -KeepData

  -BasaltRoot  the Basalt folder to remove (default %USERPROFILE%\Basalt).
  -AppDir      the BBDC install folder (default %LOCALAPPDATA%\Programs\BBDC).
  -DataDir     the BBDC data folder (default %APPDATA%\MCV).
  -KeepBasalt  leave the Basalt server on disk.
  -KeepData    leave chats, checkpoints, logs and downloads.
  -Silent      no prompts; implies -RemoveData.
#>
[CmdletBinding()]
param(
  [string]$BasaltRoot = "$env:USERPROFILE\Basalt",
  [string]$AppDir = "$env:LOCALAPPDATA\Programs\BBDC",
  [string]$DataDir = "$env:APPDATA\MCV",
  [switch]$KeepBasalt,
  [switch]$KeepData,
  [switch]$Silent
)

$ErrorActionPreference = "Stop"
if ($Silent) { $RemoveData = $true } else { $RemoveData = -not $KeepData }
$AppName = "BBDC"

# The NSIS installer puts the app in %LOCALAPPDATA%\BBDC, which need not be -AppDir: find it.
function Resolve-AppDir {
  if ($AppDir -and (Test-Path -LiteralPath (Join-Path $AppDir "$AppName.exe"))) { return $AppDir }
  $entries = Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*" -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -eq $AppName }
  foreach ($entry in $entries) {
    if ($entry.UninstallString -match "([A-Za-z]:\\[^`"]+\\)(uninstall\.exe)") {
      $dir = $matches[1].TrimEnd("\")
      if (Test-Path -LiteralPath (Join-Path $dir "$AppName.exe")) { return $dir }
    }
  }
  $lnk = Join-Path ([Environment]::GetFolderPath("StartMenu")) "Programs\$AppName.lnk"
  if (Test-Path -LiteralPath $lnk) {
    $target = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk).TargetPath
    if ($target -and (Test-Path -LiteralPath $target)) { return Split-Path -Parent $target }
  }
  $found = Get-ChildItem -Path $env:LOCALAPPDATA -Filter "$AppName.exe" -Recurse -Depth 2 -ErrorAction SilentlyContinue |
    Where-Object { $_.DirectoryName -like "*$AppName*" } | Select-Object -First 1
  if ($found) { return $found.DirectoryName }
  return $AppDir
}

$AppDir = Resolve-AppDir
Write-Host "Removing $AppName from $AppDir"

function Confirm-Step {
  param([string]$Question)
  if ($Silent) { return $true }
  $answer = Read-Host "$Question (y/N)"
  return $answer -match "^[yY]"
}

function Remove-Path {
  param([string]$Path, [string]$What)
  if (-not $Path -or -not (Test-Path -LiteralPath $Path)) { return }
  # A file can still be locked for a moment while a process exits; retry a few times.
  for ($attempt = 1; $attempt -le 10; $attempt += 1) {
    Remove-Item -LiteralPath $Path -Recurse -Force -ErrorAction SilentlyContinue
    if (-not (Test-Path -LiteralPath $Path)) {
      Write-Host "    removed $What" -ForegroundColor Green
      return
    }
    # A file can stay locked for a moment while its process exits.
    Start-Sleep -Seconds 1
  }
  Write-Host "    could not fully remove $What at $Path" -ForegroundColor Yellow
}

# 0. Stop anything still running, including the host the app spawned (node running index.cjs).
Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
  $_.Name -and ($_.Name -match '^(bbdc|basalt|node|hf)\.exe$') -and $_.CommandLine -and
  ($_.CommandLine -like "*$AppDir*" -or $_.CommandLine -like "*$BasaltRoot*")
} | ForEach-Object {
  Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
  Write-Host "    stopped $($_.Name) ($($_.ProcessId))"
}
Get-Process -Name $AppName, "basalt" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 800

# 1. The app: its own uninstaller when present (clears its Apps entry), else the folder.
$uninstaller = Join-Path $AppDir "uninstall.exe"
if (Test-Path -LiteralPath $uninstaller) {
  Write-Host "==> Removing $AppName"
  Start-Process -FilePath $uninstaller -ArgumentList "/S" -Wait -ErrorAction SilentlyContinue
}
Remove-Path $AppDir "the $AppName folder"
Remove-Path (Join-Path $AppDir "uninstall.ps1") "the uninstaller copy"

# 2. Shortcuts and both entries in Settings > Apps.
foreach ($lnk in @(
    (Join-Path ([Environment]::GetFolderPath("StartMenu")) "Programs\$AppName.lnk"),
    (Join-Path ([Environment]::GetFolderPath("Desktop")) "$AppName.lnk")
  )) {
  if (Test-Path -LiteralPath $lnk) { Remove-Item -LiteralPath $lnk -Force; Write-Host "    removed shortcut $lnk" }
}
foreach ($key in @(
    "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$AppName",
    "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\BBDC-Basalt"
  )) {
  Remove-Path $key "the Apps entry $key"
}
# NSIS writes its entry under a GUID key; drop every entry that points at our folders.
Get-ChildItem "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall" -ErrorAction SilentlyContinue | ForEach-Object {
  $props = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue
  if ($props.InstallLocation -and $props.InstallLocation -like "*$AppName*") {
    Remove-Path $_.PSPath "the Apps entry $($props.DisplayName)"
  }
}

# 3. The Basalt server (including any FFmpeg DLLs copied into its bin folder).
if (-not $KeepBasalt) {
  if (Confirm-Step "Remove the Basalt server at $BasaltRoot ?") {
    Remove-Path $BasaltRoot "the Basalt server"
  }
}

# 4. BBDC data: chats, checkpoints, logs, downloads, config.
if ($RemoveData) {
  if (Confirm-Step "Remove BBDC data at $DataDir ? (chats, checkpoints, logs, config)") {
    Remove-Path $DataDir "the BBDC data folder"
  }
}

# 5. Temp leftovers from installs and downloads.
foreach ($pattern in @("$env:TEMP\mcv-*", "$env:TEMP\bbdc-install-*", "$env:TEMP\basalt-*")) {
  Get-Item -Path $pattern -ErrorAction SilentlyContinue | ForEach-Object { Remove-Path $_.FullName "the temp folder $($_.Name)" }
}

Write-Host ""
Write-Host "$AppName uninstalled." -ForegroundColor Green
Write-Host "  app:    $AppDir $(if (Test-Path $AppDir) { '(still present)' } else { 'removed' })"
Write-Host "  basalt: $(if (Test-Path $BasaltRoot) { 'still present' } else { 'removed' })"
Write-Host "  data:   $(if (Test-Path $DataDir) { 'still present' } else { 'removed' })"
