// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { afterAll, afterEach, describe, expect, it, mock } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const originalCore = { ...(await import('@tauri-apps/api/core')) };
const originalEvents = { ...(await import('@tauri-apps/api/event')) };

let invokeImpl: (cmd: string, args?: any) => Promise<any> = async () => undefined;
const listenMock = mock(async () => async () => {});

mock.module('@tauri-apps/api/core', () => ({
  ...originalCore,
  invoke: (cmd: string, args?: any) => invokeImpl(cmd, args),
}));

mock.module('@tauri-apps/api/event', () => ({
  ...originalEvents,
  listen: listenMock,
}));

const { SpeechCaptureService } = await import('../../src/services/speech');

let prevTauriInternals: any;
let prevTauri: any;
let prevNavigator: any;
let prevMediaRecorder: any;
let hadWindow = false;

function snapshotGlobals() {
  hadWindow = 'window' in globalThis && (globalThis as any).window !== undefined;
  const win = ((globalThis as any).window ??= {});
  prevTauriInternals = win.__TAURI_INTERNALS__;
  prevTauri = win.__TAURI__;
  prevNavigator = (globalThis as any).navigator;
  prevMediaRecorder = (globalThis as any).MediaRecorder;
}

function setTauriWindow(enabled: boolean) {
  snapshotGlobals();
  const win = (globalThis as any).window;
  if (enabled) {
    win.__TAURI_INTERNALS__ = {
      invoke: (cmd: string, args?: any) => invokeImpl(cmd, args),
      transformCallback: () => 1,
    };
    win.__TAURI__ = {};
  } else {
    delete win.__TAURI_INTERNALS__;
    delete win.__TAURI__;
  }
}

afterEach(() => {
  invokeImpl = async () => undefined;
  const win = (globalThis as any).window;
  if (win) {
    if (prevTauriInternals === undefined) delete win.__TAURI_INTERNALS__;
    else win.__TAURI_INTERNALS__ = prevTauriInternals;
    if (prevTauri === undefined) delete win.__TAURI__;
    else win.__TAURI__ = prevTauri;
  }
  if (!hadWindow) {
    delete (globalThis as any).window;
  }
  (globalThis as any).navigator = prevNavigator;
  (globalThis as any).MediaRecorder = prevMediaRecorder;
});

afterAll(() => {
  mock.module('@tauri-apps/api/core', () => originalCore);
  mock.module('@tauri-apps/api/event', () => originalEvents);
});

describe('Microphone & audio capture cleanup', () => {
  it('never falls back to navigator.mediaDevices.getUserMedia inside Tauri when native start throws', async () => {
    setTauriWindow(true);
    const getUserMediaMock = mock(async () => {
      throw new Error('should not be called');
    });
    (globalThis as any).navigator = {
      mediaDevices: {
        getUserMedia: getUserMediaMock,
      },
    };
    invokeImpl = async (cmd: string) => {
      if (cmd.startsWith('start_recording')) {
        throw new Error('Recording already in progress');
      }
      return undefined;
    };

    const service = new SpeechCaptureService();
    await expect(
      service.startCapture(() => {}, 'mic')
    ).rejects.toThrow('Recording already in progress');
    expect(getUserMediaMock).not.toHaveBeenCalled();
  });

  it('stops tracks immediately if stopCapture is called while getUserMedia is pending', async () => {
    setTauriWindow(false);
    const stopTrack = mock(() => {});
    let resolveMedia!: (stream: any) => void;
    const pendingStream = new Promise((resolve) => {
      resolveMedia = resolve;
    });
    (globalThis as any).navigator = {
      mediaDevices: {
        getUserMedia: mock(() => pendingStream),
      },
    };
    (globalThis as any).MediaRecorder = class {
      state = 'inactive';
      ondataavailable: any = null;
      start() {}
      stop() {}
    };

    const service = new SpeechCaptureService();
    const startPromise = service.startCapture(() => {}, 'mic');
    await service.stopCapture();

    resolveMedia({
      getTracks: () => [{ stop: stopTrack }],
      getAudioTracks: () => [{ stop: stopTrack }],
    });

    const result = await startPromise;
    expect(result.success).toBe(false);
    expect(stopTrack).toHaveBeenCalledTimes(1);
  });

  it('stops display audio tracks acquired via attachSystemAudioTab on stopCapture', async () => {
    setTauriWindow(false);
    const stopDisplayTrack = mock(() => {});
    (globalThis as any).navigator = {
      mediaDevices: {
        getDisplayMedia: mock(async () => ({
          getTracks: () => [{ stop: stopDisplayTrack }],
          getAudioTracks: () => [{ stop: stopDisplayTrack }],
        })),
      },
    };

    const service = new SpeechCaptureService();
    const attached = await service.attachSystemAudioTab();
    expect(attached).toBe(true);

    await service.stopCapture();
    expect(stopDisplayTrack).toHaveBeenCalledTimes(1);
  });

  it('MeetingContext cancelRecording awaits speechService.stopCapture()', () => {
    const meetingContext = readFileSync(
      resolve(__dirname, '../../src/context/MeetingContext.tsx'),
      'utf8'
    );
    expect(meetingContext).toContain('await speechService.stopCapture()');
  });
});
