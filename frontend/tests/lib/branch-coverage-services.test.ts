// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { cn, isOllamaNotInstalledError } from '../../src/lib/utils';
import {
  readPinnedSummaryLanguageDefault,
  SUMMARY_LANGUAGE_DEFAULT_KEY,
  writePinnedSummaryLanguageDefault,
} from '../../src/lib/summary-language-preferences';
import { AUTO_VALUE, labelForCode, normaliseLanguageCode } from '../../src/lib/summary-languages';
import {
  clearAllAiErrors,
  dismissAiError,
  getAiNotificationsEnabled,
  getShortReasonLabel,
  normalizeAiErrorCode,
  notifyAiError,
  parseAiError,
  setAiNotificationsEnabled,
  subscribeAiErrors,
} from '../../src/utils/aiErrorNotifier';
import {
  AI_MODEL_SETTINGS_ROUTE,
  navigateToAIModelSettings,
  navigateToSettings,
} from '../../src/utils/navigation';
import {
  formatCalendarEventTime,
  formatJoinProviderLabel,
  getCalendarDayBounds,
  getTodayEventTiming,
  openCalendarJoinUrl,
  selectTodayQuickMeetings,
  startRecordingAndJoinCalendarUrl,
} from '../../src/utils/calendarHelpers';
import type { CalendarEvent } from '../../src/types/meeting';

function setTestGlobal(name: 'window' | 'localStorage', value: unknown): void {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    writable: true,
    value,
  });
}

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(k: string) {
      return map.has(k) ? map.get(k)! : null;
    },
    key(idx: number) {
      return Array.from(map.keys())[idx] ?? null;
    },
    removeItem(k: string) {
      map.delete(k);
    },
    setItem(k: string, v: string) {
      map.set(k, String(v));
    },
  };
}

describe('Branch Coverage: lib/utils & isOllamaNotInstalledError', () => {
  it('merges conditional Tailwind classes cleanly via cn()', () => {
    expect(cn('px-2', false && 'hidden', 'px-4')).toBe('px-4');
    expect(cn('text-sm', undefined, ['font-medium', null])).toBe('text-sm font-medium');
  });

  it('classifies Ollama connection/binary errors vs non-Ollama or empty strings', () => {
    expect(isOllamaNotInstalledError('')).toBe(false);
    expect(isOllamaNotInstalledError('Invalid OpenAI API key 401')).toBe(false);
    expect(isOllamaNotInstalledError('Cannot connect to daemon')).toBe(true);
    expect(isOllamaNotInstalledError('ECONNREFUSED 127.0.0.1:11434')).toBe(true);
    expect(isOllamaNotInstalledError('Ollama CLI not found in PATH')).toBe(true);
    expect(isOllamaNotInstalledError('Please check if the ollama server is running')).toBe(true);
  });
});

describe('Branch Coverage: summary-languages & pinned preference error branches', () => {
  const originalWindow = globalThis.window;
  const originalLocalStorage = globalThis.localStorage;
  let storage: Storage;

  beforeEach(() => {
    storage = createMemoryStorage();
    setTestGlobal('window', { localStorage: storage });
    setTestGlobal('localStorage', storage);
  });

  afterEach(() => {
    setTestGlobal('window', originalWindow);
    setTestGlobal('localStorage', originalLocalStorage);
  });

  it('normalizes summary language codes and resolves human labels', () => {
    expect(normaliseLanguageCode(null)).toBeNull();
    expect(normaliseLanguageCode(undefined)).toBeNull();
    expect(normaliseLanguageCode('')).toBeNull();
    expect(normaliseLanguageCode(AUTO_VALUE)).toBeNull();
    expect(normaliseLanguageCode('en-US')).toBe('en');
    expect(normaliseLanguageCode('en_GB')).toBe('en');
    expect(normaliseLanguageCode('zh-TW')).toBe('zh-tw');
    expect(normaliseLanguageCode('  en-US ')).toBeNull();
    expect(labelForCode('en')).toBe('English');
    expect(labelForCode('unknown-xyz')).toBe('unknown-xyz');
  });

  it('reads, writes, clears, and handles failing localStorage for pinned summary language default', () => {
    expect(readPinnedSummaryLanguageDefault()).toBeNull();
    writePinnedSummaryLanguageDefault('es');
    expect(storage.getItem(SUMMARY_LANGUAGE_DEFAULT_KEY)).toBe('es');
    expect(readPinnedSummaryLanguageDefault()).toBe('es');

    writePinnedSummaryLanguageDefault(null);
    expect(storage.getItem(SUMMARY_LANGUAGE_DEFAULT_KEY)).toBeNull();

    setTestGlobal('window', {
      localStorage: {
        getItem() {
          throw new Error('Quota/security failure');
        },
        setItem() {
          throw new Error('Quota exceeded');
        },
        removeItem() {
          throw new Error('Security failure');
        },
      },
    });
    expect(readPinnedSummaryLanguageDefault()).toBeNull();
    expect(() => writePinnedSummaryLanguageDefault('fr')).not.toThrow();
    expect(() => writePinnedSummaryLanguageDefault(null)).not.toThrow();
  });
});

