// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const stored = new Map<string, unknown>();
const storeCalls: Array<{ operation: string; key?: string; value?: unknown }> = [];
const analyticsCalls: string[] = [];
const beforeUnloadListeners = new Set<EventListenerOrEventListenerObject>();
let sessionId: string | null = 'session-42';
let loadCount = 0;
const load = mock(async () => {
  loadCount += 1;
  return {
    has: async (key: string) => { storeCalls.push({ operation: 'has', key }); return stored.has(key); },
    get: async <T,>(key: string): Promise<T | undefined> => { storeCalls.push({ operation: 'get', key }); return stored.get(key) as T | undefined; },
    set: async (key: string, value: unknown) => { storeCalls.push({ operation: 'set', key, value }); stored.set(key, value); },
    save: async () => { storeCalls.push({ operation: 'save' }); },
  };
});
const analytics = {
  getPersistentUserId: mock(async () => { analyticsCalls.push('getPersistentUserId'); return 'user-7'; }),
  init: mock(async () => { analyticsCalls.push('init'); }),
  getDeviceInfo: mock(async () => { analyticsCalls.push('getDeviceInfo'); return { platform: 'macos', os_version: '15.1', architecture: 'arm64' }; }),
  identify: mock(async () => { analyticsCalls.push('identify'); }),
  startSession: mock(async () => { analyticsCalls.push('startSession'); return sessionId; }),
  trackSessionStarted: mock(async () => { analyticsCalls.push('trackSessionStarted'); }),
  checkAndTrackFirstLaunch: mock(async () => { analyticsCalls.push('checkAndTrackFirstLaunch'); }),
  trackAppStarted: mock(async () => { analyticsCalls.push('trackAppStarted'); }),
  checkAndTrackDailyUsage: mock(async () => { analyticsCalls.push('checkAndTrackDailyUsage'); }),
  trackSessionEnded: mock(async () => { analyticsCalls.push('trackSessionEnded'); }),
  cleanup: mock(async () => { analyticsCalls.push('cleanup'); }),
};
mock.module('@/lib/analytics', () => ({ default: analytics }));
mock.module('@tauri-apps/plugin-store', () => ({ load }));
const { default: AnalyticsProvider, AnalyticsContext } = await import('../../src/components/AnalyticsProvider');

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
let renderer: ReactTestRenderer | undefined;

function installWindow() {
  const target = new EventTarget();
  const windowValue = {
    addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === 'beforeunload') beforeUnloadListeners.add(listener);
      target.addEventListener(type, listener);
    },
    removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === 'beforeunload') beforeUnloadListeners.delete(listener);
      target.removeEventListener(type, listener);
    },
    dispatchEvent: (event: Event) => target.dispatchEvent(event),
  };
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: windowValue });
}

function Consumer() {
  return <AnalyticsContext.Consumer>{({ isAnalyticsOptedIn, setIsAnalyticsOptedIn }) => (
    <button data-opted-in={isAnalyticsOptedIn} onClick={() => setIsAnalyticsOptedIn(true)}>Enable analytics</button>
  )}</AnalyticsContext.Consumer>;
}

async function mount() {
  await act(async () => {
    renderer = create(<AnalyticsProvider><Consumer /></AnalyticsProvider>);
    for (let i = 0; i < 12; i += 1) await Promise.resolve();
  });
}

beforeEach(() => {
  stored.clear();
  storeCalls.length = 0;
  analyticsCalls.length = 0;
  beforeUnloadListeners.clear();
  sessionId = 'session-42';
  loadCount = 0;
  load.mockClear();
  for (const fn of Object.values(analytics)) fn.mockClear();
  installWindow();
});
afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = undefined;
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
  else Reflect.deleteProperty(globalThis, 'window');
});
describe('AnalyticsProvider opt-in migration and session lifecycle', () => {
  it('defaults analytics off and records the one-time migration', async () => {
    stored.set('analyticsOptedIn', true);
    await mount();
    expect(renderer!.root.findByType('button').props['data-opted-in']).toBe(false);
    expect(stored.get('analyticsOptedIn')).toBe(false);
    expect(stored.get('analyticsDefaultOffMigrationV1')).toBe(true);
    expect(storeCalls.filter(call => call.operation === 'save')).toHaveLength(1);
    expect(analyticsCalls).toEqual([]);

    await act(async () => renderer!.root.findByType('button').props.onClick());
    expect(renderer!.root.findByType('button').props['data-opted-in']).toBe(true);
    expect(analyticsCalls).toEqual([]);
  });

  it('initializes analytics for a migrated opted-in user and tracks the unload session end', async () => {
    stored.set('analyticsOptedIn', true);
    stored.set('analyticsDefaultOffMigrationV1', true);
    await mount();
    expect(renderer!.root.findByType('button').props['data-opted-in']).toBe(true);
    expect(analyticsCalls).toEqual([
      'getPersistentUserId', 'init', 'getDeviceInfo', 'identify', 'startSession',
      'trackSessionStarted', 'checkAndTrackFirstLaunch', 'trackAppStarted', 'checkAndTrackDailyUsage',
    ]);
    expect(loadCount).toBe(2);
    expect(stored.get('platform')).toBe('macos');
    expect(stored.get('os_version')).toBe('15.1');
    expect(stored.get('architecture')).toBe('arm64');
    expect(stored.has('first_launch_date')).toBe(true);
    expect(beforeUnloadListeners.size).toBe(1);

    await act(async () => { window.dispatchEvent(new Event('beforeunload')); for (let i = 0; i < 4; i += 1) await Promise.resolve(); });
    expect(analyticsCalls).toContain('trackSessionEnded');
    expect(analyticsCalls).toContain('cleanup');
  });

  it('does not track a session when the analytics client returns no session id', async () => {
    sessionId = null;
    stored.set('analyticsOptedIn', true);
    stored.set('analyticsDefaultOffMigrationV1', true);
    stored.set('first_launch_date', '2026-01-01');
    await mount();
    expect(analyticsCalls).not.toContain('trackSessionStarted');
    expect(analyticsCalls).not.toContain('trackSessionEnded');
    expect(analyticsCalls).toContain('checkAndTrackDailyUsage');
  });
});
