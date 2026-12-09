// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';

type AnalyticsValue = string | number | boolean | Record<string, unknown> | null | undefined;

const invokeCalls: Array<{ command: string; args?: Record<string, unknown> }> = [];
const invokeFailures = new Set<string>();
const invokeResults = new Map<string, AnalyticsValue>();
const storeValues = new Map<string, AnalyticsValue>();
let storeFailure: Error | null = null;

const invokeMock = async <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
  invokeCalls.push({ command, args });
  if (invokeFailures.has(command)) throw new Error(`invoke failed: ${command}`);
  return invokeResults.get(command) as T;
};

const analyticsStore = {
  async get<T>(key: string): Promise<T | null> {
    if (storeFailure) throw storeFailure;
    return (storeValues.get(key) as T | undefined) ?? null;
  },
  async set(key: string, value: AnalyticsValue): Promise<void> {
    if (storeFailure) throw storeFailure;
    storeValues.set(key, value);
  },
  async save(): Promise<void> {
    if (storeFailure) throw storeFailure;
  },
};

mock.module('@tauri-apps/api/core', () => ({ invoke: invokeMock }));
mock.module('@tauri-apps/plugin-store', () => ({
  Store: {
    async load(): Promise<typeof analyticsStore> {
      if (storeFailure) throw storeFailure;
      return analyticsStore;
    },
  },
}));

const { Analytics } = await import('../../src/lib/analytics');

const originalNavigator = globalThis.navigator;
const originalSessionStorage = globalThis.sessionStorage;

function useUserAgent(userAgent: string) {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { userAgent, platform: 'test-platform' },
  });
}

function useSessionStorage() {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
  return values;
}

beforeEach(() => {
  Analytics.reset();
  invokeCalls.length = 0;
  invokeFailures.clear();
  invokeResults.clear();
  storeValues.clear();
  storeFailure = null;
  useUserAgent('Mozilla/5.0 (X11; Linux x86_64)');
});

afterEach(() => {
  Analytics.reset();
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: originalNavigator });
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: originalSessionStorage });
});

