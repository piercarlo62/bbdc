<#
  BBDC installer - Better Basalt Desktop Client.

  One file that does the whole job: checks the requirements (installing what is missing),
  installs the Basalt server, installs BBDC itself, and registers both uninstallers.

    powershell -ExecutionPolicy Bypass -File .\install\install.ps1
    powershell -ExecutionPolicy Bypass -File .\install\install.ps1 -Repo owner/repo
    powershell -ExecutionPolicy Bypass -File .\install\install.ps1 -Source ..\app\desktop\target\release\bundle\nsis
    powershell -ExecutionPolicy Bypass -File .\install\install.ps1 -Update

  Parameters
    -Repo        owner/name of the BBDC GitHub repository; its newest release installer is downloaded.
    -Source      a folder holding the built installer (BBDC_*_x64-setup.exe or *.msi), or the
                 portable build output (bbdc.exe with index.cjs and server\ next to it).
    -BasaltDir   where Basalt lives (default %USERPROFILE%\Basalt).
    -InstallDir where BBDC is installed (default %LOCALAPPDATA%\Programs\BBDC).
    -Update      refresh Basalt when a newer release exists.
    -NoShortcut  do not create the Start menu and desktop shortcuts.
    -SkipRequirements
                 do not check or install the prerequisites (Node, uv, VC++ runtime).
#>
[CmdletBinding()]
param(
  [string]$Repo = "",
  [string]$Source = "",
  [string]$BasaltDir = "$env:USERPROFILE\Basalt",
  [string]$InstallDir = "$env:LOCALAPPDATA\Programs\BBDC",
  [switch]$Update,
  [switch]$NoShortcut,
  [switch]$SkipRequirements
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$AppName = "BBDC"
# PowerShell 5.1 leaves $PSScriptRoot empty for some invocations; the script path is reliable.
$ScriptDir = Split-Path -Parent $PSCommandPath
if (-not $ScriptDir) { $ScriptDir = $PSScriptRoot }

function Write-Step { param([string]$Text) Write-Host "==> $Text" }
function Write-Ok { param([string]$Text) Write-Host "    $Text" -ForegroundColor Green }
function Write-Warn2 { param([string]$Text) Write-Host "    $Text" -ForegroundColor Yellow }

function Test-Windows {
  if ($PSVersionTable.PSEdition -eq "Core" -and $IsLinux) { throw "BBDC's installer is Windows-only." }
  $os = [Environment]::OSVersion.Version
  if ($os.Major -lt 10) { throw "Windows 10 or newer is required (found $($os.Major).$($os.Minor))." }
  Write-Ok "Windows $($os.Major).$($os.Minor).$($os.Build)"
}

function Get-Winget {
  $cmd = Get-Command winget -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  return ""
}

function Install-WithWinget {
  param([string]$Package, [string]$Label)
  $winget = Get-Winget
  if (-not $winget) {
    Write-Warn2 "$Label is missing and winget is not available. Install it manually, then run this script again."
    return $false
  }
  Write-Step "Installing $Label ($Package)"
  & $winget install --id $Package -e --silent --accept-source-agreements --accept-package-agreements | Out-Null
  return ($LASTEXITCODE -eq 0)
}

function Test-Node {
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) {
    Write-Warn2 "Node.js is not installed."
    return (Install-WithWinget "OpenJS.NodeJS.LTS" "Node.js 20+")
  }
  $major = [int]((& node -v) -replace "^v(\d+).*$", '$1')
  if ($major -lt 20) {
    Write-Warn2 "Node.js $major found; BBDC develops against 20 or newer."
    return (Install-WithWinget "OpenJS.NodeJS.LTS" "Node.js 20+")
  }
  Write-Ok "Node.js $(& node -v)"
  return $true
}

function Test-Uv {
  $uv = Get-Command uv -ErrorAction SilentlyContinue
  if ($uv) { Write-Ok "uv $(& uv --version)"; return $true }
  Write-Warn2 "uv is not installed (Basalt's Python environment needs it)."
  return (Install-WithWinget "astral-sh.uv" "uv")
}

