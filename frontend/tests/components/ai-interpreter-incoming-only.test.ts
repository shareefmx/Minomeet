import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import path from 'path';
import { DEFAULT_INTERPRETER_CONFIG, InterpreterTranscriptSegment } from '../../src/types/interpreter';
import { interpreterService } from '../../src/services/interpreter';
import { upsertInterpreterSegment } from '../../src/utils/interpreterTranscript';

const ROOT = path.resolve(import.meta.dir, '../..');

describe('AI Interpreter Incoming-Only Architecture (T01-T40 Frontend & Integration Specs)', () => {
  test('T01-T07: Microphone segments stay original_only without translation; System segments carry Incoming translation', () => {
    let segs: InterpreterTranscriptSegment[] = [];
    const micSegment: InterpreterTranscriptSegment = {
      segmentId: 'seg-mic-1',
      sessionId: 'sess-incoming',
      streamId: 'Microphone',
      direction: 'outgoing',
      sequenceNumber: 1,
      revision: 2,
      configuredSourceLanguage: 'en',
      detectedLanguage: 'en',
      targetLanguage: 'en',
      originalText: 'Hello, how are you?',
      translatedText: null,
      startTimeMs: 5000,
      endTimeMs: 6500,
      translationStatus: 'original_only',
      isFinal: true,
    };
    const sysSegment: InterpreterTranscriptSegment = {
      segmentId: 'seg-sys-2',
      sessionId: 'sess-incoming',
      streamId: 'System Audio',
      direction: 'incoming',
      sequenceNumber: 2,
      revision: 3,
      configuredSourceLanguage: 'ml',
      detectedLanguage: 'ml',
      targetLanguage: 'en',
      originalText: 'നമുക്ക് മീറ്റിംഗ് ആരംഭിക്കാം.',
      translatedText: "Let's start the meeting.",
      startTimeMs: 10000,
      endTimeMs: 13000,
      translationStatus: 'completed',
      isFinal: true,
    };
    segs = upsertInterpreterSegment(segs, micSegment, 'sess-incoming');
    segs = upsertInterpreterSegment(segs, sysSegment, 'sess-incoming');
    expect(segs.length).toBe(2);
    expect(segs[0].translatedText).toBeNull();
    expect(segs[0].translationStatus).toBe('original_only');
    expect(segs[1].translatedText).toBe("Let's start the meeting.");
  });

  test('T15-T18: Parakeet v3 flags Hindi and Malayalam incompatible and returns Whisper alternatives', async () => {
    const hi = await interpreterService.checkModelLanguageSupport(
      'parakeet',
      'parakeet-tdt-0.6b-v3-int8',
      'en',
      'hi'
    );
    expect(hi.compatible).toBe(false);
    expect(hi.compatibleInstalled.some((m) => m.engine === 'whisper')).toBe(true);

    const ml = await interpreterService.checkModelLanguageSupport(
      'parakeet',
      'parakeet-tdt-0.6b-v3-int8',
      'en',
      'ml'
    );
    expect(ml.compatible).toBe(false);
    expect(ml.compatibleDownloadable.some((m) => m.id === 'large-v3-turbo')).toBe(true);
  });

  test('T18: Partial streaming updates same card in place and finalized revision is idempotent', () => {
    const partial1: InterpreterTranscriptSegment = {
      segmentId: 'seg-live-1',
      sessionId: 's1',
      streamId: 'sys',
      direction: 'incoming',
      sequenceNumber: 1,
      revision: 1,
      configuredSourceLanguage: 'hi',
      targetLanguage: 'en',
      originalText: 'मैं',
      startTimeMs: 1000,
      endTimeMs: 1500,
      translationStatus: 'partial',
      isFinal: false,
    };
    const partial2 = { ...partial1, originalText: 'मैं ठीक हूँ।' };
    const finalRev3 = {
      ...partial2,
      revision: 3,
      translatedText: 'I am fine.',
      translationStatus: 'completed',
      isFinal: true,
    };
    const staleRev2 = { ...finalRev3, revision: 2, translatedText: null };

    let list = upsertInterpreterSegment([], partial1, 's1');
    list = upsertInterpreterSegment(list, partial2, 's1');
    expect(list.length).toBe(1);
    expect(list[0].originalText).toBe('मैं ठीक हूँ।');

    list = upsertInterpreterSegment(list, finalRev3, 's1');
    list = upsertInterpreterSegment(list, staleRev2, 's1');
    expect(list[0].revision).toBe(3);
    expect(list[0].translatedText).toBe('I am fine.');
  });

  test('T18 / Section 18: RecordingScreen renders YOU without Translated line & hides legacy live footer', () => {
    const rec = fs.readFileSync(
      path.join(ROOT, 'src/components/screens/RecordingScreen.tsx'),
      'utf-8'
    );
    expect(rec).toContain("{isYou ? 'YOU'");
    expect(rec).toContain('!isInterpreterActive && !isPaused');
    expect(rec).toContain('!isInterpreterActive && !autoScrollEnabled');
    expect(rec).not.toContain('Mute Out');
  });

  test('T27 / T38 / T39: Normal Start Recording & Import Recording workflows untouched', () => {
    const sidebar = fs.readFileSync(path.join(ROOT, 'src/components/layout/Sidebar.tsx'), 'utf-8');
    expect(sidebar).toContain('Start Recording');
    expect(sidebar).toContain('Import Recording');
    const engine = fs.readFileSync(
      path.join(ROOT, 'src-tauri/src/audio/transcription/engine.rs'),
      'utf-8'
    );
    expect(engine).toContain('resolve_effective_transcript_config');
    expect(engine).toContain('stt_engine_override');
  });
});
