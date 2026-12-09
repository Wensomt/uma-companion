$ErrorActionPreference = 'Stop'
$dataRoot = if ($env:UMA_DATA_DIR) { $env:UMA_DATA_DIR } else { Join-Path (Split-Path -Parent $PSScriptRoot) '.uma-local' }
$directory = Join-Path $dataRoot 'umadump-source'
$revision = '0c35d3612eecbb03e66c2d8bb7e9764e4a25d777'
$version = '3.14.10'
New-Item -ItemType Directory -Force $directory | Out-Null

function Get-VerifiedArchive($Url, $Name, $Expected) {
    $target = Join-Path $directory $Name
    if (!(Test-Path -LiteralPath $target) -or (Get-FileHash -LiteralPath $target).Hash -ne $Expected) {
        Invoke-WebRequest $Url -OutFile $target
    }
    if ((Get-FileHash -LiteralPath $target).Hash -ne $Expected) { throw "Unexpected checksum for $Name." }
    return $target
}

$source = Get-VerifiedArchive "https://codeload.github.com/Werseter/umadump/zip/$revision" 'source.zip' '742F1587D1B1338194E58736EA098A2F18406D7AE5C51766B213917B2BE11FF6'
$python = Get-VerifiedArchive "https://www.python.org/ftp/python/$version/python-$version-embed-amd64.zip" 'python.zip' '90905E64A840557D8C1BC4F5B74DB3D7EE85E3FFB217611CAC1C7813ACEA4159'
Expand-Archive -LiteralPath $source -DestinationPath $directory -Force
Expand-Archive -LiteralPath $python -DestinationPath (Join-Path $directory 'python') -Force
Write-Output 'Live Collection is ready. Restart Uma Companion.'
