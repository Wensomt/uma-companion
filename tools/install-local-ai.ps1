param([switch]$Vulkan)

$ErrorActionPreference = 'Stop'
$dataRoot = if ($env:UMA_DATA_DIR) { $env:UMA_DATA_DIR } else { Join-Path (Split-Path -Parent $PSScriptRoot) '.uma-local' }
$directory = Join-Path $dataRoot 'ai'
$release = 'b13007'
$model = 'qwen2.5-1.5b-instruct-q4_k_m.gguf'
$modelRevision = 'dd26da440ef0330c47919d1ecae0966d24022222'
New-Item -ItemType Directory -Force $directory | Out-Null

function Get-VerifiedDownload($Url, $Name, $Expected) {
    $target = Join-Path $directory $Name
    if ((Test-Path -LiteralPath $target) -and (Get-FileHash -LiteralPath $target).Hash -eq $Expected) { return $target }
    $partial = "$target.$PID.partial"
    try {
        Write-Host "Downloading $Name"
        Invoke-WebRequest $Url -OutFile $partial -ProgressAction SilentlyContinue
        if ((Get-FileHash -LiteralPath $partial).Hash -ne $Expected) { throw "Unexpected SHA-256 for $Name." }
        Move-Item -LiteralPath $partial -Destination $target -Force
    } finally {
        if (Test-Path -LiteralPath $partial) { Remove-Item -LiteralPath $partial }
    }
    return $target
}

function Install-Llama($Backend, $Hash) {
    $name = "llama-$release-bin-win-$Backend-x64.zip"
    $archive = Get-VerifiedDownload "https://github.com/ggml-org/llama.cpp/releases/download/$release/$name" $name $Hash
    $destination = Join-Path $directory "llama-$Backend"
    Expand-Archive -LiteralPath $archive -DestinationPath $destination -Force
    if (!(Test-Path -LiteralPath (Join-Path $destination 'llama-server.exe'))) { throw "Missing llama-server.exe for $Backend." }
}

Install-Llama 'cpu' 'CCABB7900EF842F72679B64845596C9FE67F17E6A3881C820BEE56C58991AD26'
if ($Vulkan) { Install-Llama 'vulkan' 'EE8D80DD6574C042DF8693A0C2A4E872EAE0FA4B11F7650FE1E3D6B8782D3DB0' }
Get-VerifiedDownload "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/$modelRevision/$model" $model `
    '6A1A2EB6D15622BF3C96857206351BA97E1AF16C30D7A74EE38970E434E9407E' | Out-Null
Write-Output 'Local Qwen is ready. Restart Uma Companion to enable it.'
