// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import path from 'path';
import {
  DEFAULT_INTERPRETER_CONFIG,
  PARAKEET_V3_LANGUAGE_CODES,
  PARAKEET_V3_LANGUAGE_REGISTRY,
} from '../../src/types/interpreter';
import { interpreterService } from '../../src/services/interpreter';

const ROOT = path.resolve(import.meta.dir, '../..');

describe('M1: AI Interpreter — Parakeet-Only Registry, Non-Regression & Cloud Gate', () => {
  test('Sidebar inserts AI Interpreter + Beta badge without altering Start Recording', () => {
    const sidebar = fs.readFileSync(path.join(ROOT, 'src/components/layout/Sidebar.tsx'), 'utf-8');
    const startIdx = sidebar.indexOf('Start Recording');
    const interpIdx = sidebar.indexOf('AI Interpreter');
    const importIdx = sidebar.indexOf('Import Recording');
    expect(startIdx).toBeGreaterThan(-1);
    expect(interpIdx).toBeGreaterThan(startIdx);
    expect(importIdx).toBeGreaterThan(interpIdx);
  });

  test('RecordingScreen isolates interpreter view from standard liveTranscript view', () => {
    const rec = fs.readFileSync(path.join(ROOT, 'src/components/screens/RecordingScreen.tsx'), 'utf-8');
    expect(rec.indexOf('{isInterpreterActive ? (')).toBeGreaterThan(-1);
    expect(
      rec.indexOf(': displayLines.length === 0') > -1 ||
        rec.indexOf(': liveTranscript.length === 0') > -1
    ).toBe(true);
  });

  test('Language registry equals exact Parakeet v3 25 languages and rejects unsupported codes', async () => {
    const langs = await interpreterService.getSupportedLanguages();
    expect(langs.length).toBe(PARAKEET_V3_LANGUAGE_CODES.length);
    for (const l of langs) {
      expect(PARAKEET_V3_LANGUAGE_CODES).toContain(l.code);
    }
    for (const bad of ['ml', 'hi', 'ta', 'ja', 'ko', 'zh', 'ar']) {
      expect(langs.some((l) => l.code === bad)).toBe(false);
    }
    expect(PARAKEET_V3_LANGUAGE_REGISTRY.length).toBe(25);
  });

  test('Cloud default AI blocks start until explicit session confirmation; Built-in works silently', async () => {
    const cloudUnconfirmed = await interpreterService.validateConfig(
      { ...DEFAULT_INTERPRETER_CONFIG, allowCloudThisSession: false },
      {
        provider: 'openai',
        providerName: 'OpenAI',
        model: 'gpt-4o-mini',
        modelDisplayName: 'GPT-4o mini',
        isLocal: false,
        ready: true,
        builtinLocalInstalled: true,
        builtinLocalModel: 'qwen3.5:4b',
        localTtsSummary: 'System voices (local)',
      }
    );
    expect(cloudUnconfirmed.valid).toBe(false);
    expect(cloudUnconfirmed.needsCloudConfirmation).toBe(true);

    const localSilent = await interpreterService.validateConfig(
      { ...DEFAULT_INTERPRETER_CONFIG, allowCloudThisSession: false },
      {
        provider: 'builtin-ai',
        providerName: 'Built-in Neural AI (Local)',
        model: 'qwen3.5:4b',
        modelDisplayName: 'Qwen 3.5 4B (Local)',
        isLocal: true,
        ready: true,
        builtinLocalInstalled: true,
        builtinLocalModel: 'qwen3.5:4b',
        localTtsSummary: 'System voices (local)',
      }
    );
    expect(localSilent.valid).toBe(true);
    expect(localSilent.needsCloudConfirmation).toBe(false);
  });
});
