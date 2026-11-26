# 06 — AI Interpreter UI Changes

## Setup Popup (`InterpreterConfigModal.tsx`)
Preserves the existing modal layout, blue `#2563eb` palette, Beta badge, Meeting Name, My/Participant Languages, Processing Mode, Translation Provider, and Cancel/Start buttons, while upgrading functionality for incoming-only operation:
- **Removed:** Bidirectional mode, outgoing mode, outgoing volume sliders, and Virtual Microphone / BlackHole configuration.
- **Added:**
  - `Transcription Engine` (`Whisper` | `Parakeet`) and dynamically filtered `Transcription Model` dropdown showing real status badges (`Ready`, `Installed`, `Not Downloaded`, `Downloading`, `Verifying`, `Incompatible`, `Insufficient Storage`, `Download Failed`) and file sizes.
  - Inline **Incompatible Language Banner** listing clickable `[Select <Installed Model>]` and `[Download <Model>]` buttons directly inside the popup.
  - Inline **Download Model** / **Retry** controls + live progress bar (`%`, `MB / total MB`, `MB/s`, `ETA`, `[Cancel Download]`).
  - `Physical Microphone` device picker + `Output Device` picker (disabled in `Subtitles Only`).
  - `Interpretation Mode`: `Subtitles + Voice` vs `Subtitles Only`.

## Live Transcription Screen (`RecordingScreen.tsx`)
- Header badge shows `<PARTICIPANT> → <MY_LANG>`.
- Removes `Mute Out` button (`Mute In` preserved for `Subtitles + Voice`).
- **`YOU` Cards (Physical Microphone):** Display `YOU`, timestamp, and `Original (<LANG>):` only — never a translated row, preserved even when viewing `Translated` filter.
- **`PARTICIPANT` Cards (System Audio):** Display `PARTICIPANT (<SRC> → <TGT>)`, timestamp, `Original (<SRC>):`, and `Translated (<TGT>):`.
- Hides standard `Live transcription active…` / `Jump to latest` footer bars whenever `isInterpreterActive` is true.

## Settings Tab (`InterpreterSettingsTab.tsx`)
Dedicated `Settings > AI Interpreter (Beta)` tab with General, Speech Recognition (Engine/Model + download), Audio Devices & Mix (`20%` orig / `100%` trans / AEC / Ducking), Translation Privacy (linking to `Settings > AI Model`), Voice Synthesis (`1.0x`), and Diagnostics (`state`, `ttsQueueDepth`, `duplicateEventsPrevented`, `lastTranslationLatencyMs`).
