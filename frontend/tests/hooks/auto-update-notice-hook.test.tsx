// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { UpdateCheckResult } from '../../src/services/api';

let settings: { notifyOnStartup?: boolean; notifications?: boolean } | null = null;
let currentVersion = '0.1.30';
let versionLoading = false;
let onboardingVisible = false;
const checkUpdate = mock(async (): Promise<UpdateCheckResult> => ({
  status: 'update_available', currentVersion: '0.1.30', latestVersion: 'v0.1.31', hasUpdate: true,
  releaseName: '', releaseNotes: '', releaseUrl: 'https://github.com/shareefmx/Minomeet/releases/tag/v0.1.31',
  repoUrl: 'https://github.com/shareefmx/Minomeet', publishedAt: '2026-12-01T00:00:00Z',
}));
const openExternalUrl = mock((_url: string) => {});
mock.module('../../src/context/MeetingContext', () => ({ useMeeting: () => ({ settings }) }));
mock.module('../../src/hooks/useAppVersion', () => ({ useAppVersion: () => ({ version: currentVersion, loading: versionLoading }) }));
mock.module('../../src/services/api', () => ({ api: { checkUpdate, openExternalUrl } }));

const { resetAutoUpdateNoticeSessionForTests, useAutoUpdateNotice } = await import('../../src/hooks/useAutoUpdateNotice');

let hookState: ReturnType<typeof useAutoUpdateNotice>;
function Harness() {
  hookState = useAutoUpdateNotice();
  return <output>{hookState.notice?.version ?? 'none'}</output>;
}

const timers = new Map<number, { callback: () => void | Promise<void>; delay: number }>();
let nextTimerId = 0;
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
let renderer: ReactTestRenderer | undefined;

beforeEach(() => {
  settings = { notifyOnStartup: true, notifications: false };
  currentVersion = '0.1.30';
  versionLoading = false;
  onboardingVisible = false;
  checkUpdate.mockClear();
  openExternalUrl.mockClear();
  timers.clear();
  nextTimerId = 0;
  resetAutoUpdateNoticeSessionForTests();
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { querySelector: (selector: string) => selector === '.onboarding-flow' && onboardingVisible ? {} : null },
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key: string) => key === 'minomeet_first_time_setup_completed' ? 'true' : null },
  });
  globalThis.setTimeout = ((callback: (...args: unknown[]) => void, delay = 0) => {
    const id = ++nextTimerId;
    timers.set(id, { callback: callback as () => void | Promise<void>, delay });
    return id as unknown as ReturnType<typeof setTimeout>;
  }) as typeof setTimeout;
  globalThis.clearTimeout = ((id: ReturnType<typeof setTimeout>) => { timers.delete(id as unknown as number); }) as typeof clearTimeout;
  renderer = undefined;
});

afterEach(async () => {
  if (renderer) await act(async () => renderer?.unmount());
  globalThis.setTimeout = realSetTimeout;
  globalThis.clearTimeout = realClearTimeout;
  if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
  else Reflect.deleteProperty(globalThis, 'document');
  if (originalLocalStorage) Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});

async function mount() {
  await act(async () => { renderer = create(<Harness />); });
}

async function runTimer(delay: number) {
  const entry = [...timers.entries()].find(([, timer]) => timer.delay === delay);
  if (!entry) throw new Error(`Missing ${delay}ms timer`);
  await act(async () => { await entry[1].callback(); });
}

describe('useAutoUpdateNotice startup and dismissal lifecycle', () => {
  it('waits for the runtime version, suppresses startup checks during onboarding, and clears its pending check on unmount', async () => {
    versionLoading = true;
    await mount();
    expect(timers.size).toBe(0);
    await act(async () => { renderer?.unmount(); });
    renderer = undefined;

    versionLoading = false;
    onboardingVisible = true;
    await mount();
    expect(timers.size).toBe(0);
    await act(async () => { renderer?.unmount(); });
    renderer = undefined;

    onboardingVisible = false;
    await mount();
    expect([...timers.values()].map(timer => timer.delay)).toContain(3000);
    await act(async () => { renderer?.unmount(); });
    renderer = undefined;
    expect(timers.size).toBe(0);
    expect(checkUpdate).not.toHaveBeenCalled();
  });

  it('shows a safe release notice after the startup delay, opens it, and supports Later and auto-hide', async () => {
    await mount();
    await runTimer(3000);
    expect(checkUpdate).toHaveBeenCalledWith({ currentVersion: '0.1.30', force: false });
    expect(hookState.notice).toMatchObject({
      version: 'v0.1.31', currentVersion: '0.1.30', releaseName: 'Minomeet v0.1.31',
      releaseNotes: '', publishedAt: '2026-12-01T00:00:00Z',
    });
    expect([...timers.values()].map(timer => timer.delay)).toContain(12000);

    act(() => hookState.handleView());
    expect(openExternalUrl).toHaveBeenCalledWith('https://github.com/shareefmx/Minomeet/releases/tag/v0.1.31');
    expect(hookState.notice).toBeNull();

    resetAutoUpdateNoticeSessionForTests();
    await act(async () => { renderer?.update(<Harness />); });
    await runTimer(3000);
    act(() => hookState.handleLater());
    expect(hookState.notice).toBeNull();
  });

  it('honors startup notification settings and ignores unsafe release links', async () => {
    settings = { notifyOnStartup: false, notifications: false };
    await mount();
    expect(timers.size).toBe(0);

    settings = { notifyOnStartup: true, notifications: false };
    resetAutoUpdateNoticeSessionForTests();
    checkUpdate.mockImplementation(async () => ({
      status: 'update_available', currentVersion: '0.1.30', latestVersion: '0.1.31', hasUpdate: true,
      releaseUrl: 'https://example.invalid/release', repoUrl: 'https://github.com/shareefmx/Minomeet',
    }));
    await act(async () => { renderer?.update(<Harness />); });
    await runTimer(3000);
    act(() => hookState.handleView());
    expect(openExternalUrl).not.toHaveBeenCalled();
    expect(hookState.notice).toBeNull();
  });
});
