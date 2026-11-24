# Minomeet v0.1.23 Release Notes

**Release Date:** 2026-11-24  
**GitHub Release:** [https://github.com/shareefmx/Minomeet-Desktop-Application/releases/tag/v0.1.23](https://github.com/shareefmx/Minomeet-Desktop-Application/releases/tag/v0.1.23)  
**Repository:** [https://github.com/shareefmx/Minomeet-Desktop-Application](https://github.com/shareefmx/Minomeet-Desktop-Application)  

---

## 🌟 Highlights

- **Complete Calendar & Meetings Integration**: Connect Google Calendar and Microsoft Outlook directly inside Minomeet. View upcoming events, join links, and launch one-click "Record & Join" sessions with encrypted token storage.
- **Redesigned First-Launch Onboarding**: A clean 4-step wizard that empowers users to choose between 100% private on-device AI (Metal GPU / CPU) or Cloud API keys (Gemini, OpenAI, Claude, Groq, Ollama), with resumable downloads and zero tours.
- **Startup Version Update Notice**: Automatic, non-blocking check on app launch that notifies you when a new release is published on GitHub, with "Download", "Release Notes", "Remind me later", and "Skip this version" options.
- **Unified Canonical Versioning (0.1.23)**: Single source of truth synchronized across Tauri, Rust Cargo, and Next.js frontend, featuring dynamic runtime version detection.
- **Zero-Popup Token Security**: Encrypted file-based default token store eliminating repeated macOS keychain prompts and auto-recovering account sessions seamlessly.

---

## 🚀 What's New by Topic

### 📅 Meetings & Calendar Integration
- **Unified Schedule View**: Brand-new Meetings screen with day navigation, interactive week strip, and grouped event list.
- **Multi-Account Calendar Sync**: Connect multiple Google and Microsoft Office 365 accounts with dynamic account switching.
- **One-Click Meeting Actions**: Instant "Join" and "Record & Join" buttons that validate meeting URLs against a strict allowlist (Google Meet, Zoom, Microsoft Teams, Webex).
- **Silent Proactive Token Refresh**: Seamless session recovery ensuring meetings sync continuously without re-authentication loops.

### 🪄 First-Launch Onboarding Experience
- **4-Page Native macOS Flow**: Clean card-based visual design with progress stepper, permission grants, and audio verification.
- **Local Model vs. API Key Choice**: Choose between bundled on-device models or configuring custom API keys with an honest privacy statement.
- **Resumable Downloads**: Background model downloader with real-time download speed (MB/s), MB counter, and pause/resume support.
- **Direct Home Routing**: Onboarding finishes directly on the Home dashboard with no outdated modal tours.

### 🤖 AI Model Architecture & Direct Navigation
- **Direct Navigation**: Clicking "Change Model" anywhere in the app (Home, Notes, Chatbot) routes immediately to **Settings → AI Models**.
- **Model Readiness Detection**: Proactive warning banners and guidance when local models need download or API keys require configuration.
- **Keychain API Key Storage**: Hardware-backed credential encryption for external model providers.

### 🔔 System Intelligence & Update Notifications
- **In-App Startup Banner**: Elegant, dismissable update banner displayed on the Home screen 3 seconds after startup.
- **Smart 6-Hour Cache**: Minimizes network traffic by rate-limiting GitHub release API queries and silently degrading when offline.
- **Privacy-First Controls**: User toggle in both About modal and Settings > General & Storage: "Notify me about new versions on startup".

---

## 📦 Upgrade Instructions

### macOS (Apple Silicon & Intel)
1. Download the latest `.dmg` installer from [GitHub Releases](https://github.com/shareefmx/Minomeet-Desktop-Application/releases/tag/v0.1.23).
2. Open the disk image and drag `Minomeet.app` into your `Applications` folder.
3. Launch Minomeet. All existing meetings, settings, and encrypted credentials will be preserved automatically.

---

## 🔒 Checksums (SHA-256)

*(Checksums will be generated upon release artifact compilation)*

```text
# Minomeet_0.1.23_aarch64.dmg
PENDING_BUILD_HASH_ARM64

# Minomeet_0.1.23_x64.dmg
PENDING_BUILD_HASH_X64
```
