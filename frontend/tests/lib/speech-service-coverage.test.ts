// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import type { TranscriptLine } from '../../src/types/meeting';

const originalCore = { ...await import('@tauri-apps/api/core') };
const originalEvents = { ...await import('@tauri-apps/api/event') };
type EventCallback = (event: { payload: unknown }) => void;
const listeners = new Map<string, EventCallback>();
const invoked: Array<{ command: string; args?: Record<string, unknown> }> = [];
let invokeImpl: (command: string, args?: Record<string, unknown>) => Promise<unknown> = async () => undefined;
let unlistenCalls = 0;

mock.module('@tauri-apps/api/core', () => ({
  ...originalCore,
  invoke: async (command: string, args?: Record<string, unknown>) => {
    invoked.push({ command, args });
    return invokeImpl(command, args);
  },
}));
mock.module('@tauri-apps/api/event', () => ({
  ...originalEvents,
  listen: async (name: string, callback: EventCallback) => {
    listeners.set(name, callback);
    return () => {
      unlistenCalls += 1;
      listeners.delete(name);
    };
  },
}));

const { SpeechCaptureService } = await import('../../src/services/speech');

const globalKeys = ['window', 'navigator', 'MediaRecorder', 'requestAnimationFrame', 'cancelAnimationFrame'] as const;
const originalDescriptors = new Map(globalKeys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
let scheduledFrame: FrameRequestCallback | undefined;
let nextFrame = 1;
const cancelledFrames: number[] = [];

function setWindow(value: Record<string, unknown>) {
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value });
}

function setNavigator(value: Record<string, unknown>) {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, writable: true, value });
}

function emit(name: string, payload: unknown) {
  listeners.get(name)?.({ payload });
}

function mediaStream(trackStops: Array<() => void>, audioCount = 1) {
  const tracks = trackStops.map((stop) => ({ stop }));
  return {
    getTracks: () => tracks,
    getAudioTracks: () => tracks.slice(0, audioCount),
  };
}

beforeEach(() => {
  listeners.clear();
  invoked.length = 0;
  invokeImpl = async () => undefined;
  unlistenCalls = 0;
  scheduledFrame = undefined;
  nextFrame = 1;
  cancelledFrames.length = 0;
});