describe('Analytics lifecycle and command forwarding', () => {
  it('gates events before initialization, shares concurrent initialization, and tracks lifecycle events', async () => {
    await Analytics.track('ignored');
    await Analytics.identify('ignored-user');
    expect(invokeCalls).toEqual([]);
    expect(Analytics.getCurrentUserId()).toBeNull();

    invokeResults.set('start_analytics_session', 'session-123');
    await Promise.all([Analytics.init(), Analytics.init()]);
    expect(invokeCalls.filter(({ command }) => command === 'init_analytics')).toHaveLength(1);
    await Analytics.init();
    expect(invokeCalls.filter(({ command }) => command === 'init_analytics')).toHaveLength(1);

    await Analytics.identify('user-1', { plan: 'free' });
    expect(Analytics.getCurrentUserId()).toBe('user-1');
    await Analytics.track('opened_settings', { tab: 'audio' });
    expect(invokeCalls).toContainEqual({ command: 'track_event', args: { eventName: 'opened_settings', properties: { tab: 'audio' } } });

    await expect(Analytics.startSession('user-1')).resolves.toBe('session-123');
    expect(Analytics.getCurrentUserId()).toBe('user-1');
    await Analytics.endSession();
    await Analytics.trackDailyActiveUser();
    await Analytics.trackUserFirstLaunch();
    await expect(Analytics.isSessionActive()).resolves.toBeUndefined();
    await expect(Analytics.isEnabled()).resolves.toBeUndefined();
    await Analytics.trackMeetingStarted('meeting-1');
    await Analytics.trackRecordingStarted('meeting-1');
    await Analytics.trackRecordingStopped('meeting-1', 42);
    await Analytics.trackMeetingDeleted('meeting-1');
    await Analytics.trackSettingsChanged('theme', 'dark');
    await Analytics.trackFeatureUsed('calendar');
    await Analytics.trackPageView('settings');
    await Analytics.trackButtonClick('save', 'toolbar');
    await Analytics.trackButtonClick('save');
    await Analytics.trackError('network', 'offline');
    await Analytics.trackAppStarted();
    await Analytics.cleanup();

    expect(invokeCalls.map(({ command }) => command)).toEqual(expect.arrayContaining([
      'identify_user', 'start_analytics_session', 'end_analytics_session',
      'track_daily_active_user', 'track_user_first_launch', 'is_analytics_session_active',
      'is_analytics_enabled', 'track_meeting_started', 'track_recording_started',
      'track_recording_stopped', 'track_meeting_deleted', 'track_settings_changed',
      'track_feature_used', 'track_event',
    ]));

    await Analytics.disable();
    expect(Analytics.getCurrentUserId()).toBeNull();
    await Analytics.track('after-disable');
    expect(invokeCalls.some(({ args }) => args?.eventName === 'after-disable')).toBe(false);
  });

  it('clears a rejected initialization promise so a later retry can initialize', async () => {
    invokeFailures.add('init_analytics');
    await expect(Analytics.init()).rejects.toThrow('init_analytics');
    invokeFailures.delete('init_analytics');
    await expect(Analytics.init()).resolves.toBeUndefined();
    expect(invokeCalls.filter(({ command }) => command === 'init_analytics')).toHaveLength(2);
  });

  it('contains invoke errors and returns safe defaults', async () => {
    invokeFailures.add('is_analytics_enabled');
    invokeFailures.add('init_analytics');
    await expect(Analytics.isEnabled()).resolves.toBe(false);
    await expect(Analytics.init()).rejects.toThrow();

    invokeFailures.delete('init_analytics');
    await Analytics.init();
    for (const command of [
      'identify_user', 'start_analytics_session', 'end_analytics_session', 'track_daily_active_user',
      'track_user_first_launch', 'is_analytics_session_active', 'track_event', 'track_meeting_started',
      'track_recording_started', 'track_recording_stopped', 'track_meeting_deleted', 'track_settings_changed',
      'track_feature_used', 'track_summary_generation_completed', 'track_summary_regenerated',
      'track_model_changed', 'track_custom_prompt_used',
    ]) invokeFailures.add(command);

    await Analytics.identify('bad-user');
    await expect(Analytics.startSession('bad-user')).resolves.toBeNull();
    await Analytics.endSession();
    await Analytics.trackDailyActiveUser();
    await Analytics.trackUserFirstLaunch();
    await expect(Analytics.isSessionActive()).resolves.toBe(false);
    await Analytics.track('failure');
    await Analytics.trackMeetingStarted('m');
    await Analytics.trackRecordingStarted('m');
    await Analytics.trackRecordingStopped('m');
    await Analytics.trackMeetingDeleted('m');
    await Analytics.trackSettingsChanged('x', 'y');
    await Analytics.trackFeatureUsed('f');
    await Analytics.trackSummaryGenerationCompleted('local', 'model', false, 2.9, 'failure');
    await Analytics.trackSummaryRegenerated('local', 'model');
    await Analytics.trackModelChanged('a', 'b', 'c', 'd');
    await Analytics.trackCustomPromptUsed(12);
    await Analytics.disable();

    invokeFailures.add('disable_analytics');
    await expect(Analytics.disable()).resolves.toBeUndefined();
  });
});

