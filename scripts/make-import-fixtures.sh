#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(dirname "$SCRIPT_DIR")"
FIXTURES_DIR="$REPO_ROOT/tests/fixtures/import"

mkdir -p "$FIXTURES_DIR"

# Prefer bundled FFmpeg
FFMPEG="$REPO_ROOT/frontend/src-tauri/binaries/ffmpeg-aarch64-apple-darwin"
if [[ ! -x "$FFMPEG" ]]; then
    if command -v ffmpeg >/dev/null 2>&1; then
        FFMPEG="ffmpeg"
    else
        echo "Error: ffmpeg binary not found." >&2
        exit 1
    fi
fi

echo "🎬 Using FFmpeg: $FFMPEG"
echo "📁 Output fixtures directory: $FIXTURES_DIR"

TEMP_AIFF="$FIXTURES_DIR/_tmp_speech.aiff"

# 1. Generate speech using macOS `say`
SPEECH_TEXT="This is a short demo meeting. Sarah will deploy version one point two on Friday. We decided to move the launch to next Monday."
echo "🗣️ Generating synthetic speech with macOS say..."
say -o "$TEMP_AIFF" "$SPEECH_TEXT"

# 2. Convert speech to WAV (16kHz mono), MP3, M4A, FLAC, OGG
echo "🎙️ Converting to standard audio formats..."
$FFMPEG -y -i "$TEMP_AIFF" -ar 16000 -ac 1 "$FIXTURES_DIR/speech_10s.wav"
$FFMPEG -y -i "$TEMP_AIFF" -ar 16000 -ac 1 -c:a libmp3lame "$FIXTURES_DIR/speech_10s.mp3"
$FFMPEG -y -i "$TEMP_AIFF" -ar 16000 -ac 1 -c:a aac "$FIXTURES_DIR/speech_10s.m4a"
$FFMPEG -y -i "$TEMP_AIFF" -ar 16000 -ac 1 -c:a flac "$FIXTURES_DIR/speech_10s.flac"
$FFMPEG -y -i "$TEMP_AIFF" -ar 16000 -ac 1 -c:a libvorbis "$FIXTURES_DIR/speech_10s.ogg"

# 3. Create video with speech (MP4, MOV, MKV)
echo "🎬 Creating video fixtures with speech..."
$FFMPEG -y -f lavfi -i "testsrc=duration=10:size=640x360:rate=25" -i "$FIXTURES_DIR/speech_10s.wav" \
    -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest "$FIXTURES_DIR/speech_10s.mp4"

$FFMPEG -y -f lavfi -i "testsrc=duration=10:size=640x360:rate=25" -i "$FIXTURES_DIR/speech_10s.wav" \
    -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest "$FIXTURES_DIR/speech_10s.mov"

$FFMPEG -y -f lavfi -i "testsrc=duration=10:size=640x360:rate=25" -i "$FIXTURES_DIR/speech_10s.wav" \
    -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest "$FIXTURES_DIR/speech_10s.mkv"

# 4. Create MP4 with video but NO audio track
echo "🔇 Creating video with no audio track..."
$FFMPEG -y -f lavfi -i "testsrc=duration=5:size=320x240:rate=25" -c:v libx264 -pix_fmt yuv420p -an "$FIXTURES_DIR/video_no_audio.mp4"

# 5. Create silent audio file (10s zeros)
echo "🤫 Creating silent audio file..."
$FFMPEG -y -f lavfi -i "anullsrc=r=16000:cl=mono" -t 10 "$FIXTURES_DIR/silent_10s.wav"

# 6. Create corrupt file (truncated bytes)
echo "💥 Creating corrupt file..."
echo -n "ID3\x03\x00\x00\x00\x00\x00\x0fTIT2truncatedcorruptdata" > "$FIXTURES_DIR/corrupt_truncated.mp3"

# 7. Create unsupported text file renamed to .mp3
echo "📄 Creating unsupported document renamed to .mp3..."
echo "This is just plain text content and not an audio file at all." > "$FIXTURES_DIR/unsupported_fake.mp3"

# 8. Create 5-minute file by concatenating speech clip with pauses
echo "⏱️ Creating 5-minute concatenated speech file..."
CONCAT_LIST="$FIXTURES_DIR/_tmp_concat.txt"
rm -f "$CONCAT_LIST"
# 10s clip repeated 30 times = 300s = 5 minutes
for i in {1..30}; do
    echo "file 'speech_10s.mp3'" >> "$CONCAT_LIST"
done
$FFMPEG -y -f concat -safe 0 -i "$CONCAT_LIST" -c copy "$FIXTURES_DIR/speech_5min.mp3"

# Clean up temporary helper files
rm -f "$TEMP_AIFF" "$CONCAT_LIST"

echo "✅ All fixtures generated successfully in $FIXTURES_DIR!"
ls -lh "$FIXTURES_DIR"