afterEach(() => {
  for (const key of globalKeys) {
    const descriptor = originalDescriptors.get(key);
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

afterAll(() => {
  mock.module('@tauri-apps/api/core', () => originalCore);
  mock.module('@tauri-apps/api/event', () => originalEvents);
});

describe('SpeechCaptureService native pipeline', () => {
  it('routes native segment events, pause state, levels, and session cleanup', async () => {
    setWindow({ __TAURI_INTERNALS__: {}, AudioContext: undefined });
    const service = new SpeechCaptureService();
    const lines: Array<{ line: TranscriptLine; meta?: { replaced?: boolean } }> = [];
    const interim: Array<{ text: string; meta?: Record<string, unknown> }> = [];
    const levels: number[] = [];

    const result = await service.startCapture(
      (line, meta) => lines.push({ line, meta }),
      'mixed',
      (level) => levels.push(level),
      (text, meta) => interim.push({ text, meta }),
      { sourceType: 'system', deviceId: 'mic-2', systemDeviceId: 'default' },
    );
    expect(result).toEqual({ success: true, hasSystemAudio: true });
    expect(service.getActiveSourceType()).toBe('system');
    expect(service.getHasSystemAudio()).toBe(true);
    expect(invoked.at(-1)).toEqual({
      command: 'start_recording_with_devices_and_meeting',
      args: { micDeviceName: 'mic-2', systemDeviceName: null, meetingName: null, captureMode: 'system' },
    });

    emit('segment-open', { segment_id: 'seg-8', sequence_id: 8, start_ms: 65_000, speaker_tag: null });
    emit('segment-partial', {
      text: ' partial words ', sequence_id: 9, revision: 1, audio_start_time: 32.5,
      close_reason: null, replaced: null, merged_from_segment_id: null,
    });
    emit('segment-partial', { text: '   ', sequence_id: 10 });
    emit('segment-final', {
      text: '  final words ', segment_id: 'seg-final', sequence_id: 11, start_ms: 79_000,
      end_ms: 83_000, replaced: true, merged_from_segment_id: null,
    });
    emit('transcript-update', { text: 'compat preview', sequence_id: 12, is_partial: true, start_ms: 90_000, close_reason: null });
    emit('transcript-update', { text: 'compat final', sequence_id: 13, audio_start_time: 91.25, close_reason: 'silence', replaced: null });
    emit('audio-levels', { mic_level: 0.23, system_level: 0.61 });
    emit('audio-levels', { mic_level: 1.4, system_level: 0 });

    expect(interim[0]).toEqual({
      text: '...', meta: { segmentId: 'seg-8', sequenceId: 8, time: '01:05', opened: true },
    });
    expect(interim.some(({ text }) => text === 'partial words')).toBe(true);
    expect(interim.some(({ text }) => text === 'compat preview')).toBe(true);
    expect(interim.some(({ text }) => text === '')).toBe(true);
    expect(lines.map(({ line }) => [line.id, line.time, line.text, line.startMs, line.endMs])).toEqual([
      ['seg-final', '01:19', 'final words', 79_000, 83_000],
      ['seg_13', '01:31', 'compat final', 91_250, 91_250],
    ]);
    expect(lines[0].meta).toEqual({ replaced: true });
    expect(levels).toEqual([61, 100]);

    await service.pauseCapture();
    expect(service.getIsPaused()).toBe(true);
    await service.resumeCapture();
    expect(service.getIsPaused()).toBe(false);
    expect(invoked.map(({ command }) => command)).toContain('pause_recording');
    expect(invoked.map(({ command }) => command)).toContain('resume_recording');

    await service.stopCapture();
    expect(listeners.has('segment-final')).toBe(false);
    expect(listeners.has('transcript-update')).toBe(false);
    expect(invoked.map(({ command }) => command)).toContain('stop_recording');
    expect(unlistenCalls).toBeGreaterThanOrEqual(6);
  });

  it('cleans up native listeners and reports string errors when startup fails', async () => {
    setWindow({ __TAURI__: {} });
    invokeImpl = async (command) => {
      if (command === 'start_recording') throw 'already active';
      return undefined;
    };
    const service = new SpeechCaptureService();
    await expect(service.startCapture(() => {}, 'mic')).rejects.toThrow('already active');
    expect(listeners.has('segment-open')).toBe(false);
    expect(listeners.has('segment-partial')).toBe(false);
    expect(listeners.has('segment-final')).toBe(false);
    expect(listeners.has('transcript-update')).toBe(false);
  });

  it('updates the selected source even if the native switch command fails', async () => {
    setWindow({ __TAURI_INTERNALS__: {} });
    invokeImpl = async () => { throw new Error('switch failed'); };
    const service = new SpeechCaptureService();
    await service.setAudioSource('mic');
    expect(service.getActiveSourceType()).toBe('mic');
    expect(invoked).toEqual([{ command: 'switch_audio_source', args: { mode: 'mic' } }]);
  });
});

describe('SpeechCaptureService browser fallback', () => {
  it('records mic audio, reports speech and levels, routes tracks, and releases audio resources', async () => {
    setWindow({});
    const micStop = mock(() => {});
    const displayStop = mock(() => {});
    const micTrack = { stop: micStop, enabled: true };
    const micStream = {
      getTracks: () => [micTrack],
      getAudioTracks: () => [micTrack],
    };
    const displayWithAudio = mediaStream([displayStop], 1);
    const displayWithoutAudioStop = mock(() => {});
    const displayWithoutAudio = mediaStream([displayWithoutAudioStop], 0);
    const getDisplayMedia = mock()
      .mockResolvedValueOnce(displayWithAudio)
      .mockResolvedValueOnce(displayWithoutAudio);
    const getUserMedia = mock(async () => micStream);
    setNavigator({ mediaDevices: { getUserMedia, getDisplayMedia } });

    const recorders: FakeMediaRecorder[] = [];
    class FakeMediaRecorder {
      static isTypeSupported() { return false; }
      state = 'inactive';
      ondataavailable: ((event: { data: Blob }) => void) | null = null;
      constructor(_stream: unknown, public options: { mimeType: string }) { recorders.push(this); }
      start() { this.state = 'recording'; }
      stop() { this.state = 'inactive'; }
      pause() { this.state = 'paused'; }
      resume() { this.state = 'recording'; }
    }
    Object.defineProperty(globalThis, 'MediaRecorder', { configurable: true, writable: true, value: FakeMediaRecorder });

    const recognitions: FakeRecognition[] = [];
    class FakeRecognition {
      continuous = false;
      interimResults = false;
      lang = '';
      onresult: ((event: { resultIndex: number; results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null = null;
      constructor() { recognitions.push(this); }
      start() {}
      stop() {}
    }

    let contextClosed = 0;
    const context = {
      state: 'running',
      createAnalyser: () => ({
        fftSize: 0,
        frequencyBinCount: 4,
        getByteFrequencyData: (target: Uint8Array) => target.set([32, 64, 128, 255]),
      }),
      createMediaStreamSource: () => ({ connect: mock(() => {}) }),
      close: () => { contextClosed += 1; return Promise.resolve(); },
    };
    setWindow({ AudioContext: class { constructor() { return context; } }, SpeechRecognition: FakeRecognition });
    Object.defineProperty(globalThis, 'requestAnimationFrame', {
      configurable: true,
      value: (callback: FrameRequestCallback) => { scheduledFrame = callback; return nextFrame++; },
    });
    Object.defineProperty(globalThis, 'cancelAnimationFrame', {
      configurable: true,
      value: (frame: number) => { cancelledFrames.push(frame); },
    });

    const service = new SpeechCaptureService();
    const lines: TranscriptLine[] = [];
    const interim: string[] = [];
    const levels: number[] = [];
    const result = await service.startCapture((line) => lines.push(line), 'mic', (level) => levels.push(level), (text) => interim.push(text), {
      deviceId: 'mic-exact', noiseSuppression: false, echoCancellation: false,
      autoGainControl: false, sampleRate: 48_000,
    });
    expect(result).toEqual({ success: true, hasSystemAudio: false });
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: {
        deviceId: { exact: 'mic-exact' }, noiseSuppression: false,
        echoCancellation: false, autoGainControl: false, sampleRate: 48_000,
      },
      video: false,
    });
    const recorder = recorders[0];
    const recognition = recognitions[0];
    expect(recorder?.options.mimeType).toBe('audio/webm');
    expect(recorder?.state).toBe('recording');
    expect(recognition).toBeDefined();
    expect(scheduledFrame).toBeDefined();
    scheduledFrame?.(0);
    expect(levels).toEqual([94]);

    const finalResult = Object.assign({ 0: { transcript: '  recognized sentence  ' } }, { isFinal: true, length: 1 });
    const interimResult = Object.assign({ 0: { transcript: 'more words' } }, { isFinal: false, length: 1 });
    recognition!.onresult!({ resultIndex: 0, results: [finalResult, interimResult] });
    expect(lines[0].text).toBe('recognized sentence');
    expect(interim).toEqual(['more words']);

    recorder!.ondataavailable?.({ data: new Blob(['recorded bytes']) });
    await service.pauseCapture();
    expect(recorder?.state).toBe('paused');
    await service.resumeCapture();
    expect(recorder?.state).toBe('recording');
    await service.setAudioSource('system');
    expect(micTrack.enabled).toBe(false);
    await service.setAudioSource('mixed');
    expect(micTrack.enabled).toBe(true);

    expect(await service.attachSystemAudioTab()).toBe(true);
    expect(service.getHasSystemAudio()).toBe(true);
    expect(await service.attachSystemAudioTab()).toBe(false);
    expect(displayStop).toHaveBeenCalledTimes(1);
    expect(displayWithoutAudioStop).toHaveBeenCalledTimes(1);

    const blob = await service.stopCapture();
    expect(await blob?.text()).toBe('recorded bytes');
    expect(micStop).toHaveBeenCalledTimes(1);
    expect(contextClosed).toBe(1);
    expect(cancelledFrames).toEqual([2]);
  });

  it('handles unavailable browser capture, permission errors, and missing display audio', async () => {
    setWindow({});
    setNavigator({ mediaDevices: {} });
    const noDisplayService = new SpeechCaptureService();
    expect(await noDisplayService.attachSystemAudioTab()).toBe(false);

    setNavigator({ mediaDevices: { getUserMedia: async () => { throw new Error('permission denied'); } } });
    const service = new SpeechCaptureService();
    await expect(service.startCapture(() => {}, 'mic')).rejects.toThrow('Microphone permission or hardware error: permission denied');

    setNavigator({ mediaDevices: { getDisplayMedia: async () => { throw new Error('user cancelled'); } } });
    expect(await service.attachSystemAudioTab()).toBe(false);
  });

  it('supports browser recording without SpeechRecognition or AudioContext', async () => {
    setWindow({});
    const stop = mock(() => {});
    setNavigator({ mediaDevices: { getUserMedia: async () => mediaStream([stop]) } });
    Object.defineProperty(globalThis, 'MediaRecorder', {
      configurable: true,
      value: class {
        static isTypeSupported() { return true; }
        state = 'inactive';
        ondataavailable: ((event: { data: Blob }) => void) | null = null;
        constructor(_stream: unknown, public options: { mimeType: string }) {}
        start() { this.state = 'recording'; }
        stop() { this.state = 'inactive'; }
      },
    });
    const service = new SpeechCaptureService();
    expect(await service.startCapture(() => {}, 'mixed')).toEqual({ success: true, hasSystemAudio: false });
    await service.stopCapture();
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
