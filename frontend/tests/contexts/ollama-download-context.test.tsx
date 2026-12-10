// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterAll, afterEach, expect, mock, test } from 'bun:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { Event as TauriEvent, UnlistenFn } from '@tauri-apps/api/event';

const originalEvent = await import('@tauri-apps/api/event');
const originalSonner = await import('sonner');

const eventListeners = new Map<string, (event: TauriEvent<unknown>) => void>();
const toastSuccess = mock(() => {});
const toastError = mock(() => {});
let failOnEvent: string | undefined;

const mockedListen = mock(async <T,>(
  name: string,
  callback: (event: TauriEvent<T>) => void,
): Promise<UnlistenFn> => {
  if (name === failOnEvent) throw new Error('listener registration failed');
  eventListeners.set(name, callback as (event: TauriEvent<unknown>) => void);
  return () => { eventListeners.delete(name); };
});

mock.module('@tauri-apps/api/event', () => ({ listen: mockedListen }));
mock.module('sonner', () => ({ toast: { success: toastSuccess, error: toastError } }));

const { OllamaDownloadProvider, useOllamaDownload } = await import('@/contexts/OllamaDownloadContext');
type DownloadContext = ReturnType<typeof useOllamaDownload>;
let observed: DownloadContext | undefined;
let renderer: ReactTestRenderer | undefined;

function Probe() {
  observed = useOllamaDownload();
  return null;
}

async function mountProvider() {
  await act(async () => {
    renderer = create(
      <OllamaDownloadProvider>
        <Probe />
      </OllamaDownloadProvider>,
    );
    await new Promise(resolve => setTimeout(resolve, 0));
  });
}

function emit(name: string, payload: unknown) {
  eventListeners.get(name)?.({ event: name, id: 1, payload });
}

afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = undefined;
  observed = undefined;
  failOnEvent = undefined;
  eventListeners.clear();
  toastSuccess.mockClear();
  toastError.mockClear();
  mockedListen.mockClear();
});

afterAll(() => {
  mock.module('@tauri-apps/api/event', () => originalEvent);
  mock.module('sonner', () => originalSonner);
});

test('provider tracks progress and clears state after success and error events', async () => {
  await mountProvider();
  expect(mockedListen).toHaveBeenCalledTimes(3);
  expect(observed?.isDownloading('qwen3.5:4b')).toBe(false);
  expect(observed?.getProgress('qwen3.5:4b')).toBeUndefined();

  await act(async () => {
    emit('ollama-model-download-progress', { modelName: 'qwen3.5:4b', progress: 40 });
    emit('ollama-model-download-progress', { modelName: 'qwen3.5:4b', progress: 65 });
  });
  expect(observed?.isDownloading('qwen3.5:4b')).toBe(true);
  expect(observed?.getProgress('qwen3.5:4b')).toBe(65);
  expect(observed?.downloadingModels.has('qwen3.5:4b')).toBe(true);

  await act(async () => {
    emit('ollama-model-download-complete', { modelName: 'qwen3.5:4b' });
  });
  expect(toastSuccess).toHaveBeenCalledWith('Model qwen3.5:4b downloaded!', {
    description: 'Model is now ready to use',
    duration: 4000,
  });
  expect(observed?.isDownloading('qwen3.5:4b')).toBe(false);
  expect(observed?.getProgress('qwen3.5:4b')).toBeUndefined();

  await act(async () => {
    emit('ollama-model-download-progress', { modelName: 'whisper-large', progress: 90 });
    emit('ollama-model-download-error', { modelName: 'whisper-large', error: 'disk full' });
  });
  expect(toastError).toHaveBeenCalledWith('Download failed: whisper-large', {
    description: 'disk full',
    duration: 6000,
  });
  expect(observed?.isDownloading('whisper-large')).toBe(false);
  expect(observed?.getProgress('whisper-large')).toBeUndefined();
});

test('provider cleanup removes listeners and setup failures remain contained', async () => {
  await mountProvider();
  expect(eventListeners.size).toBe(3);
  await act(async () => renderer!.unmount());
  renderer = undefined;
  expect(eventListeners.size).toBe(0);

  failOnEvent = 'ollama-model-download-complete';
  await mountProvider();
  expect(eventListeners.has('ollama-model-download-progress')).toBe(true);
  expect(eventListeners.has('ollama-model-download-complete')).toBe(false);
  await act(async () => renderer!.unmount());
  renderer = undefined;
  expect(eventListeners.size).toBe(0);
});

test('download hook reports use outside its provider', () => {
  expect(() => create(<Probe />)).toThrow(
    'useOllamaDownload must be used within an OllamaDownloadProvider',
  );
});