describe('Analytics local persistence', () => {
  it('loads or creates persistent IDs and falls back to session storage when the store fails', async () => {
    storeValues.set('user_id', 'stored-user');
    await expect(Analytics.getPersistentUserId()).resolves.toBe('stored-user');

    storeValues.delete('user_id');
    const created = await Analytics.getPersistentUserId();
    expect(created).toMatch(/^user_\d+_[a-f\d]{12}$/);
    expect(storeValues.get('user_id')).toBe(created);
    expect(storeValues.get('is_first_launch')).toBe(true);

    const sessionValues = useSessionStorage();
    storeFailure = new Error('store unavailable');
    expect(await Analytics.getPersistentUserId()).toMatch(/^user_\d+_[a-f\d]{12}$/);
    const fallback = await Analytics.getPersistentUserId();
    expect(sessionValues.get('minomeet_user_id')).toBe(fallback);
    expect(sessionValues.get('is_first_launch')).toBe('true');
  });

  it('tracks first launches and daily use only once, including storage fallback behavior', async () => {
    await Analytics.init();
    storeValues.set('is_first_launch', true);
    await Analytics.checkAndTrackFirstLaunch();
    expect(storeValues.get('is_first_launch')).toBe(false);
    expect(invokeCalls.filter(({ command }) => command === 'track_user_first_launch')).toHaveLength(1);
    await Analytics.checkAndTrackFirstLaunch();
    expect(invokeCalls.filter(({ command }) => command === 'track_user_first_launch')).toHaveLength(1);

    const today = new Date().toISOString().split('T')[0];
    storeValues.set('last_daily_tracked', today);
    await Analytics.checkAndTrackDailyUsage();
    expect(invokeCalls.filter(({ command }) => command === 'track_daily_active_user')).toHaveLength(0);
    storeValues.set('last_daily_tracked', '2000-01-01');
    await Analytics.checkAndTrackDailyUsage();
    expect(storeValues.get('last_daily_tracked')).toBe(today);
    expect(invokeCalls.filter(({ command }) => command === 'track_daily_active_user')).toHaveLength(1);

    const sessionValues = useSessionStorage();
    sessionValues.set('is_first_launch', 'true');
    storeFailure = new Error('read failed');
    await Analytics.checkAndTrackFirstLaunch();
    expect(sessionValues.has('is_first_launch')).toBe(false);
    await Analytics.checkAndTrackDailyUsage();
  });

  it('calculates elapsed days, increments meeting counts, and tracks feature usage', async () => {
    storeValues.set('last_meeting_date', new Date(Date.now() - 3 * 86_400_000 - 1000).toISOString());
    await expect(Analytics.calculateDaysSince('last_meeting_date')).resolves.toBe(3);
    await expect(Analytics.calculateDaysSince('missing')).resolves.toBeNull();

    storeValues.set('total_meetings', 4);
    storeValues.set('daily_meeting_counts', { [new Date().toISOString().split('T')[0]]: 2 });
    await Analytics.updateMeetingCount();
    expect(storeValues.get('total_meetings')).toBe(5);
    await expect(Analytics.getMeetingsCountToday()).resolves.toBe(3);
    await expect(Analytics.hasUsedFeatureBefore('summary')).resolves.toBe(false);
    await Analytics.markFeatureUsed('summary');
    expect(await Analytics.hasUsedFeatureBefore('summary')).toBe(true);
    await Analytics.markFeatureUsed('summary');
    expect((storeValues.get('features_used') as Record<string, { use_count: number }>).summary.use_count).toBe(2);

    storeFailure = new Error('store unavailable');
    await expect(Analytics.calculateDaysSince('x')).resolves.toBeNull();
    await expect(Analytics.getMeetingsCountToday()).resolves.toBe(0);
    await expect(Analytics.hasUsedFeatureBefore('summary')).resolves.toBe(false);
    await expect(Analytics.updateMeetingCount()).resolves.toBeUndefined();
    await expect(Analytics.markFeatureUsed('summary')).resolves.toBeUndefined();
  });
});

