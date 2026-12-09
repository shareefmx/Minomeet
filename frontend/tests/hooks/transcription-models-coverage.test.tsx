// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { RawModelInfo } from '../../src/hooks/useTranscriptionModels';

const originalCore = { ...(await import('@tauri-apps/api/core')) };
const replies = new Map<string, RawModelInfo[]>();
const failures = new Set<string>();
const invoke = mock(async (command: string) => {
  if (failures.has(command)) throw new Error(`${command} failed`);
  return replies.get(command) ?? [];
});
mock.module('@tauri-apps/api/core', () => ({ ...originalCore, invoke }));
const { useTranscriptionModels } = await import('../../src/hooks/useTranscriptionModels');

let state!: ReturnType<typeof useTranscriptionModels>;
let renderer: ReactTestRenderer | undefined;
const originalConsoleError = console.error;
function View({ config }: { config?: { provider?: string; model?: string } }) {
  state = useTranscriptionModels(config);
  return <output>{state.selectedModelKey}:{state.availableModels.map(model => model.name).join(',')}</output>;
}

async function mount(config?: { provider?: string; model?: string }) {
  await act(async () => { renderer = create(<View config={config} />); });
}

function models() {
  replies.set('whisper_get_available_models', [
    { name: 'tiny', size_mb: 75, status: 'Available' },
    { name: 'small', size_mb: 466, status: { Downloading: { progress: 50 } } },
  ]);
  replies.set('parakeet_get_available_models', [
    { name: 'parakeet-v3', size_mb: 600, status: 'Available' },
    { name: 'parakeet-missing', size_mb: 500, status: 'Missing' },
  ]);
}

beforeEach(() => {
  replies.clear();
  failures.clear();
  invoke.mockClear();
  console.error = () => undefined;
});
afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = undefined;
  console.error = originalConsoleError;
});
afterAll(() => mock.module('@tauri-apps/api/core', () => originalCore));

describe('useTranscriptionModels', () => {
  it('filters unavailable models, maps display labels, and selects the configured Whisper model', async () => {
    models();
    await mount({ provider: 'localWhisper', model: 'tiny' });
    await act(async () => state.fetchModels());
    expect(state.loadingModels).toBe(false);
    expect(state.availableModels).toEqual([
      { provider: 'whisper', name: 'tiny', displayName: '🏠 Whisper: tiny', size_mb: 75 },
      { provider: 'parakeet', name: 'parakeet-v3', displayName: '⚡ Parakeet: parakeet-v3', size_mb: 600 },
    ]);
    expect(state.selectedModelKey).toBe('whisper:tiny');
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('matches Parakeet config and falls back to the first available model for an unknown selection', async () => {
    models();
    await mount({ provider: 'parakeet', model: 'parakeet-v3' });
    await act(async () => state.fetchModels());
    expect(state.selectedModelKey).toBe('parakeet:parakeet-v3');
    await act(async () => renderer!.update(<View config={{ provider: 'whisper', model: 'missing' }} />));
    await act(async () => state.fetchModels());
    expect(state.selectedModelKey).toBe('whisper:tiny');
    await act(async () => renderer!.update(<View />));
    await act(async () => state.fetchModels());
    expect(state.selectedModelKey).toBe('whisper:tiny');
  });

  it('preserves a manual choice until resetSelection is called', async () => {
    models();
    await mount({ provider: 'localWhisper', model: 'tiny' });
    act(() => state.setSelectedModelKey('parakeet:manual-choice'));
    await act(async () => state.fetchModels());
    expect(state.selectedModelKey).toBe('parakeet:manual-choice');
    act(() => state.resetSelection());
    await act(async () => state.fetchModels());
    expect(state.selectedModelKey).toBe('whisper:tiny');
  });

  it('continues when either provider fails and clears loading when both fail', async () => {
    models();
    failures.add('whisper_get_available_models');
    await mount({ provider: 'parakeet', model: 'parakeet-v3' });
    await act(async () => state.fetchModels());
    expect(state.availableModels.map(model => model.name)).toEqual(['parakeet-v3']);
    expect(state.selectedModelKey).toBe('parakeet:parakeet-v3');

    failures.add('parakeet_get_available_models');
    await act(async () => state.fetchModels());
    expect(state.availableModels).toEqual([]);
    expect(state.loadingModels).toBe(false);
    expect(state.selectedModelKey).toBe('parakeet:parakeet-v3');
  });
});
