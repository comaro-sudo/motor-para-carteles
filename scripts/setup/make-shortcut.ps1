# Creates "Flyer Engine.lnk" in the project root, pointing at the release exe.
# Build the exe first:  npx tauri build --no-bundle
# Usage (from the project root):  .\scripts\setup\make-shortcut.ps1

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$exe = Join-Path $root 'src-tauri\target\release\flyer-engine.exe'
if (-not (Test-Path $exe)) { throw "Release exe not found: $exe. Run 'npx tauri build --no-bundle' first." }

$lnk = Join-Path $root 'Flyer Engine.lnk'
$shell = New-Object -ComObject WScript.Shell
$s = $shell.CreateShortcut($lnk)
$s.TargetPath = $exe
$s.WorkingDirectory = Split-Path $exe
$s.IconLocation = "$exe,0"
$s.Description = 'Flyer Engine: generate gig flyers'
$s.Save()
Write-Host "Shortcut created: $lnk -> $exe"
