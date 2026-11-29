# Third-Party Notices

Minomeet bundles or downloads external open-source tools under their respective licenses.

## FFmpeg (LGPL Builds)

Minomeet uses **LGPL** static builds of **FFmpeg** (without GPL components such as `--enable-gpl` / x264 / x265) for audio/video media conversion during import.

- **macOS (`aarch64-apple-darwin`, `x86_64-apple-darwin`)**
  - **Version:** FFmpeg `8.1.2`
  - **License:** GNU Lesser General Public License v2.1 (LGPL-2.1)
  - **Upstream source:** https://github.com/mt-mograph/ffmpeg-lgpl
  - **FFmpeg source & license details:** https://ffmpeg.org/legal.html

- **Windows (`x86_64-pc-windows-msvc`) and Linux (`x86_64-unknown-linux-gnu`, `aarch64-unknown-linux-gnu`)**
  - **Version:** FFmpeg `8.1.3` (`ffmpeg-n8.1.3-1004-g8524289d26-*-lgpl-8.1`)
  - **License:** GNU Lesser General Public License v2.1 or later (LGPL-2.1+)
  - **Upstream source:** https://github.com/BtbN/FFmpeg-Builds
  - **FFmpeg source & license details:** https://ffmpeg.org/legal.html

Exact pinned release URLs and SHA-256 checksums are recorded in `frontend/src-tauri/ffmpeg-sources.json`.
