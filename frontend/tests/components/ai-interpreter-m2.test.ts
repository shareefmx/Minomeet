// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import path from 'path';
import { DEFAULT_INTERPRETER_CONFIG } from '../../src/types/interpreter';
import { classifyOutputDeviceName, interpreterService, sanitizePersistedConfig } from '../../src/services/interpreter';

const ROOT = path.resolve(import.meta.dir, '../..');

describe('M2: AI Interpreter Dialog Notices, Speaker/Headphone Check & Subtitles-Only Fallback', () => {
  test('DEFAULT_INTERPRETER_CONFIG preserves 20% / 100% / 1.0x and safe language defaults', () => {
    expect(DEFAULT_INTERPRETER_CONFIG.myLanguage).toBe('en');
    expect(DEFAULT_INTERPRETER_CONFIG.participantLanguage).toBe('es');
    expect(DEFAULT_INTERPRETER_CONFIG.incomingOriginalVolume).toBe(0.20);
    expect(DEFAULT_INTERPRETER_CONFIG.incomingTranslatedVolume).toBe(1.00);
    expect(DEFAULT_INTERPRETER_CONFIG.outgoingOriginalVolume).toBe(0.20);
    expect(DEFAULT_INTERPRETER_CONFIG.outgoingTranslatedVolume).toBe(1.00);
    expect(DEFAULT_INTERPRETER_CONFIG.masterVolume).toBe(1.0);
    expect(DEFAULT_INTERPRETER_CONFIG.voicePitch).toBe(1.0);
    expect(DEFAULT_INTERPRETER_CONFIG.voiceSpeed).toBe(1.0);
    expect(DEFAULT_INTERPRETER_CONFIG.allowCloudThisSession).toBe(false);
  });

  test('sanitizePersistedConfig never remembers session cloud consent', () => {
    const persisted = sanitizePersistedConfig({
      ...DEFAULT_INTERPRETER_CONFIG,
      allowCloudThisSession: true,
      useBuiltinLocalThisSession: true,
      allowSpeakerOutputWarning: true,
    });
    expect(persisted.allowCloudThisSession).toBe(false);
    expect(persisted.useBuiltinLocalThisSession).toBe(false);
    expect(persisted.allowSpeakerOutputWarning).toBe(false);
  });

  test('Language without installed local TTS voice (Estonian) falls back to Subtitles only', async () => {
    const etCheck = await interpreterService.validateConfig({
      ...DEFAULT_INTERPRETER_CONFIG,
      myLanguage: 'et',
      participantLanguage: 'en',
      direction: 'both',
    });
    expect(etCheck.valid).toBe(true);
    expect(etCheck.canRunIncomingVoice).toBe(false);
    expect(etCheck.warnings.some((w) => w.includes('Estonian'))).toBe(true);
  });

  test('Output device classification flags speakers vs headphones properly', () => {
    expect(classifyOutputDeviceName('MacBook Air Speakers').kind).toBe('speakers');
    expect(classifyOutputDeviceName('External Headphones').kind).toBe('headphones');
    expect(classifyOutputDeviceName('AirPods Pro').kind).toBe('headphones');
    expect(classifyOutputDeviceName('BlackHole 2ch').kind).toBe('virtual');
  });

  test('InterpreterConfigModal renders all required info cards, speaker/headphone checks, and zero purple accents', () => {
    const modal = fs.readFileSync(
      path.join(ROOT, 'src/components/modals/InterpreterConfigModal.tsx'),
      'utf-8'
    );
    expect(modal).toContain('What it does');
    expect(modal).toContain('Use headphones');
    expect(modal).toContain('Beta delay');
    expect(modal).toContain('Continue anyway');
    expect(modal).toContain('Choose another device');
    expect(modal).toContain('Subtitles only');
    expect(modal).toContain('Use Built-in Local AI instead');
    expect(modal).toContain('Allow cloud for this session');
    expect(modal).not.toMatch(/purple|violet/i);
  });
});
