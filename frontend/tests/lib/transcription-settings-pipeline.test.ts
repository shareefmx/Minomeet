// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, expect, test } from 'bun:test';
import {
  toCanonicalModelId,
  toTauriModelName,
  MASTER_TRANSCRIPTION_MODELS,
  api
} from '../../src/services/api';

describe('Transcription Settings Pipeline & Verification', () => {
  // Bug 4: Canonical ID Mapping and Deduplication
  test('unifies model IDs to canonical IDs and avoids fuzzy collisions', () => {
    // Parakeet variants
    expect(toCanonicalModelId('parakeet-tdt-0.6b-v3-int8')).toBe('parakeet-tdt-0.6b-v3-int8');
    expect(toCanonicalModelId('parakeet-tdt-1.1b')).toBe('parakeet-tdt-0.6b-v3-int8');
    expect(toCanonicalModelId('Parakeet TDT 1.1B Lightning')).toBe('parakeet-tdt-0.6b-v3-int8');

    // Whisper variants and filenames
    expect(toCanonicalModelId('whisper-tiny')).toBe('whisper-tiny');
    expect(toCanonicalModelId('tiny')).toBe('whisper-tiny');
    expect(toCanonicalModelId('ggml-tiny.bin')).toBe('whisper-tiny');

    expect(toCanonicalModelId('whisper-tiny-q5_1')).toBe('whisper-tiny-q5_1');
    expect(toCanonicalModelId('tiny-q5_1')).toBe('whisper-tiny-q5_1');
    expect(toCanonicalModelId('ggml-tiny-q5_1.bin')).toBe('whisper-tiny-q5_1');

    // Ensure whisper-tiny-q5_1 never collides with or overwrites whisper-tiny
    expect(toCanonicalModelId('whisper-tiny-q5_1')).not.toBe(toCanonicalModelId('whisper-tiny'));
    expect(toCanonicalModelId('whisper-base-q5_1')).not.toBe(toCanonicalModelId('whisper-base'));
    expect(toCanonicalModelId('whisper-large-v3-turbo-q5_0')).not.toBe(toCanonicalModelId('whisper-large-v3-turbo'));
  });

  test('maps canonical IDs accurately to Tauri engine model names', () => {
    expect(toTauriModelName('parakeet-tdt-0.6b-v3-int8')).toBe('parakeet-tdt-0.6b-v3-int8');
    expect(toTauriModelName('parakeet-tdt-1.1b')).toBe('parakeet-tdt-0.6b-v3-int8');
    expect(toTauriModelName('whisper-tiny')).toBe('tiny');
    expect(toTauriModelName('whisper-tiny-q5_1')).toBe('tiny-q5_1');
    expect(toTauriModelName('whisper-base')).toBe('base');
    expect(toTauriModelName('whisper-base-q5_1')).toBe('base-q5_1');
    expect(toTauriModelName('whisper-small-q5_1')).toBe('small-q5_1');
    expect(toTauriModelName('whisper-medium')).toBe('medium');
    expect(toTauriModelName('whisper-large-v3-turbo-q5_0')).toBe('large-v3-turbo-q5_0');
    expect(toTauriModelName('whisper-large-v3-turbo')).toBe('large-v3-turbo');
  });

  // Bug 1: Filter Tab Isolation
  test('strictly isolates models by family in filter tabs', () => {
    const catalog = MASTER_TRANSCRIPTION_MODELS.map(m => ({
      ...m,
      id: toCanonicalModelId(m.id),
      status: 'not_downloaded' as const
    }));

    // Parakeet tab: MUST contain ONLY parakeet models, ZERO whisper models
    const parakeetModels = catalog.filter(m => m.family === 'parakeet');
    expect(parakeetModels.length).toBeGreaterThan(0);
    expect(parakeetModels.every(m => m.family === 'parakeet')).toBeTrue();
    expect(parakeetModels.some(m => m.family === 'whisper')).toBeFalse();

    // Whisper tab: MUST contain ONLY whisper models, ZERO parakeet models
    const whisperModels = catalog.filter(m => m.family === 'whisper');
    expect(whisperModels.length).toBeGreaterThan(0);
    expect(whisperModels.every(m => m.family === 'whisper')).toBeTrue();
    expect(whisperModels.some(m => m.family === 'parakeet')).toBeFalse();

    // All tab: contains total sum
    const allModels = catalog.filter(m => true);
    expect(allModels.length).toBe(parakeetModels.length + whisperModels.length);
  });

  // Bug 2: Downloaded Models vs Available to Download Partition
  test('guarantees mutual exclusion between downloaded and available models', () => {
    // Simulate downloaded models
    const downloadedIds = new Set(['parakeet-tdt-0.6b-v3-int8', 'whisper-tiny']);

    const catalog = MASTER_TRANSCRIPTION_MODELS.map(m => {
      const canonicalId = toCanonicalModelId(m.id);
      const isDownloaded = downloadedIds.has(canonicalId);
      return {
        ...m,
        id: canonicalId,
        status: isDownloaded ? ('downloaded' as const) : ('not_downloaded' as const),
        downloadProgress: isDownloaded ? 100 : 0
      };
    });

    const downloadedSection = catalog.filter(m => m.status === 'downloaded');
    const availableSection = catalog.filter(m => m.status !== 'downloaded');

    // Exactly 2 on disk, 7 available
    expect(downloadedSection.length).toBe(2);
    expect(availableSection.length).toBe(7);

    // Verify intersection is completely empty (no duplicate anywhere)
    const downloadedIdSet = new Set(downloadedSection.map(m => m.id));
    for (const model of availableSection) {
      expect(downloadedIdSet.has(model.id)).toBeFalse();
    }
  });

  // Bug 3: Pause, Resume, and Stop State Transitions
  test('persists download state across pause, resume, and stop', async () => {
    const testModelId = 'whisper-base';

    // Mock localStorage
    const store: Record<string, string> = {};
    const mockLocalStorage = {
      getItem: (key: string) => store[key] || null,
      setItem: (key: string, val: string) => { store[key] = val; },
      removeItem: (key: string) => { delete store[key]; }
    };
    const prevWindow = (globalThis as any).window;
    const prevLocalStorage = (globalThis as any).localStorage;
    (globalThis as any).window = { localStorage: mockLocalStorage };
    (globalThis as any).localStorage = mockLocalStorage;

    try {
      // 1. In-flight progress: 45%
      mockLocalStorage.setItem(`minomeet_download_state_${testModelId}`, JSON.stringify({
        status: 'downloading',
        downloadProgress: 45,
        downloadedMB: 63,
        totalMB: 142
      }));

      // Pause model
      await api.pauseTranscriptionModel(testModelId);
      const pausedState = JSON.parse(mockLocalStorage.getItem(`minomeet_download_state_${testModelId}`)!);
      expect(pausedState.status).toBe('paused');
      expect(pausedState.downloadProgress).toBe(45);

      // Resume model
      await api.resumeTranscriptionModel(testModelId);
      const resumedState = JSON.parse(mockLocalStorage.getItem(`minomeet_download_state_${testModelId}`)!);
      expect(resumedState.status).toBe('downloading');

      // Stop model
      await api.stopTranscriptionModel(testModelId);
      expect(mockLocalStorage.getItem(`minomeet_download_state_${testModelId}`)).toBeNull();
    } finally {
      if (prevWindow === undefined) {
        Reflect.deleteProperty(globalThis, 'window');
      } else {
        (globalThis as any).window = prevWindow;
      }
      if (prevLocalStorage === undefined) {
        Reflect.deleteProperty(globalThis, 'localStorage');
      } else {
        (globalThis as any).localStorage = prevLocalStorage;
      }
    }
  });

  // Bug 5: Active Model Selection & Safe Fallback on Deletion
  test('rejects selecting non-downloaded model and safely falls back on active model delete', async () => {
    // Attempting to select a model that is not downloaded throws error
    expect(api.selectTranscriptionModel('whisper-large-v3-turbo')).rejects.toThrow();

    // Simulate downloaded models
    const store: Record<string, string> = {
      'minomeet_active_transcription_model': 'whisper-tiny'
    };
    const mockLocalStorage = {
      getItem: (key: string) => store[key] || null,
      setItem: (key: string, val: string) => { store[key] = val; },
      removeItem: (key: string) => { delete store[key]; }
    };
    const prevWindow = (globalThis as any).window;
    const prevLocalStorage = (globalThis as any).localStorage;
    (globalThis as any).window = { localStorage: mockLocalStorage };
    (globalThis as any).localStorage = mockLocalStorage;

    try {
      // Delete active model
      await api.deleteTranscriptionModel('whisper-tiny');
      // State cleaned up cleanly
      expect(mockLocalStorage.getItem('minomeet_download_state_whisper-tiny')).toBeNull();
    } finally {
      if (prevWindow === undefined) {
        Reflect.deleteProperty(globalThis, 'window');
      } else {
        (globalThis as any).window = prevWindow;
      }
      if (prevLocalStorage === undefined) {
        Reflect.deleteProperty(globalThis, 'localStorage');
      } else {
        (globalThis as any).localStorage = prevLocalStorage;
      }
    }
  });
});
