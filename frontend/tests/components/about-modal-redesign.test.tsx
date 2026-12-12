// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import { readFileSync } from 'fs';
import { resolve } from 'path';

describe('Minomeet AI About Modal Redesign Suite', () => {
  const root = resolve(__dirname, '../../');
  const aboutModalPath = resolve(root, 'src/components/modals/AboutModal.tsx');
  const appConfigPath = resolve(root, 'src/config/app.ts');
  const aboutModalCode = readFileSync(aboutModalPath, 'utf8');
  const appConfigCode = readFileSync(appConfigPath, 'utf8');

  it('Requirement 1: Header Section contains centered logo, name, badges, description, and close button', () => {
    // Top-right close button
    expect(aboutModalCode).toContain('closeModal(\'about\')');
    expect(aboutModalCode).toContain('<X className="w-5 h-5" />');
    expect(aboutModalCode).toContain('absolute top-5 right-5');

    // Centered application logo
    expect(aboutModalCode).toContain('<AppLogo');
    expect(aboutModalCode).toContain('size="lg"');
    expect(aboutModalCode).toContain('Minomeet AI Logo');

    // Application name
    expect(aboutModalCode).toContain('Minomeet AI');

    // Dynamic version badge, product tagline, and MIT license badge
    expect(aboutModalCode).toContain('Release');
    expect(aboutModalCode).toContain('Autonomous On-Device & Cloud AI');
    expect(aboutModalCode).toContain('MIT License');
    expect(aboutModalCode).toContain('text-green-700');

    // Concise product description
    expect(aboutModalCode).toContain('Real-time meeting intelligence, neural transcription, and executive Minutes of Meeting (MOM) that run privately on your machine.');
  });

  it('Requirement 2: GitHub Release Status card has GitHub icon, repo, and dark Check for Updates button', () => {
    expect(aboutModalCode).toContain('GitHub Release Status');
    expect(aboutModalCode).toContain('Repository:');
    expect(aboutModalCode).toContain('Check for Updates');
    expect(aboutModalCode).toContain('handleCheckUpdate');
    expect(aboutModalCode).toContain('api.checkUpdate');

    // Dark button styling
    expect(aboutModalCode).toContain('bg-gray-900');
    expect(aboutModalCode).toContain('text-white');
  });

  it('Requirement 3: Quick Navigation Buttons contains exactly 3 equal buttons in a single row', () => {
    expect(aboutModalCode).toContain('grid grid-cols-3 gap-2.5 mt-3 w-full');
    expect(aboutModalCode).toContain('GitHub Repo');
    expect(aboutModalCode).toContain('Releases');
    expect(aboutModalCode).toContain('Issues / Bugs');
    expect(aboutModalCode).toContain('REPO_URL');
    expect(aboutModalCode).toContain('RELEASES_URL');
    expect(aboutModalCode).toContain('issueUrl');
  });

  it('Requirement 4: Core Architecture & Capabilities contains 2x2 grid with 4 specific feature cards', () => {
    expect(aboutModalCode).toContain('CORE ARCHITECTURE & CAPABILITIES');
    expect(aboutModalCode).toContain('grid grid-cols-1 sm:grid-cols-2 gap-2.5');

    // Card 1: Privacy-First Architecture
    expect(aboutModalCode).toContain('100% Privacy-First');
    expect(aboutModalCode).toContain('Transcripts, audio, and embeddings remain on this device. Zero telemetry or data harvesting.');

    // Card 2: Multi-Model AI
    expect(aboutModalCode).toContain('Multi-Model AI');
    expect(aboutModalCode).toContain('Seamless dynamic routing for Ollama, OpenAI, Claude 3.7, Gemini 2.5, Groq, and OpenRouter.');

    // Card 3: Neural Speech-to-Text
    expect(aboutModalCode).toContain('Whisper Neural STT');
    expect(aboutModalCode).toContain('High-precision multi-language speech recognition powered by Whisper & Parakeet transformers.');

    // Card 4: Universal Meeting Support
    expect(aboutModalCode).toContain('Universal Support');
    expect(aboutModalCode).toContain('Compatible with Google Meet, Zoom, Teams, Slack Huddles, in-person speech, or audio imports.');
  });

  it('Requirement 5: Stack & Runtime card displays real project technologies and repository link', () => {
    expect(aboutModalCode).toContain('Stack & Runtime:');
    expect(aboutModalCode).toContain('Tauri 2.13');
    expect(aboutModalCode).toContain('Next.js 15.5');
    expect(aboutModalCode).toContain('React 18.3');
    expect(aboutModalCode).toContain('TypeScript 5.9');
    expect(aboutModalCode).toContain('Rust');
    expect(aboutModalCode).toContain('SQLite');
    expect(aboutModalCode).toContain('github.com/shareefmx/minomeet');
  });

  it('Requirement 6: Footer contains clickable Crafted by @shareefmx developer link', () => {
    expect(aboutModalCode).toContain('Crafted by');
    expect(aboutModalCode).toContain('@shareefmx');
    expect(aboutModalCode).toContain('handleOpenUrl(AUTHOR_URL)');
  });

  it('Requirement 7: Repository configuration targets shareefmx/Minomeet strictly', () => {
    expect(appConfigCode).toContain("export const GITHUB_OWNER = 'shareefmx';");
    expect(appConfigCode).toContain("export const GITHUB_REPO = 'Minomeet';");
    expect(appConfigCode).toContain("https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}");
  });

  it('Requirement 8: Dark mode support and responsive design constraints', () => {
    expect(aboutModalCode).toContain('dark:bg-neutral-900');
    expect(aboutModalCode).toContain('dark:text-neutral-100');
    expect(aboutModalCode).toContain('dark:border-neutral-800');
    expect(aboutModalCode).toContain('rounded-3xl');
    expect(aboutModalCode).toContain('max-h-[calc(100dvh-2rem)]');
  });
});