function Test-VCRedist {
  $keys = @(
    "HKLM:\SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64",
    "HKLM:\SOFTWARE\WOW6432Node\Microsoft\VisualStudio\14.0\VC\Runtimes\x64"
  )
  foreach ($key in $keys) {
    if (Test-Path $key) {
      $installed = (Get-ItemProperty -Path $key -Name Installed -ErrorAction SilentlyContinue).Installed
      if ($installed -eq 1) { Write-Ok "Visual C++ runtime present"; return $true }
    }
  }
  Write-Warn2 "The Visual C++ runtime is missing (the BBDC window needs it)."
  return (Install-WithWinget "Microsoft.VCRedist.2015+.x64" "Visual C++ runtime")
}

function Test-DiskSpace {
  param([string]$Path)
  $drive = (Resolve-Path -LiteralPath (Split-Path $Path -Parent) -ErrorAction SilentlyContinue).Path
  if (-not $drive) { $drive = $Path.Substring(0, 3) }
  $free = (Get-PSDrive -Name ($drive[0]) -ErrorAction SilentlyContinue).Free
  if ($free -and $free -lt 40GB) { Write-Warn2 "Only $([math]::Round($free / 1GB, 1)) GB free on $drive; a model pack needs 20 GB or more." }
  else { Write-Ok "$([math]::Round($free / 1GB, 1)) GB free on $drive" }
}

function Test-Requirements {
  Write-Step "Checking requirements"
  Test-Windows | Out-Null
  Test-Node | Out-Null
  Test-Uv | Out-Null
  Test-VCRedist | Out-Null
  Test-DiskSpace -Path $BasaltDir | Out-Null
}

function Get-LatestRelease {
  param([string]$Repository)
  $headers = @{ "User-Agent" = "bbdc-installer"; "Accept" = "application/vnd.github+json" }
  return Invoke-RestMethod -Uri "https://api.github.com/repos/$Repository/releases/latest" -Headers $headers
}

function Find-BasaltRoot {
  param([string]$Directory)
  # The zip nests the real install one or two levels down, so look for bin\basalt.exe.
  $bins = @(Get-ChildItem -Path $Directory -Filter basalt.exe -Recurse -Depth 4 -ErrorAction SilentlyContinue |
    Where-Object { $_.DirectoryName -like "*\bin" })
  if ($bins.Count -eq 0) { return $null }
  $roots = @($bins | ForEach-Object { $_.DirectoryName | Split-Path -Parent })
  # Compare versions, not names: "v0.11.0" sorts before "v0.8.0" as text.
  return ($roots | Sort-Object -Property @{
      Expression = {
        $versions = [regex]::Matches($_, '(\d+)\.(\d+)\.(\d+)')
        if ($versions.Count -gt 0) { [version]$versions[$versions.Count - 1].Value } else { [version]"0.0.0" }
      }
    } -Descending | Select-Object -First 1)
}

# Basalt refuses to load when its Python environment does not match its uv.lock (a missing or stale
# .venv makes it fall back to the system Python). Build or repair it here, so installing or updating
# is self-contained and nobody has to run uv by hand.
function Sync-BasaltEnvironment {
  param([string]$Root)
  $python = Join-Path $Root ".venv\Scripts\python.exe"
  $lock = Join-Path $Root "uv.lock"
  $marker = Join-Path $Root ".venv\pyvenv.cfg"
  $current = $false
  if ((Test-Path $python) -and (Test-Path $lock) -and (Test-Path $marker)) {
    if ((Get-Item $marker).LastWriteTime -ge (Get-Item $lock).LastWriteTime) { $current = $true }
  }
  if ($current) {
    Write-Ok "Basalt Python environment is up to date"
    return
  }
  $uv = Get-Command uv -ErrorAction SilentlyContinue
  if (-not $uv) { throw "uv is required to prepare Basalt's Python environment but was not found." }
  Write-Step "Preparing Basalt's Python environment (uv sync)"
  Push-Location $Root
  try {
    & uv sync --frozen 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "uv sync failed in $Root" }
  } finally {
    Pop-Location
  }
  if (-not (Test-Path $python)) { throw "uv sync finished but $python was not created." }
  Write-Ok "Basalt Python environment ready"
}