describe('Branch Coverage: aiErrorNotifier & navigation helpers', () => {
  afterEach(() => {
    clearAllAiErrors();
    setAiNotificationsEnabled(true);
  });

  it('normalizes AI error codes, parses string/JSON/Error objects, and manages notifications', () => {
    expect(normalizeAiErrorCode(undefined, '401 Unauthorized')).toBeTruthy();
    expect(normalizeAiErrorCode(undefined, '429 rate limit exceeded')).toBeTruthy();
    expect(getShortReasonLabel(normalizeAiErrorCode(undefined, 'timeout'))).toBeTruthy();

    expect(parseAiError('raw network failure').message).toContain('raw network failure');
    expect(parseAiError(new Error('Invalid API Key')).code).toBeTruthy();
    expect(parseAiError({ code: 'rate_limit', message: 'Slow down' }).code).toBeTruthy();

    let observedCount = 0;
    const unsub = subscribeAiErrors((items) => {
      observedCount = items.length;
    });

    setAiNotificationsEnabled(false);
    expect(getAiNotificationsEnabled()).toBe(false);
    const suppressed = notifyAiError({
      feature: 'Summary',
      message: 'Network timeout',
    });
    expect(suppressed.shown).toBe(false);

    setAiNotificationsEnabled(true);
    const shown = notifyAiError({
      feature: 'Summary',
      code: 'invalid_key',
      message: 'Invalid API key',
    });
    expect(shown.shown).toBe(true);
    expect(observedCount).toBe(1);

    // Duplicate notification within dedup window is suppressed
    const dedup = notifyAiError({
      feature: 'Summary',
      code: 'invalid_key',
      message: 'Invalid API key',
    });
    expect(dedup.shown).toBe(false);

    // Exceed MAX_STACK (3) evicts oldest cleanly
    notifyAiError({ feature: 'Chat', message: '429 rate limit' });
    notifyAiError({ feature: 'Email', message: 'offline' });
    notifyAiError({ feature: 'Interpreter', message: 'context too long' });
    expect(observedCount).toBe(3);

    dismissAiError(shown.notification.id);
    clearAllAiErrors();
    expect(observedCount).toBe(0);
    unsub();
  });

  it('routes AI and settings navigation safely with router push or callbacks', () => {
    let pushedUrl = '';
    let settingsTab = '';
    let currentScreen = '';
    const closedModals: string[] = [];
    navigateToAIModelSettings({
      router: { push: (url: string) => { pushedUrl = url; } },
      setSettingsTab: (t) => { settingsTab = t; },
      setCurrentScreen: (s) => { currentScreen = s; },
      closeModal: (m) => {
        if (m === 'ask') throw new Error('modal error');
        closedModals.push(m);
      },
    });
    expect(pushedUrl).toBe(AI_MODEL_SETTINGS_ROUTE);
    expect(settingsTab).toBe('model');
    expect(currentScreen).toBe('settings');
    expect(closedModals).toEqual(['model', 'email']);

    const closedOnSettings: string[] = [];
    navigateToSettings('general', {
      router: { push: (url: string) => { pushedUrl = url; } },
      setSettingsTab: (t) => { settingsTab = t; },
      setCurrentScreen: (s) => { currentScreen = s; },
      closeModal: (m) => { closedOnSettings.push(m); },
    });
    expect(pushedUrl).toBe('/settings?tab=general');
    expect(settingsTab).toBe('general');
    expect(currentScreen).toBe('settings');
    expect(closedOnSettings).toEqual(['model', 'ask', 'email']);

    // Default tab without optional callbacks
    expect(() => navigateToSettings()).not.toThrow();
    expect(() => navigateToAIModelSettings()).not.toThrow();
  });
});