describe('Analytics device, session, and feature events', () => {
  it('detects supported platforms and architectures and caches device details', async () => {
    useUserAgent('Mozilla/5.0 (Macintosh; ARM aarch64)');
    await expect(Analytics.getPlatform()).resolves.toBe('macOS');
    expect((await Analytics.getDeviceInfo()).architecture).toBe('aarch64');
    useUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
    await expect(Analytics.getPlatform()).resolves.toBe('Windows');

    Analytics.reset();
    useUserAgent('Mozilla/5.0 (X11; Linux x86_64)');
    const device = await Analytics.getDeviceInfo();
    expect(device).toMatchObject({ platform: 'Linux', architecture: 'x86_64' });
    useUserAgent('Mozilla/5.0 (X11; Linux x86)');
    expect(await Analytics.getDeviceInfo()).toBe(device);
    expect(device.architecture).toBe('x86_64');

    Analytics.reset();
    useUserAgent('Generic test runtime');
    expect((await Analytics.getDeviceInfo()).architecture).toBe('unknown');
    Object.defineProperty(globalThis, 'navigator', { configurable: true, get() { throw new Error('no navigator'); } });
    await expect(Analytics.getPlatform()).resolves.toBe('unknown');
  });

  it('tracks session, meeting, feature, and copy metrics with normalized string properties', async () => {
    await Analytics.init();
    storeValues.set('total_meetings', 7);
    storeValues.set('last_meeting_date', new Date(Date.now() - 86_400_000).toISOString());
    await Analytics.trackSessionStarted('s-1');
    const started = invokeCalls.find(({ args }) => args?.eventName === 'session_started');
    expect(started?.args?.properties).toMatchObject({ session_id: 's-1', total_meetings: '7', platform: 'Linux' });

    await Analytics.trackMeetingCompleted('m-1', {
      duration_seconds: 120,
      transcript_segments: 4,
      transcript_word_count: 100,
      words_per_minute: 50.126,
      meetings_today: 2,
    });
    await Analytics.trackSessionEnded('s-1');
    await Analytics.trackFeatureUsedEnhanced('export', { format: 'pdf', enabled: true });
    await Analytics.trackCopy('summary', { source: 'meeting' });
    const dailyCopy = storeValues.get('copy_counts') as Record<string, Record<string, number>>;
    expect(dailyCopy[new Date().toISOString().split('T')[0]].summary).toBe(1);

    await Analytics.trackSessionStarted('s-2');
    expect(invokeCalls.find(({ args }) => args?.eventName === 'session_started')?.args?.properties).toBeDefined();
    await Analytics.trackCopy('transcript');
    const copyCounts = storeValues.get('copy_counts') as Record<string, Record<string, number>>;
    expect(copyCounts[new Date().toISOString().split('T')[0]].transcript).toBe(1);

    storeFailure = new Error('store unavailable');
    await Analytics.trackSessionStarted('s-3');
    await Analytics.trackFeatureUsedEnhanced('error-path');
    await Analytics.trackCopy('summary');
  });

  it('deduplicates actionable transcription failures, resets the bucket per session, and tracks summaries', async () => {
    await Analytics.trackTranscriptionError('401 unauthorized');
    await Analytics.init();
    await Analytics.trackTranscriptionError('HTTP 401 invalid provider token');
    await Analytics.trackTranscriptionError('ONNX Runtime error');
    await Analytics.trackTranscriptionError('runtime error');
    await Analytics.trackTranscriptionError('cooling-down');
    expect(invokeCalls.filter(({ args }) => args?.eventName === 'transcription_error')).toHaveLength(3);

    await Analytics.startSession('new-session');
    await Analytics.trackTranscriptionError('invalid API key');
    expect(invokeCalls.filter(({ args }) => args?.eventName === 'transcription_error')).toHaveLength(4);
    await Analytics.trackTranscriptionSuccess();
    await Analytics.trackTranscriptionSuccess(8.5);
    await Analytics.trackSummaryGenerationStarted('openai', 'gpt-test', 1250, 1.236);
    await Analytics.trackSummaryGenerationStarted('local', 'small', 30);
    await Analytics.trackSummaryGenerationCompleted('openai', 'gpt-test', true, 4.9);
    await Analytics.trackSummaryRegenerated('openai', 'gpt-test');
    await Analytics.trackModelChanged('openai', 'old', 'local', 'new');
    await Analytics.trackCustomPromptUsed(400);

    const started = invokeCalls.find(({ args }) => args?.eventName === 'summary_generation_started');
    expect(started?.args?.properties).toMatchObject({ time_since_recording_minutes: '1.24', transcript_length: '1250' });
    expect(invokeCalls.find(({ command }) => command === 'track_summary_generation_completed')?.args).toMatchObject({ durationSeconds: 4 });
  });
});
