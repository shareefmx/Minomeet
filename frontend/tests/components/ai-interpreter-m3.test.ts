// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(import.meta.dir, '../..');

describe('Change Request Grep Guard: Zero Forbidden Engine/Model/Provider/Mode Controls', () => {
  const INTERPRETER_FILES = [
    'src/components/modals/InterpreterConfigModal.tsx',
    'src/components/screens/InterpreterSettingsTab.tsx',
    'src/components/screens/RecordingScreen.tsx',
    'src/services/interpreter.ts',
    'src/types/interpreter.ts',
  ];

  test('No "Processing mode", "Translation provider", "Transcription engine", "Transcription model", or Whisper appears in AI Interpreter UI/services/types', () => {
    for (const rel of INTERPRETER_FILES) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf-8');
      expect(content).not.toMatch(/processing\s*mode/i);
      expect(content).not.toMatch(/translation\s*provider/i);
      expect(content).not.toMatch(/transcription\s*engine/i);
      expect(content).not.toMatch(/transcription\s*model/i);
      expect(content).not.toMatch(/\bwhisper\b/i);
      expect(content).not.toMatch(/openai-tts/i);
      expect(content).not.toMatch(/purple|violet/i);
    }
  });

  test('Unsupported languages (Malayalam, Hindi, Tamil, Japanese) never appear in AI Interpreter registry or pickers', () => {
    for (const rel of INTERPRETER_FILES) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf-8');
      expect(content).not.toContain('Malayalam');
      expect(content).not.toContain('Hindi');
      expect(content).not.toContain('Tamil');
      if (rel.endsWith('InterpreterConfigModal.tsx') || rel.endsWith('InterpreterSettingsTab.tsx')) {
        expect(content).not.toMatch(/value=['"](ml|hi|ta|ja)['"]/);
      }
    }
  });
});
