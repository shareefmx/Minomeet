// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import path from 'path';
import { InterpreterTranscriptSegment, PARAKEET_V3_LANGUAGE_CODES } from '../../src/types/interpreter';
import { upsertInterpreterSegment } from '../../src/utils/interpreterTranscript';

const ROOT = path.resolve(import.meta.dir, '../..');

describe('AI Interpreter Integration & Regression Contracts', () => {
  test('Transcript upserter preserves chronological sequence & upgrades partial to translated final cleanly', () => {
    const partial: InterpreterTranscriptSegment = {
      segmentId: 'seg-live-1',
      sessionId: 's1',
      streamId: 'sys',
      direction: 'incoming',
      sequenceNumber: 1,
      revision: 1,
      configuredSourceLanguage: 'es',
      targetLanguage: 'en',
      originalText: 'Hola',
      startTimeMs: 1000,
      endTimeMs: 1500,
      translationStatus: 'partial',
      isFinal: false,
    };
    const translated = {
      ...partial,
      originalText: 'Hola, ¿cómo estás?',
      revision: 3,
      translatedText: 'Hello, how are you?',
      translationStatus: 'completed',
      isFinal: true,
    };
    let list = upsertInterpreterSegment([], partial, 's1');
    list = upsertInterpreterSegment(list, translated, 's1');
    expect(list.length).toBe(1);
    expect(list[0].revision).toBe(3);
    expect(list[0].translatedText).toBe('Hello, how are you?');
  });

  test('Every language in registry matches backend Parakeet v3 codes (25 languages)', () => {
    const rsLangs = fs.readFileSync(
      path.join(ROOT, 'src-tauri/src/interpreter/languages.rs'),
      'utf-8'
    );
    for (const code of PARAKEET_V3_LANGUAGE_CODES) {
      expect(rsLangs).toContain(`code: "${code}"`);
    }
  });
});
