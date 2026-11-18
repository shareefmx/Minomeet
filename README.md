<div align="center">

  # ⚡ Minomeet AI Desktop

  ### Autonomous On-Device & Cloud Meeting Intelligence • Minutes of Meeting (MOM) Assistant

  <p align="center">
    <a href="https://github.com/shareefmx/Minomeet-Desktop-Application/releases"><img src="https://img.shields.io/badge/Release-v0.1.17-4f46e5?style=for-the-badge" alt="Release" /></a>
    <a href="https://github.com/shareefmx/Minomeet-Desktop-Application/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MIT-green.svg?style=for-the-badge" alt="License" /></a>
    <a href="https://tauri.app/"><img src="https://img.shields.io/badge/Tauri-v2.0-24c8db.svg?style=for-the-badge&logo=tauri" alt="Tauri v2" /></a>
    <a href="https://www.rust-lang.org/"><img src="https://img.shields.io/badge/Rust-2021-black.svg?style=for-the-badge&logo=rust" alt="Rust" /></a>
    <a href="https://nextjs.org/"><img src="https://img.shields.io/badge/Next.js-14-black.svg?style=for-the-badge&logo=next.js" alt="Next.js 14" /></a>
    <a href="https://github.com/openai/whisper"><img src="https://img.shields.io/badge/Whisper-Neural_STT-blueviolet.svg?style=for-the-badge" alt="Whisper STT" /></a>
    <a href="https://github.com/shareefmx/Minomeet-Desktop-Application/stargazers"><img src="https://img.shields.io/github/stars/shareefmx/Minomeet-Desktop-Application?style=for-the-badge&color=eab308" alt="Stars" /></a>
  </p>

  <p align="center">
    <b>Private, Multi-Source Audio Capture • Real-Time Speech-to-Text • Structured Minutes of Meeting (MOM) • Multi-Model AI Orchestration</b>
  </p>

  <p align="center">
    <a href="#-highlights">✨ Highlights</a> •
    <a href="#-architecture">🏗️ Architecture</a> •
    <a href="#-getting-started">🚀 Getting Started</a> •
    <a href="#-ai-orchestration">🤖 AI Models</a> •
    <a href="https://github.com/shareefmx/Minomeet-Desktop-Application/issues">🐛 Issues</a>
  </p>

  ---

</div>

<br />

## 🌟 Highlights

```
 ┌─────────────────┐     ┌──────────────────┐     ┌────────────────────────┐
 │ 🎙️ Dual Audio   │ ──► │ ⚡ Whisper Neural│ ──► │ 🤖 Multi-Model LLM     │ ──►  📄 Executive MOM
 │ (Mic + System)  │     │    Transcription │     │ (Ollama/Claude/GPT/...)│      + Action Matrix
 └─────────────────┘     └──────────────────┘     └────────────────────────┘
```

- 🛡️ **100% Privacy-First Architecture**: Audio streams, live transcripts, SQLite databases, and neural models run strictly local on your machine.
- ⚡ **Native System & Microphone Audio**: Real-time dual-stream audio capture powered by CPAL, ScreenCaptureKit (macOS), WASAPI (Windows), and PulseAudio/PipeWire (Linux)—captures Google Meet, Zoom, Slack, or in-person audio with zero latency.
- 🧠 **On-Device Whisper Neural STT**: Hardware-accelerated local transcription via `whisper-rs` (C++ `whisper.cpp`) supporting Apple Metal GPU, NVIDIA CUDA, CoreML, and CPU OpenBLAS fallbacks.
- 🤖 **Dynamic Multi-Model AI Orchestration**: Seamlessly connect **Ollama (Local LLMs)**, **OpenAI (GPT-4o)**, **Anthropic (Claude 3.7 Sonnet)**, **Google Gemini 2.5**, **Groq**, and **OpenRouter**.
- 📋 **Executive MOM Generation**: Automatically extracts structured Executive Summaries, Key Decisions, Discussion Highlights, Next Steps, and interactive Action Item matrices.
- 🗄️ **Embedded SQLite Storage**: Robust local relational storage in your system AppData directory; zero external server dependencies.
- 💬 **Ask Your Meetings AI**: Natural-language conversational Q&A assistant across historical meeting archives.
- 📄 **Export Suite**: Export print-ready PDFs, structured Markdown, and full text transcripts with one click.

---

## 🏗️ Architecture

Minomeet Desktop is built with [Tauri v2](https://tauri.app/), pairing a high-performance Rust core with a modern Next.js frontend into a single standalone application.

```mermaid
graph TD
    subgraph UI ["User Interface (Next.js 14 / React 18)"]
        A["Dashboard & Sidebar"]
        B["Live Waveform & Transcripts"]
        C["MOM & Notes Editor"]
    end

    subgraph NativeCore ["Desktop Core (Rust / Tauri v2)"]
        D["Tauri Command Bridge"]
        E["CPAL / CoreAudio Engine"]
        F["whisper-rs Neural STT (Metal GPU)"]
        G["SQLite Storage Engine"]
        H["Multi-Model AI Orchestration"]
    end

    A --> D
    B --> D
    C --> D
    D --> E
    D --> F
    D --> G
    D --> H
```

---

## 🚀 Getting Started

### Prerequisites

- **Node.js**: v20 or higher
- **pnpm**: v9 or higher (`npm install -g pnpm`)
- **Rust**: v1.77 or higher (`curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh`)

### Clone & Install

```bash
# Clone the repository
git clone https://github.com/shareefmx/Minomeet-Desktop-Application.git
cd Minomeet-Desktop-Application/frontend

# Install dependencies
pnpm install
```

### Running in Development

```bash
# Run web preview only
pnpm dev

# Run full native desktop app with Apple Metal GPU acceleration (macOS)
pnpm tauri:dev:metal

# Run desktop app with CPU OpenBLAS (Windows / Linux)
pnpm tauri:dev:cpu
```

### Production Build

```bash
# Build desktop installer (.dmg / .app / .deb / .msi)
pnpm tauri:build:metal
```

---

## 🤖 AI Orchestration

Minomeet allows you to seamlessly configure on-device and cloud LLM providers:

| Provider | Type | Supported Models | Key Features |
| :--- | :--- | :--- | :--- |
| **Ollama** | Local / Offline | Qwen 2.5, Llama 3.3, Mistral, Gemma 2 | 100% offline, zero data leaves machine |
| **OpenAI** | Cloud | GPT-4o, GPT-4o-mini, o1, o3-mini | High analytical fidelity, fast streaming |
| **Anthropic** | Cloud | Claude 3.7 Sonnet, Claude 3.5 Haiku | Deep reasoning, structured synthesis |
| **Google Gemini** | Cloud | Gemini 2.5 Flash, Gemini 2.5 Pro | Massive context windows, rapid inference |
| **Groq** | Cloud | LLaMA 3.3 70B, Mixtral 8x7B | Ultra-low latency inference |
| **OpenRouter** | Aggregator | DeepSeek R1, Qwen, Claude, LLaMA | Universal API routing |

---

## 🎯 Philosophy & Vision

Minomeet AI is engineered from the ground up to empower professionals, developers, and distributed teams with complete control over their meeting workflows. By combining local hardware acceleration with flexible multi-model intelligence, Minomeet guarantees that sensitive executive discussions, confidential roadmaps, and personal notes remain entirely within your private workstation perimeter.

---

## 📄 License

Distributed under the **MIT License**. See [LICENSE](LICENSE) for full legal text and copyright notices.

Developed with ❤️ by **[Muhammed Shareef](https://github.com/shareefmx)**.
