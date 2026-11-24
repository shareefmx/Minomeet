#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(dirname "$SCRIPT_DIR")"
FIXTURES_DIR="$REPO_ROOT/tests/fixtures"

mkdir -p "$FIXTURES_DIR"

FFMPEG="ffmpeg"
if command -v /opt/homebrew/bin/ffmpeg >/dev/null 2>&1; then
    FFMPEG="/opt/homebrew/bin/ffmpeg"
fi

echo "🎬 Generating test media fixtures in $FIXTURES_DIR using $FFMPEG..."

# 1. 5s sine wave 16kHz mono WAV
$FFMPEG -y -f lavfi -i "sine=frequency=440:duration=5" -ar 16000 -ac 1 "$FIXTURES_DIR/test_5s.wav"

# 2. 5s MP3
$FFMPEG -y -f lavfi -i "sine=frequency=440:duration=5" -c:a libmp3lame "$FIXTURES_DIR/test_5s.mp3"

# 3. 5s M4A (AAC)
$FFMPEG -y -f lavfi -i "sine=frequency=440:duration=5" -c:a aac "$FIXTURES_DIR/test_5s.m4a"

# 4. 5s MP4 with audio
$FFMPEG -y -f lavfi -i "testsrc=duration=5:size=320x240:rate=30" -f lavfi -i "sine=frequency=440:duration=5" -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest "$FIXTURES_DIR/test_5s.mp4"

# 5. 5s MOV with audio
$FFMPEG -y -f lavfi -i "testsrc=duration=5:size=320x240:rate=30" -f lavfi -i "sine=frequency=440:duration=5" -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest "$FIXTURES_DIR/test_5s.mov"

# 6. 5s MP4 WITHOUT audio
$FFMPEG -y -f lavfi -i "testsrc=duration=5:size=320x240:rate=30" -c:v libx264 -pix_fmt yuv420p -an "$FIXTURES_DIR/test_no_audio.mp4"

# 7. Corrupt audio file
echo "corrupt random content" > "$FIXTURES_DIR/test_corrupt.mp3"

echo "✅ Generated all test fixtures successfully."
ls -lh "$FIXTURES_DIR"
