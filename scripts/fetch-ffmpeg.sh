#!/usr/bin/env bash
# Downloads static FFmpeg + FFprobe into resources/ffmpeg/ so `npm run app:build`
# bundles them with the app.
#
#   Linux x64  — BtbN FFmpeg-Builds (GPL)
#   macOS      — evermeet.cx static builds (x86_64; run under Rosetta 2 on Apple
#                Silicon). Override with FFMPEG_URL / FFPROBE_URL for native arm64.
#
# GPL builds include libx264/libx265; distributing them obliges you to comply with
# the GPL (ship the licence, offer the source). See README.
#
# Usage:  bash scripts/fetch-ffmpeg.sh
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
dest="$root/resources/ffmpeg"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$dest"

case "$(uname -s)" in
  Linux)
    url="${FFMPEG_URL:-https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-linux64-gpl.tar.xz}"
    echo "Downloading $url"
    curl -fL --retry 3 -o "$work/ffmpeg.tar.xz" "$url"
    tar -xJf "$work/ffmpeg.tar.xz" -C "$work"
    for bin in ffmpeg ffprobe; do
      src="$(find "$work" -type f -name "$bin" -path '*/bin/*' | head -n1)"
      [ -n "$src" ] || { echo "$bin not found in archive" >&2; exit 1; }
      install -m 0755 "$src" "$dest/$bin"
    done
    lic="$(find "$work" -maxdepth 2 -name 'LICENSE*' | head -n1 || true)"
    [ -n "$lic" ] && cp "$lic" "$dest/FFMPEG-LICENSE.txt"
    ;;
  Darwin)
    ff_url="${FFMPEG_URL:-https://evermeet.cx/ffmpeg/getrelease/zip}"
    fp_url="${FFPROBE_URL:-https://evermeet.cx/ffmpeg/getrelease/ffprobe/zip}"
    for pair in "ffmpeg|$ff_url" "ffprobe|$fp_url"; do
      bin="${pair%%|*}"; url="${pair#*|}"
      echo "Downloading $url"
      curl -fL --retry 3 -o "$work/$bin.zip" "$url"
      unzip -o -q "$work/$bin.zip" -d "$work/$bin"
      install -m 0755 "$work/$bin/$bin" "$dest/$bin"
    done
    ;;
  *)
    echo "Unsupported OS: $(uname -s). On Windows run scripts/fetch-ffmpeg.ps1." >&2
    exit 1
    ;;
esac

"$dest/ffmpeg" -hide_banner -version | head -n1
echo "FFmpeg installed to $dest"
