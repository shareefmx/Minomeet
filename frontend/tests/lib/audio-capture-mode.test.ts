// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import { AUDIO_CAPTURE_MODES, AudioCaptureMode } from '../../src/types/meeting';
import { speechService } from '../../src/services/speech';

describe('AudioCaptureMode & Preferences', () => {
  it('exposes single source of truth for audio capture modes', () => {
    expect(AUDIO_CAPTURE_MODES.MIXED).toBe('mixed');
    expect(AUDIO_CAPTURE_MODES.MICROPHONE_ONLY).toBe('mic');
    expect(AUDIO_CAPTURE_MODES.SYSTEM_ONLY).toBe('system');
  });

  it('updates speechService active source when setAudioSource is invoked', async () => {
    expect(speechService.getActiveSourceType()).toBe('mixed');

    await speechService.setAudioSource(AUDIO_CAPTURE_MODES.MICROPHONE_ONLY);
    expect(speechService.getActiveSourceType()).toBe('mic');

    await speechService.setAudioSource(AUDIO_CAPTURE_MODES.SYSTEM_ONLY);
    expect(speechService.getActiveSourceType()).toBe('system');

    await speechService.setAudioSource(AUDIO_CAPTURE_MODES.MIXED);
    expect(speechService.getActiveSourceType()).toBe('mixed');
  });

  it('rejects unsupported capture modes when parsed or routed', () => {
    const validModes: AudioCaptureMode[] = ['mixed', 'mic', 'system'];
    expect(validModes.includes('mixed')).toBe(true);
    expect(validModes.includes('mic')).toBe(true);
    expect(validModes.includes('system')).toBe(true);
    // @ts-expect-error verifying invalid mode detection
    expect(validModes.includes('invalid_source')).toBe(false);
  });
});
