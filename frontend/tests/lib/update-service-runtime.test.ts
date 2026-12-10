// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import type { Update } from '@tauri-apps/plugin-updater';

const originalUpdater = { ...await import('@tauri-apps/plugin-updater') };
const originalApp = { ...await import('@tauri-apps/api/app') };
let version = '0.1.30';
let availableUpdate: unknown = null;
let checkFailure: Error | null = null;
const checkMock = mock(async () => {
  if (checkFailure) throw checkFailure;
  return availableUpdate;
});
const getVersionMock = mock(async () => version);
mock.module('@tauri-apps/plugin-updater', () => ({ ...originalUpdater, check: checkMock }));
mock.module('@tauri-apps/api/app', () => ({ ...originalApp, getVersion: getVersionMock }));

const {
  UpdateService,
  classifyUpdateError,
  detectClientPlatform,
  getManualUpgradeGuidance,
} = await import('../../src/services/updateService');

const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

function setNavigator(userAgent: string, platform = '') {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { userAgent, platform },
  });
}

beforeEach(() => {
  version = '0.1.30';
  availableUpdate = null;
  checkFailure = null;
  checkMock.mockClear();
  getVersionMock.mockClear();
});

afterEach(() => {
  if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
  else Reflect.deleteProperty(globalThis, 'navigator');
});

afterAll(() => {
  mock.module('@tauri-apps/plugin-updater', () => originalUpdater);
  mock.module('@tauri-apps/api/app', () => originalApp);
});

describe('updater runtime contracts', () => {
  it('checks available and absent signed releases and honors the recent-check interval', async () => {
    const service = new UpdateService();
    availableUpdate = { available: true, version: '0.1.31', date: '2026-12-09', body: 'Bug fixes' };
    await expect(service.checkForUpdates()).resolves.toEqual({
      available: true,
      currentVersion: '0.1.30',
      version: '0.1.31',
      date: '2026-12-09',
      body: 'Bug fixes',
    });
    expect(service.wasCheckedRecently()).toBe(true);
    availableUpdate = null;
    await expect(service.checkForUpdates()).resolves.toEqual({ available: false, currentVersion: '0.1.30' });
    expect(checkMock).toHaveBeenCalledTimes(1);
    expect(await service.getCurrentVersion()).toBe('0.1.30');

    await service.checkForUpdates(true);
    expect(checkMock).toHaveBeenCalledTimes(2);
  });

  it('clears the in-flight guard after failure and prevents overlapping checks', async () => {
    const service = new UpdateService();
    const originalError = console.error;
    console.error = () => {};
    try {
      checkFailure = new Error('release endpoint offline');
      await expect(service.checkForUpdates()).rejects.toThrow('release endpoint offline');
      checkFailure = null;
      await expect(service.checkForUpdates(true)).resolves.toMatchObject({ available: false });

      let resolveCheck!: (value: null) => void;
      availableUpdate = new Promise<null>((resolve) => { resolveCheck = resolve; });
      const inFlight = service.checkForUpdates(true);
      await Promise.resolve();
      await expect(service.checkForUpdates(true)).rejects.toThrow('already in progress');
      resolveCheck(null);
      await expect(inFlight).resolves.toMatchObject({ available: false });
    } finally {
      console.error = originalError;
    }
  });

  it('detects common desktop platforms and provides safe fallback guidance', () => {
    setNavigator('Mozilla Windows NT', 'Win32');
    expect(detectClientPlatform()).toBe('windows-x64');
    setNavigator('Mozilla Macintosh', 'MacIntel');
    expect(detectClientPlatform()).toBe('macos-x64');
    setNavigator('Mozilla Macintosh arm64', 'MacARM');
    expect(detectClientPlatform()).toBe('macos-arm64');
    setNavigator('Mozilla Linux x86_64');
    expect(detectClientPlatform()).toBe('linux-appimage');
    setNavigator('unknown browser');
    expect(detectClientPlatform()).toBe('unknown');
    expect(getManualUpgradeGuidance('unknown')).toContain('verify SHA256SUMS.txt');
  });

  it('classifies unrecognized updater values without inventing recovery details', () => {
    expect(classifyUpdateError('unexpected response').kind).toBe('unknown');
    expect(classifyUpdateError({ code: 'unexpected' }).message).toBe('Unknown updater error');
  });

  it('reports download progress when the updater omits a content length and handles unknown events', async () => {
    const service = new UpdateService();
    const progress: Array<{ downloaded: number; total: number; percentage: number }> = [];
    let installed = false;
    const update = {
      async download(callback?: (event: unknown) => void) {
        callback?.({ event: 'Started', data: {} });
        callback?.({ event: 'Other', data: { chunkLength: 99 } });
        callback?.({ event: 'Progress', data: { chunkLength: 10 } });
      },
      async install() { installed = true; },
    } as unknown as Update;
    let relaunched = false;
    await service.downloadAndInstall(update, (item) => progress.push(item), async () => { relaunched = true; });
    expect(progress).toEqual([
      { downloaded: 0, total: 0, percentage: 0 },
      { downloaded: 10, total: 0, percentage: 0 },
      { downloaded: 100, total: 100, percentage: 100 },
    ]);
    expect(installed).toBe(true);
    expect(relaunched).toBe(true);
  });
});
