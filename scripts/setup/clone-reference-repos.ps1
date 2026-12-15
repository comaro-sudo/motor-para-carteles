# Clones the third-party reference repositories into reference/repos (git-ignored).
# They are read-only study material: the app never imports from them.
# Licenses and how each repo is used: docs/spec-review.md, section 4.
#
# Usage (from the project root):  .\scripts\setup\clone-reference-repos.ps1

$ErrorActionPreference = 'Stop'
$dest = Join-Path $PSScriptRoot '..\..\reference\repos'
New-Item -ItemType Directory -Force $dest | Out-Null

$repos = @(
  'konvajs/konva',
  'konvajs/react-konva',
  'fabricjs/fabric.js',
  'F-star/suika',
  'danielepiccone/ditherjs',        # CC-BY-SA-4.0: reference only, do not copy code
  'DitheringIdiot/dither-me-this',
  'evanw/glfx.js',
  'paperjs/paper.js',
  'danielgatis/rembg',
  'python-pillow/Pillow',
  'tauri-apps/tauri',
  'opentypejs/opentype.js'
)

foreach ($r in $repos) {
  $name = $r.Split('/')[1]
  $target = Join-Path $dest $name
  if (Test-Path $target) { Write-Host "skip  $r (exists)"; continue }
  git clone --quiet --depth 1 "https://github.com/$r.git" $target
  if ($LASTEXITCODE -eq 0) { Write-Host "ok    $r" } else { Write-Warning "failed $r" }
}
