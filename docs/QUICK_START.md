# Quick Start Guide

Get up and running with **Minomeet AI (`0.1.30`)** in under 10 minutes—record a live call or import an existing recording, transcribe locally with zero meeting bots, and export clean Minutes of Meeting (MOM).

---

## 1. Download & Install (5 Minutes)

Download the installer for your OS from [minomeet.in/download](https://www.minomeet.in/download/) or [GitHub Releases](https://github.com/shareefmx/Minomeet/releases/latest), then verify its SHA-256 checksum against the release `SHA256SUMS.txt`.

### macOS (Apple Silicon & Intel)
1. Download `Minomeet_<version>_aarch64.dmg` (Apple Silicon) or `Minomeet_<version>_x64.dmg` (Intel).
2. Open the DMG and drag **Minomeet.app** into **Applications**.
3. **First launch (ad-hoc signed build):** Minomeet uses free ad-hoc signing (`-`) rather than paid Apple notarization. If Gatekeeper blocks first launch, open **System Settings → Privacy & Security → Open Anyway**, or run:
   ```bash
   xattr -dr com.apple.quarantine /Applications/Minomeet.app
   ```

### Windows (64-bit)
1. Download the `.exe` (NSIS setup) or `.msi` installer from GitHub Releases.
2. Run the installer. If Windows SmartScreen warns on a new open-source release, click **More info → Run anyway** after verifying `SHA256SUMS.txt`.

### Linux (x64)
- **Debian / Ubuntu (`.deb`):**
  ```bash
  sudo apt install ./Minomeet_<version>_amd64.deb
  ```
- **Universal AppImage (`.AppImage`):**
  ```bash
  chmod +x Minomeet_<version>_amd64.AppImage
  ./Minomeet_<version>_amd64.AppImage
  ```

---

## 2. First-Run Setup Wizard (3 Minutes)

On first launch, Minomeet opens the Setup Wizard (`4` steps on macOS; `3` steps on Windows & Linux):

1. **Step 1 — Welcome:** Review the local-first summary and click **Get Started**.
2. **Step 2 — Choose Engine:**
   - **Built-in Local AI (Recommended for Offline Privacy):** Downloads local speech transcription (**Parakeet** or **Whisper**) plus a local summary model (`qwen3.5` / `gemma3`).
   - **Bring Your Own API Key:** Connects **OpenAI**, **Anthropic Claude**, **Google Gemini**, **Groq**, **OpenRouter**, **Ollama**, or a **Custom OpenAI-Compatible** endpoint while keeping speech transcription local.
3. **Step 3 — Download & Connect:** Wait for the selected local model downloads to finish (you can pause/cancel and switch modes anytime), or test and save your provider key.
4. **Step 4 — Permissions (macOS only):** Grant **Microphone** and **Screen & System Audio Recording** permissions so Minomeet can capture both your voice and remote participants without joining your call as a bot.

---

## 3. Your First Meeting Workflow (2 Minutes)

### Option A: Record a Live Call
1. Join your Zoom, Google Meet, Microsoft Teams, or browser meeting as usual.
2. In Minomeet's left sidebar or Home screen, click **Start Recording**.
3. Speak normally—live transcript segments appear in real time. Use **Pause / Resume** anytime.
4. Click **Stop Recording**. In the **Name This Meeting** modal, enter a title or click **Suggest Title**, then save.

### Option B: Import an Existing Audio/Video File
1. Click **Import Audio** in the sidebar.
2. Select an `.mp3`, `.wav`, `.m4a`, `.mp4`, `.mov`, or `.mkv` file.
3. Minomeet extracts audio offline using its bundled **FFmpeg** sidecar and runs local transcription automatically.

### Generate Minutes & Export
1. Open the meeting from **Meetings** or **Notes**.
2. Pick one of the **5 built-in MOM templates** (or create your own) and click **Generate Summary**.
3. Review the structured summary alongside the timestamped transcript, or click **Ask Meetings** to query insights across past notes.
4. Export to **PDF**, **DOCX (Word)**, **Markdown**, or **Follow-Up Email**—no paywall.

---

## 4. Essential Controls & Settings

- **Interface Language vs. Meeting Language:** Open **Settings → General** to change the **Interface Language** (UI labels/navigation). Your **Transcription Language** and **AI Summary Output Language** remain configured independently so you can run an English UI while transcribing or summarizing in other languages.
- **Calendar Sync (Optional):** Open **Settings → Meetings** to connect **Google Calendar** (read-only scope) or **Microsoft Outlook** via browser PKCE OAuth.
- **Clean Reset:** To clear all meetings, tokens, API keys, and downloaded models and restart from Step 1, open **Settings → General → Reset Application, Cache & Installed Models**.

---

## 5. Quick Troubleshooting

| Symptom | Fix |
|---|---|
| **macOS cannot capture system audio** | Open **System Settings → Privacy & Security → Screen & System Audio Recording**, enable Minomeet, and quit & reopen the app. |
| **macOS says app is damaged / unverified** | Verify `SHA256SUMS.txt`, then run `xattr -dr com.apple.quarantine /Applications/Minomeet.app`. |
| **Slow local summary on CPU-only machine** | Switch to a smaller quantized model in **Model Settings**, connect local **Ollama**, or select an API provider. |
| **Linux AppImage fails to open (`FUSE` error)** | Install `libfuse2` (`sudo apt install libfuse2`) or run with `--appimage-extract-and-run`. |
| **Need deeper developer / build help** | See [BUILD.md](../BUILD.md), [SUPPORT.md](../SUPPORT.md), or open an issue at [github.com/shareefmx/Minomeet/issues](https://github.com/shareefmx/Minomeet/issues). |