function Install-Basalt {
  $existing = Find-BasaltRoot $BasaltDir
  if ($existing -and -not $Update) {
    Write-Step "Using the Basalt install at $existing"
    Sync-BasaltEnvironment $existing
    return $existing
  }
  $release = Get-LatestRelease "jesdga95/basalt"
  $asset = $release.assets | Where-Object { $_.name -match "windows.*x64.*\.(zip|tar\.gz)$" } | Select-Object -First 1
  if (-not $asset) { $asset = $release.assets | Where-Object { $_.name -match "windows" } | Select-Object -First 1 }
  if (-not $asset) { throw "No Windows asset in the latest Basalt release." }
  $target = Join-Path $BasaltDir ("basalt-" + ($release.tag_name -replace "^v", ""))
  New-Item -ItemType Directory -Path $target -Force | Out-Null
  $archive = Join-Path $env:TEMP $asset.name
  Write-Step "Downloading Basalt $($release.tag_name)"
  Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $archive
  if ($archive -match "\.zip$") {
    Expand-Archive -Path $archive -DestinationPath $target -Force
  } else {
    tar -xzf $archive -C $target
  }
  Remove-Item $archive -Force -ErrorAction SilentlyContinue
  $root = Find-BasaltRoot $target
  if (-not $root) { throw "Basalt was downloaded but bin\basalt.exe was not found under $target" }
  Sync-BasaltEnvironment $root
  Write-Ok "Basalt $($release.tag_name) at $root"
  return $root
}

function Set-BasaltRoot {
  param([string]$BasaltRoot)
  # The app reads basaltRoot from its settings; put the installed folder there so the
  # catalog and the model picker work as soon as BBDC starts.
  $dataDir = Join-Path $env:APPDATA "MCV"
  New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
  $file = Join-Path $dataDir "config.json"
  $config = @{}
  if (Test-Path $file) {
    try { $config = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json -AsHashtable } catch { $config = @{} }
  }
  $config["version"] = 2
  $config["basaltRoot"] = $BasaltRoot
  # No BOM: the host reads this file with JSON.parse.
  $json = $config | ConvertTo-Json -Depth 8
  [System.IO.File]::WriteAllText($file, $json, (New-Object System.Text.UTF8Encoding($false)))
  Write-Ok "Settings: Basalt root = $BasaltRoot"
}

function Find-Installer {
  param([string]$Folder)
  if (-not $Folder) { return "" }
  $nsis = Get-ChildItem -Path $Folder -Filter "BBDC_*_x64-setup.exe" -ErrorAction SilentlyContinue |
    Sort-Object Name -Descending | Select-Object -First 1
  if ($nsis) { return $nsis.FullName }
  $msi = Get-ChildItem -Path $Folder -Filter "*.msi" -ErrorAction SilentlyContinue |
    Sort-Object Name -Descending | Select-Object -First 1
  if ($msi) { return $msi.FullName }
  return ""
}

function Get-InstalledExe {
  $lnk = Join-Path ([Environment]::GetFolderPath("StartMenu")) "Programs\$AppName.lnk"
  if (Test-Path $lnk) {
    $shell = New-Object -ComObject WScript.Shell
    $target = $shell.CreateShortcut($lnk).TargetPath
    if ($target -and (Test-Path $target)) { return $target }
  }
  $direct = Join-Path $InstallDir "$AppName.exe"
  if (Test-Path $direct) { return $direct }
  return ""
}

