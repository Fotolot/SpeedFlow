# Installs SpeedFlow into DaVinci Resolve Studio (Windows). Run install-windows.bat.
$ErrorActionPreference = 'Stop'
$src = Join-Path $PSScriptRoot 'plugin'
if (-not (Test-Path $src)) { $src = Join-Path $PSScriptRoot '..\plugin' }
$resolve = Join-Path $env:PROGRAMDATA 'Blackmagic Design\DaVinci Resolve\Support'
$node = Join-Path $resolve 'Developer\Workflow Integrations\Examples\SamplePlugin\WorkflowIntegration.node'
$dest = Join-Path $resolve 'Workflow Integration Plugins\com.fotolot.speedflow'
if (-not (Test-Path $node)) {
  Write-Host 'Nie znaleziono pliku WorkflowIntegration.node. Czy masz DaVinci Resolve Studio?'
  exit 1
}
New-Item -ItemType Directory -Force -Path $dest | Out-Null
Copy-Item -Path (Join-Path $src '*') -Destination $dest -Recurse -Force
Copy-Item -Path $node -Destination $dest -Force
Write-Host 'Gotowe. Uruchom Resolve ponownie i wybierz Workspace > Workflow Integrations > SpeedFlow.'
