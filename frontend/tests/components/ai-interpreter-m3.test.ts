import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import path from 'path';
import { DEFAULT_INTERPRETER_CONFIG } from '../../src/types/interpreter';
import { interpreterService } from '../../src/services/interpreter';

const ROOT = path.resolve(import.meta.dir, '../..');

describe('M3: AI Interpreter Outgoing Voice & Virtual Microphone Routing', () => {
  test('DEFAULT_INTERPRETER_CONFIG keeps separate 20% orig and 100% trans outgoing gains', () => {
    expect(DEFAULT_INTERPRETER_CONFIG.outgoingOriginalVolume).toBe(0.20);
    expect(DEFAULT_INTERPRETER_CONFIG.outgoingTranslatedVolume).toBe(1.00);
    expect(DEFAULT_INTERPRETER_CONFIG.echoCancellation).toBe(true);
  });

  test('validateConfig warns and disables outgoing voice when virtual mic is absent', async () => {
    const noVmic = await interpreterService.validateConfig({
      ...DEFAULT_INTERPRETER_CONFIG,
      direction: 'outgoing',
      enableOutgoingVoice: true,
      virtualMicDeviceId: null,
      myLanguage: 'en',
      participantLanguage: 'ja',
    });
    expect(noVmic.valid).toBe(true);
    expect(noVmic.canRunOutgoingVoice).toBe(false);
    expect(noVmic.warnings.length).toBeGreaterThan(0);

    const withVmic = await interpreterService.validateConfig({
      ...DEFAULT_INTERPRETER_CONFIG,
      direction: 'both',
      enableIncomingVoice: true,
      enableOutgoingVoice: true,
      virtualMicDeviceId: 'BlackHole 2ch',
      myLanguage: 'en',
      participantLanguage: 'ja',
    });
    expect(withVmic.valid).toBe(true);
    expect(withVmic.canRunOutgoingVoice).toBe(true);
  });

  test('Modal and RecordingScreen expose outgoing virtual mic setup, Test Virtual Mic, and Mute Out controls without purple styling', () => {
    const modal = fs.readFileSync(
      path.join(ROOT, 'src/components/modals/InterpreterConfigModal.tsx'),
      'utf-8'
    );
    expect(modal).toContain('Bidirectional Voice (Incoming + Outgoing)');
    expect(modal).toContain('Outgoing Virtual Microphone (Meet / Zoom / Teams)');
    expect(modal).toContain('Test Virtual Mic');
    expect(modal).toContain('Outgoing Original Mic Gain');
    expect(modal).toContain('Outgoing Translated Gain');
    expect(modal).toContain('Feedback prevention');
    expect(modal).not.toMatch(/purple|violet/i);

    const rec = fs.readFileSync(
      path.join(ROOT, 'src/components/screens/RecordingScreen.tsx'),
      'utf-8'
    );
    expect(rec).toContain('toggleOutgoingMute');
    expect(rec).toContain('Mute Out');
  });

  test('virtual_mic.rs implements EchoGuard, virtual driver detection, and loopback self-test', () => {
    const vmic = fs.readFileSync(
      path.join(ROOT, 'src-tauri/src/interpreter/virtual_mic.rs'),
      'utf-8'
    );
    expect(vmic).toContain('pub struct EchoGuard');
    expect(vmic).toContain('detect_virtual_mics');
    expect(vmic).toContain('run_virtual_mic_self_test');
    expect(vmic).toContain('blackhole');
  });
});
