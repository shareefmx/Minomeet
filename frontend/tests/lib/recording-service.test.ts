// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, expect, it, mock } from 'bun:test';
import type { RecordingState, RecordingStoppedPayload } from '../../src/services/recordingService';

type EventCallback = (event: { payload: unknown }) => void;
const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
const handlers = new Map<string, EventCallback>();
const removed: string[] = [];
let invokeError: unknown = null;

mock.module('@tauri-apps/api/core', () => ({
  invoke: async (command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args });
    if (invokeError) throw invokeError;
    if (command === 'is_recording') return true;
    if (command === 'get_recording_meeting_name') return 'Weekly review';
    if (command === 'get_recording_state') {
      return {
        is_recording: true,
        is_paused: false,
        is_active: true,
        recording_duration: 12,
        active_duration: 11,
      } satisfies RecordingState;
    }
    if (command === 'stop_recording') return 'stopped';
    return undefined;
  },
}));

mock.module('@tauri-apps/api/event', () => ({
  listen: async (name: string, callback: EventCallback) => {
    handlers.set(name, callback);
    return () => {
      removed.push(name);
      handlers.delete(name);
    };
  },
}));

const { RecordingService } = await import('../../src/services/recordingService');

describe('RecordingService native wrapper contract', () => {
  it('forwards lifecycle commands and propagates native failures', async () => {
    calls.length = 0;
    invokeError = null;
    const service = new RecordingService();

    expect(await service.isRecording()).toBe(true);
    expect(await service.getRecordingMeetingName()).toBe('Weekly review');
    expect(await service.getRecordingState()).toMatchObject({
      is_recording: true,
      active_duration: 11,
    });
    await service.startRecording();
    await service.startRecordingWithDevices('USB mic', null, 'Weekly review');
    expect(await service.stopRecording('recording.mp4')).toBe('stopped');
    await service.pauseRecording();
    await service.resumeRecording();

    expect(calls).toEqual([
      { command: 'is_recording', args: undefined },
      { command: 'get_recording_meeting_name', args: undefined },
      { command: 'get_recording_state', args: undefined },
      { command: 'start_recording', args: undefined },
      {
        command: 'start_recording_with_devices_and_meeting',
        args: { micDeviceName: 'USB mic', systemDeviceName: null, meetingName: 'Weekly review' },
      },
      { command: 'stop_recording', args: { args: { save_path: 'recording.mp4' } } },
      { command: 'pause_recording', args: undefined },
      { command: 'resume_recording', args: undefined },
    ]);

    invokeError = new Error('native start failed');
    await expect(service.startRecording()).rejects.toThrow('native start failed');
    await expect(service.startRecordingWithDevices(null, 'System Audio', 'Retry')).rejects.toThrow(
      'native start failed'
    );
    invokeError = null;
  });

  it('delivers recording event payloads and returns working unlisten callbacks', async () => {
    handlers.clear();
    removed.length = 0;
    const service = new RecordingService();
    const received: unknown[] = [];
    const noPayload = () => received.push('called');

    const unlisteners = await Promise.all([
      service.onRecordingStarted(noPayload),
      service.onRecordingStarting(noPayload),
      service.onRecordingPaused(noPayload),
      service.onRecordingResumed(noPayload),
      service.onSpeechDetected(noPayload),
      service.onMicUnavailable(noPayload),
      service.onRecordingStopped((payload: RecordingStoppedPayload) => received.push(payload)),
      service.onChunkDropWarning((warning) => received.push(warning)),
      service.onMicDeviceSwitched((payload) => received.push(payload)),
      service.onMicSwapFailed((payload) => received.push(payload)),
      service.onMicRecoveryExhausted((payload) => received.push(payload)),
    ]);

    const stopped = { message: 'Saved', folder_path: '/meetings/1', meeting_name: 'Weekly review' };
    const switched = { device_name: 'USB Mic', device_label: 'Desk mic' };
    const swapFailed = { error: 'Device busy', device_name: 'USB Mic' };
    const recoveryExhausted = { device_name: 'USB Mic', device_label: 'Desk mic' };
    handlers.get('recording-started')?.({ payload: null });
    handlers.get('recording-starting')?.({ payload: null });
    handlers.get('recording-paused')?.({ payload: null });
    handlers.get('recording-resumed')?.({ payload: null });
    handlers.get('speech-detected')?.({ payload: null });
    handlers.get('mic-unavailable')?.({ payload: null });
    handlers.get('recording-stopped')?.({ payload: stopped });
    handlers.get('chunk-drop-warning')?.({ payload: 'Audio backlog dropped one chunk' });
    handlers.get('mic-device-switched')?.({ payload: switched });
    handlers.get('mic-swap-failed')?.({ payload: swapFailed });
    handlers.get('mic-recovery-exhausted')?.({ payload: recoveryExhausted });

    expect(received).toEqual([
      'called', 'called', 'called', 'called', 'called', 'called', stopped,
      'Audio backlog dropped one chunk', switched, swapFailed, recoveryExhausted,
    ]);
    expect(handlers.size).toBe(11);

    unlisteners.forEach((unlisten) => unlisten());
    expect(removed).toHaveLength(11);
    expect(handlers.size).toBe(0);
  });
});
