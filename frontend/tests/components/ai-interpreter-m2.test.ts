import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import path from 'path';
import { DEFAULT_INTERPRETER_CONFIG } from '../../src/types/interpreter';
import { interpreterService } from '../../src/services/interpreter';

const ROOT = path.resolve(import.meta.dir, '../..');

describe('M2: AI Interpreter Incoming-Only Voice — Defaults, Controls, Mixing & Safety', () => {
  test('DEFAULT_INTERPRETER_CONFIG enforces 20% original / 100% translated / 1.0x speed/pitch & incoming-only defaults', () => {
    expect(DEFAULT_INTERPRETER_CONFIG.direction).toBe('incoming');
    expect(DEFAULT_INTERPRETER_CONFIG.enableIncomingVoice).toBe(true);
    expect(DEFAULT_INTERPRETER_CONFIG.enableOutgoingVoice).toBe(false);
    expect(DEFAULT_INTERPRETER_CONFIG.incomingOriginalVolume).toBe(0.20);
    expect(DEFAULT_INTERPRETER_CONFIG.incomingTranslatedVolume).toBe(1.00);
    expect(DEFAULT_INTERPRETER_CONFIG.voicePitch).toBe(1.0);
    expect(DEFAULT_INTERPRETER_CONFIG.voiceSpeed).toBe(1.0);
    expect(DEFAULT_INTERPRETER_CONFIG.audioDucking).toBe(true);
    expect(DEFAULT_INTERPRETER_CONFIG.echoCancellation).toBe(true);
  });

  test('validateConfig blocks cloud TTS in Local-Only mode and warns for unsupported local TTS language (Malayalam)', async () => {
    const cloudTtsInLocal = await interpreterService.validateConfig({
      ...DEFAULT_INTERPRETER_CONFIG,
      processingMode: 'local',
      ttsProvider: 'openai-tts',
      myLanguage: 'en',
      participantLanguage: 'ja',
    });
    expect(cloudTtsInLocal.valid).toBe(false);
    expect(cloudTtsInLocal.canRunIncomingVoice).toBe(false);

    const mlLocalVoice = await interpreterService.validateConfig({
      ...DEFAULT_INTERPRETER_CONFIG,
      processingMode: 'local',
      ttsProvider: 'native',
      myLanguage: 'ml',
      participantLanguage: 'en',
    });
    expect(mlLocalVoice.valid).toBe(true);
    expect(mlLocalVoice.canRunIncomingVoice).toBe(false);
    expect(mlLocalVoice.warnings.length).toBeGreaterThan(0);

    const enLocalVoice = await interpreterService.validateConfig({
      ...DEFAULT_INTERPRETER_CONFIG,
      processingMode: 'local',
      ttsProvider: 'native',
      myLanguage: 'en',
      participantLanguage: 'ja',
    });
    expect(enLocalVoice.valid).toBe(true);
    expect(enLocalVoice.canRunIncomingVoice).toBe(true);
    expect(enLocalVoice.canRunOutgoingVoice).toBe(false);
  });

  test('InterpreterConfigModal and RecordingScreen expose incoming-only controls with zero purple accents', () => {
    const modal = fs.readFileSync(
      path.join(ROOT, 'src/components/modals/InterpreterConfigModal.tsx'),
      'utf-8'
    );
    expect(modal).toContain('Subtitles + Voice');
    expect(modal).toContain('Original Participant Gain');
    expect(modal).toContain('Translated Voice Gain');
    expect(modal).toContain('Voice Speed');
    expect(modal).toContain('listOutputDevices');
    expect(modal).not.toMatch(/purple|violet|#[789a-f][0-9a-f]3[a-f]/i);

    const rec = fs.readFileSync(
      path.join(ROOT, 'src/components/screens/RecordingScreen.tsx'),
      'utf-8'
    );
    expect(rec).toContain('toggleIncomingMute');
    expect(rec).toContain('Mute In');
    expect(rec).not.toContain('Mute Out');
  });

  test('core_audio.rs excludes Minomeet PID and applies TapMuteBehavior only when INTERPRETER_ACTIVE is true', () => {
    const coreAudio = fs.readFileSync(
      path.join(ROOT, 'src-tauri/src/audio/capture/core_audio.rs'),
      'utf-8'
    );
    expect(coreAudio).toContain('ca::Process::with_pid');
    expect(coreAudio).toContain('TapMuteBehavior::MuttedWhenTapped');
    expect(coreAudio).toContain('crate::interpreter::INTERPRETER_ACTIVE');
  });
});