function Install-App {
  # 1. A local source folder: prefer its installer, fall back to the portable files.
  if ($Source) {
    $installer = Find-Installer $Source
    if ($installer) {
      Write-Step "Installing $AppName from $installer"
      if ($installer -match "\.msi$") {
        Start-Process msiexec.exe -ArgumentList "/i `"$installer`" /qn" -Wait
      } else {
        Start-Process -FilePath $installer -ArgumentList "/S" -Wait
      }
      $exe = Get-InstalledExe
      if (-not $exe) { throw "The installer finished but $AppName.exe was not found." }
      Write-Ok "$AppName installed at $exe"
      return
    }

    $portable = Join-Path $Source "$AppName.exe"
    if (Test-Path $portable) {
      Write-Step "Copying the portable build from $Source"
      New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
      Copy-Item -Path (Join-Path $Source "*") -Destination $InstallDir -Recurse -Force
      return
    }
    throw "$Source holds neither a $AppName installer nor $AppName.exe."
  }

  # 2. Download the newest release installer from GitHub.
  if (-not $Repo) { throw "Give -Repo owner/name or -Source <folder>." }
  $release = Get-LatestRelease $Repo
  $asset = $release.assets | Where-Object { $_.name -match "(setup\.exe|\.msi)$" } | Select-Object -First 1
  if (-not $asset) { throw "No $AppName installer in the latest release." }
  $archive = Join-Path $env:TEMP $asset.name
  Write-Step "Downloading $AppName $($release.tag_name)"
  Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $archive
  if ($asset.name -match "\.msi$") {
    Start-Process msiexec.exe -ArgumentList "/i `"$archive`" /qn" -Wait
  } else {
    Start-Process -FilePath $archive -ArgumentList "/S" -Wait
  }
  Remove-Item $archive -Force -ErrorAction SilentlyContinue
  $exe = Get-InstalledExe
  if (-not $exe) { throw "The installer finished but $AppName.exe was not found." }
  Write-Ok "$AppName installed at $exe"
}

function New-Shortcuts {
  param([string]$ExePath)
  if (-not $ExePath -or -not (Test-Path $ExePath)) { return }
  $shell = New-Object -ComObject WScript.Shell
  foreach ($folder in @(([Environment]::GetFolderPath("StartMenu") + "\Programs"), ([Environment]::GetFolderPath("Desktop")))) {
    if ($folder -like "*\Desktop" -and -not (Test-Path $folder)) { continue }
    $lnk = Join-Path $folder "$AppName.lnk"
    $shortcut = $shell.CreateShortcut($lnk)
    $shortcut.TargetPath = $ExePath
    $shortcut.WorkingDirectory = Split-Path $ExePath
    $shortcut.IconLocation = "$ExePath,0"
    $shortcut.Description = "$AppName - Better Basalt Desktop Client"
    $shortcut.Save()
    Write-Ok "Shortcut $lnk"
  }
}

function Register-BasaltUninstall {
  param([string]$BasaltRoot, [string]$AppDir)
  # A second entry in Settings > Apps so the whole setup can be removed from there.
  if (-not $AppDir) { $AppDir = $InstallDir }
  New-Item -ItemType Directory -Path $AppDir -Force | Out-Null
  $script = Join-Path $AppDir "uninstall.ps1"
  Copy-Item -Path (Join-Path $ScriptDir "uninstall.ps1") -Destination $script -Force
  $key = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\BBDC-Basalt"
  New-Item -Path $key -Force | Out-Null
  Set-ItemProperty -Path $key -Name DisplayName -Value "BBDC Basalt server"
  Set-ItemProperty -Path $key -Name DisplayVersion -Value (Split-Path $BasaltRoot -Leaf)
  Set-ItemProperty -Path $key -Name Publisher -Value "BBDC"
  Set-ItemProperty -Path $key -Name InstallLocation -Value $BasaltRoot
  Set-ItemProperty -Path $key -Name UninstallString -Value "powershell.exe -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`" -BasaltRoot `"$BasaltRoot`" -AppDir `"$AppDir`" -Silent"
  Set-ItemProperty -Path $key -Name NoModify -Value 1 -Type DWord
  Set-ItemProperty -Path $key -Name NoRepair -Value 1 -Type DWord
  Write-Ok "Settings > Apps entry: BBDC Basalt server"
}

if (-not $SkipRequirements) { Test-Requirements }

$basalt = Install-Basalt
Set-BasaltRoot $basalt
$exeBefore = Get-InstalledExe
Install-App
$exe = Get-InstalledExe
if (-not $exe -and $exeBefore) { $exe = $exeBefore }

if (-not $NoShortcut -and $exe) { New-Shortcuts $exe }
$appDir = if ($exe) { Split-Path -Parent $exe } else { $InstallDir }
Register-BasaltUninstall -BasaltRoot $basalt -AppDir $appDir

Write-Host ""
Write-Host "$AppName installed." -ForegroundColor Green
Write-Host "  app:      $exe"
Write-Host "  basalt:   $basalt"
Write-Host "  data:     $env:APPDATA\MCV (chats, checkpoints, logs)"
Write-Host ""
Write-Host "Uninstall: Settings > Apps has an entry for $AppName and one for the Basalt server,"
Write-Host "or run $(Join-Path $appDir 'uninstall.ps1') to remove both."


