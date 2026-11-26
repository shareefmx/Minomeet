import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import path from 'path';
import { DEFAULT_INTERPRETER_CONFIG } from '../../src/types/interpreter';
import { interpreterService } from '../../src/services/interpreter';

const ROOT = path.resolve(import.meta.dir, '../..');

describe('Incoming-Only Enforcement (Replaces Outgoing Virtual-Mic Interpretation)', () => {
  test('new interpreter configs keep outgoing voice disabled and never require virtual mics', async () => {
    expect(DEFAULT_INTERPRETER_CONFIG.enableOutgoingVoice).toBe(false);
    const val = await interpreterService.validateConfig({
      ...DEFAULT_INTERPRETER_CONFIG,
      myLanguage: 'en',
      participantLanguage: 'hi',
    });
    expect(val.valid).toBe(true);
    expect(val.canRunOutgoingVoice).toBe(false);
  });

  test('InterpreterConfigModal and Settings omit virtual mic / outgoing voice clutter and expose AEC + Model Manager', () => {
    const modal = fs.readFileSync(
      path.join(ROOT, 'src/components/modals/InterpreterConfigModal.tsx'),
      'utf-8'
    );
    expect(modal).not.toContain('Bidirectional Voice');
    expect(modal).not.toContain('Outgoing Virtual Microphone');
    expect(modal).toContain('Transcription Engine');
    expect(modal).toContain('Transcription Model');
    expect(modal).toContain('Download Model');
    expect(modal).toContain('Acoustic Echo Cancellation');
    expect(modal).not.toMatch(/purple|violet/i);
  });

  test('pipeline.rs deactivates outgoing queue and leaves physical microphone speech original-only', () => {
    const pipe = fs.readFileSync(
      path.join(ROOT, 'src-tauri/src/interpreter/pipeline.rs'),
      'utf-8'
    );
    expect(pipe).toContain('let virtual_mix_stream: Option<Arc<LocalPlaybackMixStream>> = None;');
    expect(pipe).toContain('let outgoing_queue: Option<Arc<BoundedTtsQueue>> = None;');
    expect(pipe).toContain('direction == SegmentDirection::Outgoing');
    expect(pipe).toContain('"original_only"');
  });
});
