# Downloads static FFmpeg + FFprobe for Windows x64 into resources/ffmpeg/
# so `npm run app:build` bundles them with the installer.
#
# Source: BtbN FFmpeg-Builds (GPL build: includes libx264/libx265/libvpx).
# Distributing GPL FFmpeg binaries means your installer must comply with the
# GPL (ship the licence and offer the corresponding source). See README.
#
# Usage:  powershell -ExecutionPolicy Bypass -File scripts/fetch-ffmpeg.ps1
param(
  [string]$Url = "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip"
)
$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$dest = Join-Path $root "resources\ffmpeg"
$work = Join-Path ([IO.Path]::GetTempPath()) ("mfx-ffmpeg-" + [guid]::NewGuid())
New-Item -ItemType Directory -Force -Path $work, $dest | Out-Null

try {
  $zip = Join-Path $work "ffmpeg.zip"
  Write-Host "Downloading $Url"
  Invoke-WebRequest -Uri $Url -OutFile $zip -UseBasicParsing
  Expand-Archive -Path $zip -DestinationPath $work -Force

  foreach ($name in "ffmpeg.exe", "ffprobe.exe") {
    $found = Get-ChildItem -Path $work -Recurse -Filter $name | Select-Object -First 1
    if (-not $found) { throw "$name not found in the downloaded archive" }
    Copy-Item $found.FullName (Join-Path $dest $name) -Force
  }
  $license = Get-ChildItem -Path $work -Recurse -Filter "LICENSE*" | Select-Object -First 1
  if ($license) { Copy-Item $license.FullName (Join-Path $dest "FFMPEG-LICENSE.txt") -Force }

  & (Join-Path $dest "ffmpeg.exe") -hide_banner -version | Select-Object -First 1
  Write-Host "FFmpeg installed to $dest"
}
finally {
  Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}
