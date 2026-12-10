// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { afterAll, expect, mock, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
const originalCore = { ...await import('@tauri-apps/api/core') };
const originalEvents = { ...await import('@tauri-apps/api/event') };
const originalSonner = { ...await import('sonner') };
const toasts: Array<{ type: 'info' | 'error'; message: string }> = [];
const toastInfo = mock((message: string) => toasts.push({ type: 'info', message }));
const toastError = mock((message: string) => toasts.push({ type: 'error', message }));
let backendFailure = false;
let failedListener: string | null = null;
afterAll(() => {
  mock.module('@tauri-apps/api/core', () => originalCore);
  mock.module('@tauri-apps/api/event', () => originalEvents);
  mock.module('sonner', () => originalSonner);
});
let backendActive = false;
const handlers = new Map<string, (event: { payload: any }) => void>();
mock.module('@tauri-apps/api/core', () => ({ invoke: async () => {
  if (backendFailure) throw new Error('backend unavailable');
  return {
    is_recording: backendActive, is_paused: false, is_active: backendActive,
    recording_duration: null, active_duration: null,
  };
} }));
mock.module('@tauri-apps/api/event', () => ({ listen: async (name: string, handler: any) => {
  if (failedListener === name) throw new Error(`listener unavailable: ${name}`);
  handlers.set(name, handler);
  return () => { handlers.delete(name); };
} }));
mock.module('sonner', () => ({ ...originalSonner, toast: { ...originalSonner.toast, info: toastInfo, error: toastError } }));
const { RecordingStateProvider, useRecordingState, RecordingStatus } = await import('../../src/contexts/RecordingStateContext');
for (const recovered of [false, true]) {
test(`admitted shutdown preserves later processing, recovered=${recovered}`, async () => {
  backendActive = recovered;
  let state: ReturnType<typeof useRecordingState>;
  function Status() { state = useRecordingState(); return <span>{state.status}</span>; }
  let view: ReturnType<typeof create>;
  try {
    await act(async () => { view = create(<RecordingStateProvider><Status /></RecordingStateProvider>); });
    if (!recovered) await act(async () => { handlers.get('recording-started')!({ payload: {} }); });
    const initialStatus = recovered ? RecordingStatus.IDLE : RecordingStatus.RECORDING;
    expect(state!.status).toBe(initialStatus);
    const progress = handlers.get('recording-shutdown-progress');
    expect(progress).toBeDefined();
    await act(async () => { progress!({ payload: { stage: 'processing_transcripts' } }); });
    expect(state!.status).toBe(initialStatus);
    await act(async () => { progress!({ payload: { stage: 'stopping_audio' } }); });
    expect(state!.isStopping).toBe(true);
    await act(async () => { progress!({ payload: { stage: 'stopping_audio' } }); });
    expect(state!.isStopping).toBe(true);
    await act(async () => { state!.setStatus(RecordingStatus.PROCESSING_TRANSCRIPTS); });
    await act(async () => { progress!({ payload: { stage: 'stopping_audio' } }); });
    expect(state!.status).toBe(RecordingStatus.PROCESSING_TRANSCRIPTS);
  } finally {
    await act(async () => { view!.unmount(); });
  }
  expect(handlers.has('recording-shutdown-progress')).toBe(false);
});
}

