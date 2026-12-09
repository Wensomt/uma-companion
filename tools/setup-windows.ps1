param([switch]$ResearchBaseline, [switch]$Vulkan)

$ErrorActionPreference = 'Stop'
if (!$IsWindows) { throw 'Run this setup in PowerShell 7 on Windows x64.' }
$node = (Get-Command node.exe -ErrorAction Stop).Source
& $node -e 'if (Number(process.versions.node.split(".")[0]) < 24) process.exit(1)'
if ($LASTEXITCODE -ne 0) { throw 'Install Node.js 24 or newer before running setup.' }

& (Join-Path $PSScriptRoot 'install-live-collection.ps1')
& (Join-Path $PSScriptRoot 'install-globalsim.ps1')
& (Join-Path $PSScriptRoot 'install-local-ai.ps1') -Vulkan:$Vulkan
if ($ResearchBaseline) {
    & $node (Join-Path $PSScriptRoot 'research-baseline.mjs') install
    if ($LASTEXITCODE -ne 0) { throw 'Research baseline could not be installed.' }
}
Write-Output 'Setup finished. Launch Start Uma Companion.cmd.'
