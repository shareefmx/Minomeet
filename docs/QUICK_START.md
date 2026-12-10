# Quick Start Guide

Get up and running with **Minomeet AI (`0.1.30`)** in under 10 minutes—record a live call or import an existing recording, transcribe locally with zero meeting bots, and export clean Minutes of Meeting (MOM).

---

## 1. Download & Install (5 Minutes)

Download the installer for your OS from [minomeet.in/download](https://minomeet.in/download/) or [GitHub Releases](https://github.com/shareefmx/Minomeet/releases/latest), then verify its SHA-256 checksum against the release `SHA256SUMS.txt`. The [security page](https://minomeet.in/security/) shows the exact evidence attached to the current release.

### macOS (Apple Silicon & Intel)
On macOS 10.13 or later, the official installer detects Apple Silicon, Intel, or Rosetta and downloads the matching stable DMG:

```sh
(d=$(mktemp -d) && trap 'rm -rf "$d"' EXIT && curl -fsSL https://minomeet.in/install.sh -o "$d/install.sh" && bash "$d/install.sh")
```

The script checks the official release checksum before installing. It asks before replacing an existing app and never uses `sudo` or removes quarantine. To install manually:

1. Download `Minomeet_<version>_aarch64.dmg` (Apple Silicon) or `Minomeet_<version>_x64.dmg` (Intel).
2. Open the DMG and drag **Minomeet.app** into **Applications**.
3. **First launch (ad-hoc signed build):** Minomeet is ad-hoc signed and not notarized by Apple. After verifying the checksum, use Apple's supported **System Settings → Privacy & Security → Open Anyway** process if prompted ([Apple instructions](https://support.apple.com/en-us/102445)). If macOS says the app is damaged or the checksum does not match, stop; do not remove quarantine or bypass Gatekeeper. Download again from the official release and report the issue if it continues.

### Windows (64-bit)

For a verified CLI install with the official x64 MSI, open PowerShell 5.1 or later and run:

```powershell
& ([scriptblock]::Create((Invoke-WebRequest -UseBasicParsing -Uri 'https://minomeet.in/install.ps1').Content))
```

Review the [installer source](https://minomeet.in/install.ps1) before use if preferred. The normal Windows Installer/UAC flow is used; the script does not change the execution policy or disable SmartScreen. The MSI and EXE lack a trusted Authenticode publisher signature, so stop and report a malware or file-damage warning.

1. Download the `.exe` (NSIS setup) or `.msi` installer from the official GitHub release.
2. Verify the exact file against `SHA256SUMS.txt`, then run the installer. The installers are unsigned and SmartScreen may warn; do not disable SmartScreen. See [Microsoft's guidance](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation).

### Linux (x64)

For a verified per-user AppImage install on x86_64, run:

```sh
(d=$(mktemp -d) && trap 'rm -rf "$d"' EXIT && curl -fsSL https://minomeet.in/install-linux.sh -o "$d/install-linux.sh" && bash "$d/install-linux.sh")
```

The default does not use `sudo`. On Debian or Ubuntu, add `--format deb` after the script path to use the checksum-verified DEB; the installer asks before invoking `sudo apt-get`. Review the [Linux installer source](https://minomeet.in/install-linux.sh). No RPM package is currently attached.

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
| **macOS says app is damaged** | Stop. Do not remove quarantine or bypass Gatekeeper. Re-download the file from the official release, verify `SHA256SUMS.txt`, and report the issue if the warning continues. |
| **macOS cannot verify developer** | Verify the source and checksum, then follow Apple's supported **System Settings → Privacy & Security → Open Anyway** flow. |
| **Slow local summary on CPU-only machine** | Switch to a smaller quantized model in **Model Settings**, connect local **Ollama**, or select an API provider. |
| **Linux AppImage fails to open (`FUSE` error)** | Install `libfuse2` (`sudo apt install libfuse2`) or run with `--appimage-extract-and-run`. |
| **Need deeper developer / build help** | See [BUILD.md](../BUILD.md), [SUPPORT.md](../SUPPORT.md), or open an issue at [github.com/shareefmx/Minomeet/issues](https://github.com/shareefmx/Minomeet/issues). |
