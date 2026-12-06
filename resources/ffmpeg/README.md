# Bundled FFmpeg

Put `ffmpeg` and `ffprobe` (`.exe` on Windows) for the target platform here
before packaging. To fetch them:

- `scripts/fetch-ffmpeg.ps1` on Windows;
- `scripts/fetch-ffmpeg.sh` on macOS and Linux.

See the project README, under "Building installers". Everything in this folder
except this file is git-ignored.

At runtime MarkFlowX looks for FFmpeg in this order:

1. The paths set in Settings.
2. This folder (bundled as `ffmpeg/` in the app resources).
3. Next to the executable.
4. `PATH`.
