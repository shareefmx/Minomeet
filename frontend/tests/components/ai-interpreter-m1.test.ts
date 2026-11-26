import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import path from 'path';
import { DEFAULT_INTERPRETER_CONFIG } from '../../src/types/interpreter';
import { interpreterService } from '../../src/services/interpreter';

const ROOT = path.resolve(import.meta.dir, '../..');

describe('M1: AI Interpreter (Subtitles Only) — UI, Validation, and Isolation', () => {
  test('Sidebar inserts AI Interpreter + Beta badge below Start Recording without altering Start Recording', () => {
    const sidebar = fs.readFileSync(path.join(ROOT, 'src/components/layout/Sidebar.tsx'), 'utf-8');
    const startIdx = sidebar.indexOf('Start Recording');
    const interpIdx = sidebar.indexOf('AI Interpreter');
    const importIdx = sidebar.indexOf('Import Recording');
    expect(startIdx).toBeGreaterThan(-1);
    expect(interpIdx).toBeGreaterThan(startIdx);
    expect(importIdx).toBeGreaterThan(interpIdx);
    expect(sidebar).toContain("isInterpreterActive ? 'bg-white/20 text-white'");
    expect(sidebar).toContain('Record, transcribe and translate conversations into your preferred language in real time.');
  });

  test('RecordingScreen isolates interpreter view from standard liveTranscript view', () => {
    const rec = fs.readFileSync(path.join(ROOT, 'src/components/screens/RecordingScreen.tsx'), 'utf-8');
    const condIdx = rec.indexOf('{isInterpreterActive ? (');
    const fallbackIdx = rec.indexOf(': liveTranscript.length === 0');
    expect(condIdx).toBeGreaterThan(-1);
    expect(fallbackIdx).toBeGreaterThan(condIdx);
  });

  test('Local-Only mode blocks cloud providers and identical language pairs fail validation', async () => {
    const sameLang = await interpreterService.validateConfig({
      ...DEFAULT_INTERPRETER_CONFIG,
      myLanguage: 'en',
      participantLanguage: 'en',
    });
    expect(sameLang.valid).toBe(false);

    const cloudInLocal = await interpreterService.validateConfig({
      ...DEFAULT_INTERPRETER_CONFIG,
      processingMode: 'local',
      translationProvider: 'gemini',
    });
    expect(cloudInLocal.valid).toBe(false);
  });

  test('Language capability registry accurately reflects Parakeet v3 exclusions', async () => {
    const langs = await interpreterService.getSupportedLanguages();
    const ml = langs.find((l) => l.code === 'ml');
    const ja = langs.find((l) => l.code === 'ja');
    const en = langs.find((l) => l.code === 'en');
    expect(ml?.sttParakeet).toBe(false);
    expect(ja?.sttParakeet).toBe(false);
    expect(en?.sttParakeet).toBe(true);
  });

  test('worker.rs gates interpreter hook behind atomic INTERPRETER_ACTIVE check', () => {
    const worker = fs.readFileSync(path.join(ROOT, 'src-tauri/src/audio/transcription/worker.rs'), 'utf-8');
    expect(worker).toContain('!is_partial && crate::interpreter::INTERPRETER_ACTIVE.load(Ordering::Relaxed)');
  });
});