test('syncs lifecycle events, pause state, desktop notices, and gated microphone recovery alerts', async () => {
  backendActive = false;
  backendFailure = false;
  failedListener = null;
  toasts.length = 0;
  toastInfo.mockClear();
  toastError.mockClear();
  let state: ReturnType<typeof useRecordingState>;
  function Status() { state = useRecordingState(); return <span>{state.status}</span>; }
  let view: ReturnType<typeof create>;
  await act(async () => {
    view = create(<RecordingStateProvider><Status /></RecordingStateProvider>);
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });

  await act(async () => handlers.get('recording-starting')!({ payload: {} }));
  expect(state!.isStartingRecording).toBe(true);
  expect(state!.statusMessage).toBe('Starting recording...');
  await act(async () => handlers.get('recording-started')!({ payload: {} }));
  expect(state!.isActive).toBe(true);
  await act(async () => handlers.get('recording-starting')!({ payload: {} }));
  expect(state!.status).toBe(RecordingStatus.RECORDING);
  await act(async () => handlers.get('recording-paused')!({ payload: {} }));
  expect(state!.isPaused).toBe(true);
  expect(state!.isActive).toBe(false);
  await act(async () => handlers.get('recording-resumed')!({ payload: {} }));
  expect(state!.isPaused).toBe(false);
  expect(state!.isActive).toBe(true);

  await act(async () => handlers.get('recording-stopped')!({ payload: { message: 'stopped' } }));
  expect(state!.status).toBe(RecordingStatus.STOPPING);
  expect(state!.statusMessage).toBe('Stopping recording...');
  expect(state!.isRecording).toBe(false);
  await act(async () => state!.setStatus(RecordingStatus.SAVING, 'Saving notes...'));
  await act(async () => handlers.get('recording-stopped')!({ payload: { message: 'stopped again' } }));
  expect(state!.status).toBe(RecordingStatus.SAVING);
  expect(state!.statusMessage).toBe('Saving notes...');

  await act(async () => handlers.get('linux-audio-notice')!({ payload: { error: false, message: 'Linux audio ready' } }));
  await act(async () => handlers.get('linux-audio-notice')!({ payload: { error: true, message: 'Audio device unavailable' } }));
  expect(toasts).toContainEqual({ type: 'info', message: 'Linux audio ready' });
  expect(toasts).toContainEqual({ type: 'error', message: 'Audio device unavailable' });

  await act(async () => handlers.get('mic-device-switched')!({ payload: { device_name: 'mic-id', device_label: 'USB microphone' } }));
  expect(toasts.at(-1)?.message).toContain('Microphone switched to USB microphone');
  const beforeGatedAlerts = toastError.mock.calls.length;
  await act(async () => handlers.get('mic-swap-failed')!({ payload: { device_name: 'mic-id', device_label: 'USB microphone', error: 'device busy' } }));
  await act(async () => handlers.get('mic-recovery-exhausted')!({ payload: { device_name: 'mic-id', device_label: 'USB microphone' } }));
  expect(toastError.mock.calls).toHaveLength(beforeGatedAlerts);
  await act(async () => handlers.get('mic-unavailable')!({ payload: {} }));
  expect(toasts.at(-1)?.message).toContain('No microphone available');

  await act(async () => handlers.get('recording-started')!({ payload: {} }));
  await act(async () => handlers.get('mic-swap-failed')!({ payload: { device_name: 'mic-id', device_label: 'USB microphone', error: 'device busy' } }));
  await act(async () => handlers.get('mic-recovery-exhausted')!({ payload: { device_name: 'mic-id', device_label: 'USB microphone' } }));
  expect(toasts.some(({ message }) => message.includes('Microphone fallback failed'))).toBe(true);
  expect(toasts.some(({ message }) => message.includes('could not be recovered'))).toBe(true);

  await act(async () => view!.unmount());
  expect(handlers.size).toBe(0);
});

test('keeps the existing state when backend synchronization fails', async () => {
  backendFailure = true;
  failedListener = null;
  let state: ReturnType<typeof useRecordingState>;
  function Status() { state = useRecordingState(); return <span>{state.status}</span>; }
  let view: ReturnType<typeof create>;
  const originalError = console.error;
  console.error = () => {};
  try {
    await act(async () => {
      view = create(<RecordingStateProvider><Status /></RecordingStateProvider>);
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    });
    expect(state!.status).toBe(RecordingStatus.IDLE);
    await act(async () => view!.unmount());
  } finally {
    backendFailure = false;
    console.error = originalError;
  }
});
