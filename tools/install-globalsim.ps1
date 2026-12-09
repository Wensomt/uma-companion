$ErrorActionPreference = 'Stop'
$revision = '80b54cacf174b54ff6f7ca27ee7f88b5856c0bd1'
$archiveHash = '9298C521B8B46975BDBE4F17F4F9E8043183F7D3D39D41E1083731A6303139C8'
$dataRoot = if ($env:UMA_DATA_DIR) { $env:UMA_DATA_DIR } else { Join-Path (Split-Path -Parent $PSScriptRoot) '.uma-local' }
$directory = Join-Path $dataRoot 'globalsim'
$source = Join-Path $directory "GlobalSim-$revision"
$archive = Join-Path $directory 'source.zip'

$containerOS = docker info --format '{{.OSType}}'
if ($LASTEXITCODE -ne 0 -or $containerOS -ne 'linux') { throw 'Start Docker Desktop with Linux containers before building GlobalSim.' }
New-Item -ItemType Directory -Force $directory | Out-Null
if (!(Test-Path -LiteralPath $archive) -or (Get-FileHash -LiteralPath $archive).Hash -ne $archiveHash) {
    Invoke-WebRequest "https://codeload.github.com/daftuyda/GlobalSim/zip/$revision" -OutFile $archive
}
if ((Get-FileHash -LiteralPath $archive).Hash -ne $archiveHash) { throw 'Unexpected GlobalSim archive checksum.' }
Expand-Archive -LiteralPath $archive -DestinationPath $directory -Force

$build = @'
apt-get update -qq
apt-get install -y --no-install-recommends gcc-mingw-w64-x86-64-posix
rustup target add x86_64-pc-windows-gnu
export CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER=x86_64-w64-mingw32-gcc-posix
cargo build --release --no-default-features --locked --target x86_64-pc-windows-gnu --target-dir /tmp/uma-build
cp /usr/x86_64-w64-mingw32/lib/libwinpthread-1.dll /out/
cp /tmp/uma-build/x86_64-pc-windows-gnu/release/race_engine_rs_v2.exe /out/
'@
$linuxBuild = $build.Replace("`r`n", "`n")
docker run --rm --mount "type=bind,source=$source,target=/src,readonly" `
    --mount "type=bind,source=$directory,target=/out" --workdir /src `
    rust:1.93-slim-bookworm sh -ec $linuxBuild
if ($LASTEXITCODE -ne 0) { throw 'GlobalSim build failed.' }
Write-Output 'GlobalSim v77 is ready. Restart Uma Companion to enable Race Lab.'