describe('Branch Coverage: calendarHelpers edge & status branches', () => {
  const originalWindow = globalThis.window;
  const now = new Date('2026-12-07T12:00:00.000Z');

  const baseEvent = (overrides: Partial<CalendarEvent> = {}): CalendarEvent => ({
    id: 'evt-1',
    accountId: 'acc-1',
    provider: 'google',
    title: 'Design Sync',
    start: '2026-12-07T12:10:00.000Z',
    end: '2026-12-07T13:00:00.000Z',
    isAllDay: false,
    attendeesCount: 2,
    status: 'confirmed',
    ...overrides,
  });

  afterEach(() => {
    setTestGlobal('window', originalWindow);
  });

  it('covers 12h/24h/default/invalid date formatting and calendar day bounds', () => {
    expect(formatCalendarEventTime('not-a-date')).toBe('not-a-date');
    expect(formatCalendarEventTime('2026-12-07T15:30:00.000Z', '24h').length).toBeGreaterThan(0);
    expect(formatCalendarEventTime('2026-12-07T15:30:00.000Z', '12h').length).toBeGreaterThan(0);
    expect(formatCalendarEventTime('2026-12-07T15:30:00.000Z').length).toBeGreaterThan(0);

    const bounds = getCalendarDayBounds(now);
    expect(bounds.fromIso < bounds.toIso).toBe(true);
  });

  it('classifies all_day, invalid, live, ended, soon, and upcoming event timings', () => {
    expect(getTodayEventTiming(baseEvent({ isAllDay: true }), now)).toEqual({
      status: 'all_day',
      minutesUntilStart: 0,
    });
    expect(getTodayEventTiming(baseEvent({ start: 'bad', end: 'bad' }), now)).toEqual({
      status: 'upcoming',
      minutesUntilStart: 0,
    });
    expect(
      getTodayEventTiming(
        baseEvent({ start: '2026-12-07T11:45:00.000Z', end: '2026-12-07T12:15:00.000Z' }),
        now
      ).status
    ).toBe('live');
    expect(
      getTodayEventTiming(
        baseEvent({ start: '2026-12-07T10:00:00.000Z', end: '2026-12-07T11:00:00.000Z' }),
        now
      )
    ).toEqual({ status: 'ended', minutesUntilStart: -1 });
    expect(
      getTodayEventTiming(
        baseEvent({ start: '2026-12-07T12:10:00.000Z', end: '2026-12-07T12:40:00.000Z' }),
        now
      )
    ).toEqual({ status: 'soon', minutesUntilStart: 10 });
    expect(
      getTodayEventTiming(
        baseEvent({ start: '2026-12-07T14:00:00.000Z', end: '2026-12-07T15:00:00.000Z' }),
        now
      ).status
    ).toBe('upcoming');
  });

  it('sorts quick meetings by priority, filters cancelled/all-day, and orders ended reverse-chronologically', () => {
    const res = selectTodayQuickMeetings(
      [
        baseEvent({ id: 'ended-old', start: '2026-12-07T08:00:00.000Z', end: '2026-12-07T09:00:00.000Z' }),
        baseEvent({ id: 'ended-new', start: '2026-12-07T10:00:00.000Z', end: '2026-12-07T11:00:00.000Z' }),
        baseEvent({ id: 'cancelled', status: 'cancelled' }),
        baseEvent({ id: 'allday', isAllDay: true }),
        baseEvent({ id: 'live', start: '2026-12-07T11:50:00.000Z', end: '2026-12-07T12:20:00.000Z' }),
        baseEvent({ id: 'soon', start: '2026-12-07T12:12:00.000Z', end: '2026-12-07T12:45:00.000Z' }),
      ],
      { showCancelled: false, showAllDay: false },
      now,
      4
    );
    expect(res.liveCount).toBe(1);
    expect(res.upcomingCount).toBe(2);
    expect(res.visibleEvents.map((e) => e.id)).toEqual(['live', 'soon', 'ended-new', 'ended-old']);
  });

  it('maps join provider labels and blocks non-https / cancelled join URLs', async () => {
    expect(formatJoinProviderLabel('meet')).toBe('Google Meet');
    expect(formatJoinProviderLabel('teams')).toBe('Teams');
    expect(formatJoinProviderLabel('zoom')).toBe('Zoom');
    expect(formatJoinProviderLabel('webex')).toBe('Webex');
    expect(formatJoinProviderLabel(undefined)).toBe('Video Call');

    expect(await openCalendarJoinUrl(undefined)).toBe(false);
    expect(await openCalendarJoinUrl('http://insecure.example')).toBe(false);

    setTestGlobal('window', { confirm: () => false, open: () => null });
    expect(await openCalendarJoinUrl('https://meet.google.com/abc', true)).toBe(false);

    setTestGlobal('window', { confirm: () => true, open: () => null });
    expect(await openCalendarJoinUrl('https://meet.google.com/abc', true)).toBe(true);

    let startedWith: string | undefined;
    await startRecordingAndJoinCalendarUrl(
      async (_src, title) => {
        startedWith = title;
      },
      'Weekly Sync',
      'https://meet.google.com/abc'
    );
    expect(startedWith).toBe('Weekly Sync');
    setTestGlobal('window', undefined);
    await new Promise<void>((resolve) => setTimeout(resolve, 550));
  });
});
