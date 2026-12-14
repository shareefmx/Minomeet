// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { CalendarAccount, Meeting, MOMSummary } from '../../src/types/meeting';

const originalApi = await import('../../src/services/api');
const originalSpeech = await import('../../src/services/speech');
const originalInterpreter = await import('../../src/services/interpreter');
const originalPreferences = await import('../../src/lib/summary-language-preferences');
const originalEvent = await import('@tauri-apps/api/event');

const calls: Array<{ name: string; args: unknown[] }> = [];
const handlers = new Map<string, (...args: any[]) => unknown>();
const eventListeners = new Map<string, (event: { payload: Record<string, unknown> }) => void>();
const defaultSettings = {
  notifications: true,
  defaultAudioSource: 'microphone',
  defaultLanguage: 'English',
  askToNameMeetings: false,
  autoSummaryOnConclude: false,
  saveAudio: false,
};
const defaultStorageStats = {
  audioFilesCount: 0,
  audioStorageBytes: 0,
  audioStorageFormatted: '0 B',
  modelsCount: 0,
  modelsStorageBytes: 0,
  modelsStorageFormatted: '0 B',
  dbSizeBytes: 0,
  dbSizeFormatted: '0 B',
  realUploadsPath: '/tmp/uploads',
  realModelsPath: '/tmp/models',
  realDataPath: '/tmp/data',
};
const defaultMeeting = (id = 'meeting-1', title = 'Planning'): Meeting => ({
  id,
  title,
  transcript: [{ id: 'line-1', time: '00:01', speaker: 'Ari', text: 'Review the launch plan.' }],
  duration: '00:01',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  summaryStatus: 'not_generated',
  isPinned: false,
});
const momSummary = (overrides: Partial<MOMSummary> = {}): MOMSummary => ({
  title: 'Planning',
  date: '2026-01-01',
  attendees: ['Ari'],
  summary: 'Meeting notes',
  keyDecisions: [],
  actionItems: [],
  discussionHighlights: [],
  nextSteps: [],
  template: 'Standard',
  language: 'English',
  modelUsed: 'local',
  generatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});
const defaultTemplate = { id: 'standard', name: 'Standard', sections: [], isDefault: true };

function defaultResponse(name: string, args: unknown[]): unknown {
  switch (name) {
    case 'getMeetings': return [];
    case 'getSettings': return { settings: defaultSettings, storageStats: defaultStorageStats };
    case 'getStorageStats': return defaultStorageStats;
    case 'getTranscriptionModels': return { models: [], activeModel: null };
    case 'getTranscriptionEngineStatus': return { status: 'ready' };
    case 'getTemplates': return [defaultTemplate];
    case 'getCalendarAccounts': return [];
    case 'getCalendarProvidersConfig': return { googleConfigured: true, microsoftConfigured: true };
    case 'getMeeting': return null;
    case 'createMeeting': return { ...defaultMeeting('created-1', String((args[0] as any)?.title || 'New meeting')), ...(args[0] as object) };
    case 'updateMeeting': return { id: args[0], ...(args[1] as object) };
    case 'createTemplate': return { ...defaultTemplate, ...(args[0] as object), id: (args[0] as any)?.id || 'created-template' };
    case 'updateTemplate': return { ...defaultTemplate, id: args[0], ...(args[1] as object) };
    case 'deleteTemplate': return true;
    case 'setDefaultTemplate': return { id: args[0], name: 'Selected template' };
    case 'startCalendarSignIn': return { id: 'account-google', provider: args[0], email: 'owner@example.test' };
    case 'installPythonPackages': return { success: true, output: 'installed' };
    case 'openFolder': return { path: '/tmp/minomeet' };
    case 'purgeRecordings': return { message: 'Old recordings removed' };
    case 'summarize': return { template: 'Standard', sections: [] };
    default: return undefined;
  }
}

const apiMock = new Proxy({}, {
  get: (_target, property) => {
    if (typeof property !== 'string') return undefined;
    return (...args: unknown[]) => {
      calls.push({ name: property, args });
      try {
        return Promise.resolve(handlers.has(property) ? handlers.get(property)!(...args) : defaultResponse(property, args));
      } catch (error) {
        return Promise.reject(error);
      }
    };
  },
});

const speechMock = {
  setAudioSource: async () => undefined,
  getIsPaused: () => false,
  startCapture: async () => ({ success: false, hasSystemAudio: false }),
  stopCapture: async () => null,
};
const interpreterMock = {
  startSession: async () => 'session-1',
  stopSession: async () => undefined,
  pauseTranslation: async () => undefined,
  resumeTranslation: async () => undefined,
  setMute: async () => undefined,
  setDirection: async () => undefined,
  updateGains: async () => undefined,
  attachMeeting: async () => undefined,
};
const preferencesMock = { saveMeetingSummaryLanguage: async () => undefined };

mock.module('../../src/services/api', () => ({ ...originalApi, api: apiMock }));
mock.module('../../src/services/speech', () => ({ ...originalSpeech, speechService: speechMock }));
mock.module('../../src/services/interpreter', () => ({ ...originalInterpreter, interpreterService: interpreterMock }));
mock.module('../../src/lib/summary-language-preferences', () => ({ ...originalPreferences, ...preferencesMock }));
mock.module('@tauri-apps/api/event', () => ({
  ...originalEvent,
  listen: async (name: string, callback: (event: { payload: Record<string, unknown> }) => void) => {
    eventListeners.set(name, callback);
    return () => { eventListeners.delete(name); };
  },
}));

const { MeetingProvider, useMeeting } = await import('../../src/context/MeetingContext');
const storage = new Map<string, string>();
const originalStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, String(value)); },
    removeItem: (key: string) => { storage.delete(key); },
    clear: () => storage.clear(),
  },
});

let current!: ReturnType<typeof useMeeting>;
let renderer: ReactTestRenderer | undefined;
function CaptureContext() {
  current = useMeeting();
  return null;
}

const flushPromises = async () => {
  for (let index = 0; index < 8; index += 1) await Promise.resolve();
};

async function mount(initialAccounts?: any[]) {
  await act(async () => {
    renderer = create(
      <MeetingProvider initialAccounts={initialAccounts}>
        <CaptureContext />
      </MeetingProvider>,
    );
    await flushPromises();
  });
}

beforeEach(() => {
  calls.length = 0;
  handlers.clear();
  eventListeners.clear();
  storage.clear();
  Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
});

afterEach(async () => {
  if (renderer) {
    await act(async () => renderer?.unmount());
    renderer = undefined;
  }
  (speechMock as any).startCapture = async () => ({ success: false, hasSystemAudio: false });
  (speechMock as any).stopCapture = async () => null;
});

afterAll(() => {
  mock.module('../../src/services/api', () => originalApi);
  mock.module('../../src/services/speech', () => originalSpeech);
  mock.module('../../src/services/interpreter', () => originalInterpreter);
  mock.module('../../src/lib/summary-language-preferences', () => originalPreferences);
  mock.module('@tauri-apps/api/event', () => originalEvent);
  if (originalStorageDescriptor) Object.defineProperty(globalThis, 'localStorage', originalStorageDescriptor);
  else Reflect.deleteProperty(globalThis, 'localStorage');
  if (originalWindowDescriptor) Object.defineProperty(globalThis, 'window', originalWindowDescriptor);
  else Reflect.deleteProperty(globalThis, 'window');
});

describe('MeetingProvider state and navigation', () => {
  test('loads initial settings, templates and default state', async () => {
    await mount();
    expect(current.currentScreen).toBe('home');
    expect(current.settings as any).toEqual(defaultSettings);
    expect(current.templates as any).toEqual([defaultTemplate]);
    expect(current.storageStats as any).toEqual(defaultStorageStats);
    expect(calls.map(({ name }) => name)).toContain('getMeetings');
    expect(calls.map(({ name }) => name)).toContain('getCalendarProvidersConfig');
  });

  test('updates navigation fields and redirects to model settings while closing related modals', async () => {
    await mount();
    await act(async () => {
      current.setCurrentScreen('meetings');
      current.setSettingsTab('transcription');
      current.setSearchQuery('quarterly');
      current.setAudioSource('system');
      current.openModal('model');
      current.openModal('ask');
      current.openModal('email');
      current.navigateToAIModelSettings();
    });
    expect(current.currentScreen).toBe('settings');
    expect(current.settingsTab).toBe('model');
    expect(current.searchQuery).toBe('quarterly');
    expect(current.audioSource).toBe('system');
    expect(current.modals.model).toBe(false);
    expect(current.modals.ask).toBe(false);
    expect(current.modals.email).toBe(false);
  });

  test('opens and closes modal state, creates a toast and removes it by ID', async () => {
    await mount();
    await act(async () => {
      current.openModal('import');
      current.openModal('rename');
      current.showToast('Saved', 'Changes stored.', 'success');
    });
    expect(current.modals.import).toBe(true);
    expect(current.modals.rename).toBe(true);
    expect(current.toasts).toHaveLength(1);
    await act(async () => current.removeToast(current.toasts[0].id));
    expect(current.toasts).toHaveLength(0);
    await act(async () => current.closeAllModals());
    expect(Object.values(current.modals).every((open) => !open)).toBe(true);
  });

  test('suppresses toast notifications when the loaded preference disables them', async () => {
    handlers.set('getSettings', () => ({ settings: { ...defaultSettings, notifications: false }, storageStats: null }));
    await mount();
    await act(async () => {
      current.showToast('Hidden', 'Notifications are off.');
      current.sendDesktopNotification('Hidden', 'No desktop notification expected.');
    });
    expect(current.toasts).toHaveLength(0);
  });

  test('persists the meetings navigation hint in local storage', async () => {
    await mount();
    expect(current.hasSeenMeetingsNav).toBe(false);
    await act(async () => current.markMeetingsNavSeen());
    expect(current.hasSeenMeetingsNav).toBe(true);
    expect(storage.get('minomeet_has_seen_meetings')).toBe('true');
  });

  test('recovers a valid draft into a meeting and discards malformed draft data', async () => {
    const transcript = [{ id: 'draft-line', time: '00:01', speaker: 'Ari', text: 'Continue tomorrow.' }];
    storage.set('minomeet_draft', JSON.stringify({
      transcript,
      timer: 65,
      savedAt: '2026-12-03T10:00:00.000Z',
    }));
    await mount();
    expect(current.hasDraftRecovery).toBe(true);
    await act(async () => {
      current.recoverDraft();
      await flushPromises();
    });
    expect(current.activeMeeting?.title).toBe('Recovered Draft 2026-12-03');
    expect(current.activeMeeting?.duration).toBe('01:05');
    expect(current.currentScreen).toBe('notes');
    expect(storage.has('minomeet_draft')).toBe(false);

    await act(async () => renderer?.unmount());
    renderer = undefined;
    storage.set('minomeet_draft', '{invalid-json');
    await mount();
    expect(current.hasDraftRecovery).toBe(false);
    expect(storage.has('minomeet_draft')).toBe(false);
  });
});

describe('calendar account flows', () => {
  const account = { id: 'account-google', provider: 'google' as const, email: 'owner@example.test' };

  test('uses supplied accounts when the backend has none and reports disabled provider setup', async () => {
    handlers.set('getCalendarProvidersConfig', () => ({ googleConfigured: false, microsoftConfigured: false }));
    await mount([account]);
    expect(current.calendarAccounts as any).toEqual([account]);
    expect(current.isCalendarConnected).toBe(true);
    await act(async () => current.startCalendarSignIn('google'));
    expect(current.calendarSignInState.status).toBe('error');
    expect(current.calendarSignInState.provider).toBe('google');
    expect(calls.some(({ name }) => name === 'startCalendarSignIn')).toBe(false);
  });

  test('notifies once for upcoming timed meetings and skips all-day or cancelled events', async () => {
    const originalNotification = Object.getOwnPropertyDescriptor(globalThis, 'Notification');
    const shown: Array<{ title: string; body: string }> = [];
    class NotificationStub {
      static permission = 'granted';
      constructor(title: string, options: { body: string }) {
        shown.push({ title, body: options.body });
      }
      static requestPermission = async () => 'granted';
    }
    Object.defineProperty(globalThis, 'Notification', { configurable: true, writable: true, value: NotificationStub as any });
    Object.defineProperty(window, 'Notification', { configurable: true, writable: true, value: NotificationStub });
    handlers.set('getSettings', () => ({
      settings: {
        ...defaultSettings,
        notifications: true,
        calendarPreferences: { remindersEnabled: true, reminderLeadTimeMinutes: 3 },
      },
      storageStats: defaultStorageStats,
    }));
    const soon = {
      id: 'event-soon', title: 'Release review', start: new Date(Date.now() + 10_000).toISOString(),
      isAllDay: false, status: 'confirmed',
    };
    handlers.set('fetchCalendarEvents', () => [
      soon,
      { ...soon },
      { ...soon, id: 'event-all-day', title: 'All-day planning', isAllDay: true },
      { ...soon, id: 'event-cancelled', title: 'Cancelled review', status: 'cancelled' },
      { ...soon, id: 'event-later', title: 'Later review', start: new Date(Date.now() + 20 * 60_000).toISOString() },
    ]);

    try {
      await mount([account]);
      await act(async () => flushPromises());
      expect(calls.some(({ name }) => name === 'fetchCalendarEvents')).toBe(true);
      expect(shown).toEqual([{ title: 'Upcoming Meeting: Release review', body: 'Starts in less than a minute' }]);
    } finally {
      if (originalNotification) Object.defineProperty(globalThis, 'Notification', originalNotification);
      else Reflect.deleteProperty(globalThis, 'Notification');
      Reflect.deleteProperty(window, 'Notification');
    }
  });

  test('connects a calendar account and selects the meetings screen on success', async () => {
    await mount();
    await act(async () => {
      current.openModal('connectCalendar');
      await current.startCalendarSignIn('google');
    });
    expect(current.calendarAccounts as any).toEqual([account]);
    expect(current.calendarSignInState.status).toBe('success');
    expect(current.modals.connectCalendar).toBe(false);
    expect(current.currentScreen).toBe('meetings');
  });

  test('shows completion only after the native OAuth callback and blocks cancellation during persistence', async () => {
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
    const completedAccount: CalendarAccount = {
      ...account,
      displayName: 'Owner',
      color: '#2563eb',
      connectedAt: '2026-12-12T00:00:00.000Z',
      status: 'active',
    };
    let resolveSignIn!: (account: CalendarAccount) => void;
    handlers.set('startCalendarSignIn', () => new Promise<CalendarAccount>((resolve) => { resolveSignIn = resolve; }));
    await mount();

    let signInPromise!: Promise<void>;
    await act(async () => {
      signInPromise = current.startCalendarSignIn('google');
      await flushPromises();
    });
    expect(current.calendarSignInState.status).toBe('authorizing');

    await act(async () => {
      eventListeners.get('calendar-sign-in-progress')?.({ payload: { provider: 'google', phase: 'completing' } });
      await flushPromises();
    });
    expect(current.calendarSignInState).toEqual({ status: 'completing', provider: 'google' });

    await act(async () => current.cancelCalendarSignIn());
    expect(current.calendarSignInState.status).toBe('completing');
    expect(calls.some(({ name }) => name === 'cancelCalendarSignIn')).toBe(false);

    await act(async () => {
      resolveSignIn(completedAccount);
      await signInPromise;
    });
    expect(current.calendarSignInState.status).toBe('success');
  });

  test('keeps sign-in errors visible and cancellation returns to idle', async () => {
    handlers.set('startCalendarSignIn', () => { throw new Error('Provider rejected the request'); });
    await mount();
    await act(async () => current.startCalendarSignIn('microsoft'));
    expect(current.calendarSignInState).toMatchObject({ status: 'error', provider: 'microsoft', error: 'Provider rejected the request' });
    await act(async () => current.cancelCalendarSignIn());
    expect(current.calendarSignInState).toEqual({ status: 'idle' });
    expect(calls.some(({ name }) => name === 'cancelCalendarSignIn')).toBe(true);
  });

  test('rolls a failed sign-out back and clears the final account after a successful sign-out', async () => {
    await mount([account]);
    handlers.set('signOutCalendar', () => { throw new Error('Network unavailable'); });
    await act(async () => current.signOutCalendarAccount(account.id));
    expect(current.calendarAccounts as any).toEqual([account]);
    expect(current.toasts.some(({ title }) => title === 'Failed to sign out')).toBe(true);

    handlers.set('signOutCalendar', () => undefined);
    await act(async () => current.signOutCalendarAccount(account.id));
    expect(current.calendarAccounts).toEqual([]);
    expect(current.currentScreen).toBe('home');
  });
});

describe('meeting CRUD and summary state', () => {
  test('refreshes meetings and preserves a cached transcript when the backend omits it', async () => {
    const existing = defaultMeeting();
    handlers.set('getMeetings', () => [existing]);
    await mount();
    expect(current.activeMeeting?.id).toBe(existing.id);
    handlers.set('getMeetings', () => [{ ...existing, title: 'Renamed remotely', transcript: [], summary: { template: 'Notes' } }]);
    await act(async () => current.refreshMeetings());
    expect(current.meetings[0].title).toBe('Renamed remotely');
    expect(current.activeMeeting?.transcript).toEqual(existing.transcript);
    expect(current.activeMeeting?.summary as any).toEqual({ template: 'Notes' });
    expect(current.activeMeeting?.summaryStatus).toBe('completed');
  });

  test('selects a meeting and reconciles its full transcript and summary', async () => {
    const compact = { ...defaultMeeting(), transcript: [], duration: '00:00' };
    handlers.set('getMeetings', () => [compact]);
    handlers.set('getMeeting', () => ({ ...compact, transcript: defaultMeeting().transcript, duration: '02:30', summary: { template: 'Standard' } }));
    await mount();
    await act(async () => current.selectMeeting(compact as any));
    await flushPromises();
    expect(current.currentScreen).toBe('notes');
    expect(current.activeMeeting?.duration).toBe('02:30');
    expect(current.activeMeeting?.summaryStatus).toBe('completed');
  });

  test('renames a meeting after cleaning controls and whitespace, then updates pin state', async () => {
    const meeting = defaultMeeting();
    handlers.set('getMeetings', () => [meeting]);
    handlers.set('updateMeeting', (_id, updates) => ({ ...meeting, ...(updates as object) }));
    await mount();
    await act(async () => current.openRenameModal(meeting as any));
    await act(async () => current.confirmRenameMeeting('  Q1\n Planning\t '));
    expect(current.meetings[0].title).toBe('Q1 Planning');
    expect(current.modals.rename).toBe(false);
    expect(calls.find(({ name }) => name === 'updateMeeting')?.args[1]).toEqual({ title: 'Q1 Planning' });
    await act(async () => current.togglePinMeeting(meeting.id));
    expect(current.meetings[0].isPinned).toBe(true);
  });

  test('opens delete confirmation and removes the active meeting', async () => {
    const first = defaultMeeting('meeting-1', 'First');
    const second = defaultMeeting('meeting-2', 'Second');
    handlers.set('getMeetings', () => [first, second]);
    await mount();
    await act(async () => current.deleteMeeting(first.id));
    expect(current.meetingToDelete?.id).toBe(first.id);
    expect(current.modals.delete).toBe(true);
    await act(async () => current.confirmDeleteMeeting());
    expect(current.meetings.map(({ id }) => id)).toEqual([second.id]);
    expect(current.activeMeeting?.id).toBe(second.id);
    expect(current.currentScreen).toBe('home');
  });

  test('returns false for absent summary history and safely ignores summary edits without a summary', async () => {
    await mount();
    expect(current.hasPreviousSummary()).toBe(false);
    expect(await current.restorePreviousSummary()).toBe(false);
    await act(async () => current.updateActiveSummary({ template: 'Changed' }));
    expect(calls.some(({ name }) => name === 'saveMeetingSummary')).toBe(false);
  });

  test('guards MOM generation for missing transcripts and an unavailable model', async () => {
    handlers.set('getSettings', () => ({
      settings: { ...defaultSettings, activeAIProvider: 'ollama', selectedModel: 'llama3', aiProviders: {} },
      storageStats: defaultStorageStats,
    }));
    await mount();
    let result: unknown;
    await act(async () => { result = await current.generateMom('missing'); });
    expect(result).toBeNull();
    expect(current.toasts.some((toast) => toast.title === 'Meeting not found')).toBe(true);

    const noTranscript = { ...defaultMeeting('empty-transcript'), transcript: [] };
    await act(async () => { result = await current.generateMom(noTranscript.id, undefined, { targetMeeting: noTranscript }); });
    expect(result).toBeNull();
    expect(current.toasts.some((toast) => toast.title === 'No speech transcript')).toBe(true);

    const modelNotReady = defaultMeeting('model-not-ready');
    await act(async () => { result = await current.generateMom(modelNotReady.id, undefined, { targetMeeting: modelNotReady }); });
    expect(result).toBeNull();
    expect(current.currentScreen).toBe('settings');
    expect(current.settingsTab).toBe('model');
    expect(calls.some(({ name }) => name === 'summarize')).toBe(false);
  });

  test('generates a new MOM and can restore the saved previous summary', async () => {
    const previous = momSummary({ template: 'Old format', summary: 'Original notes' });
    const existing = { ...defaultMeeting(), summary: previous, templateId: 'standard' };
    const generated = momSummary({
      template: 'Standard', templateId: 'standard', templateName: 'Standard',
      summary: 'Updated notes', sectionsData: { decisions: ['Ship'] },
    });
    handlers.set('getMeetings', () => [existing]);
    handlers.set('getSettings', () => ({
      settings: {
        ...defaultSettings,
        activeAIProvider: 'builtin-ai',
        aiProviders: { 'builtin-ai': { status: 'connected' } },
      },
      storageStats: defaultStorageStats,
    }));
    handlers.set('summarize', () => generated);
    await mount();

    let result: unknown;
    await act(async () => { result = await current.generateMom(existing.id, 'standard'); });
    expect(result).toEqual(generated);
    expect(current.activeMeeting?.summary).toEqual(generated);
    expect(current.activeMeeting?.summaryStatus).toBe('completed');
    expect(calls.find(({ name }) => name === 'summarize')?.args[0]).toMatchObject({
      meetingId: existing.id, templateId: 'standard', template: 'Standard', agentId: 'mom_synthesis',
    });
    expect(current.hasPreviousSummary(existing.id)).toBe(true);

    await act(async () => { expect(await current.restorePreviousSummary(existing.id)).toBe(true); });
    expect(current.activeMeeting?.summary).toEqual(previous);
    expect(current.hasPreviousSummary(existing.id)).toBe(false);
    expect(calls.filter(({ name }) => name === 'saveMeetingSummary')).toHaveLength(2);
  });

  test('preserves an existing MOM when generation fails and clears the in-flight state', async () => {
    const existing = { ...defaultMeeting(), summary: momSummary({ template: 'Previous', summary: 'Keep this' }) };
    handlers.set('getMeetings', () => [existing]);
    handlers.set('getSettings', () => ({
      settings: {
        ...defaultSettings,
        activeAIProvider: 'builtin-ai',
        aiProviders: { 'builtin-ai': { status: 'connected' } },
      },
      storageStats: defaultStorageStats,
    }));
    handlers.set('summarize', () => { throw new Error('provider offline'); });
    await mount();

    let result: unknown;
    await act(async () => { result = await current.generateMom(existing.id); });
    expect(result).toBeNull();
    expect(current.activeMeeting?.summary).toEqual(existing.summary);
    expect(current.isGeneratingSummary).toBe(false);
    expect(current.toasts.some((toast: any) => toast.title === 'Generation failed')).toBe(true);
  });

  test('persists active meeting and MOM edits, and keeps silent and error updates isolated', async () => {
    const summary = momSummary({ summary: 'Original meeting notes' });
    const meeting = { ...defaultMeeting('editable-meeting'), summary };
    handlers.set('getMeetings', () => [meeting]);
    await mount();

    await act(async () => current.updateActiveMeeting({ title: 'Updated planning' }));
    expect(current.activeMeeting?.title).toBe('Updated planning');
    expect(current.meetings[0].title).toBe('Updated planning');
    expect(current.toasts.some(toast => toast.title === 'Saved')).toBe(true);

    await act(async () => current.updateActiveMeeting({ transcript: [{ text: 'Locally amended transcript' }] as any, duration: '01:30' }, true, meeting.id, true));
    expect(calls.filter(call => call.name === 'updateMeeting')).toHaveLength(1);
    expect(current.activeMeeting?.duration).toBe('01:30');

    handlers.set('updateMeeting', () => { throw new Error('Meeting store read-only'); });
    await act(async () => current.updateActiveMeeting({ title: 'Cannot save' }));
    expect(current.toasts.some(toast => toast.title === 'Save failed' && toast.subtitle === 'Meeting store read-only')).toBe(true);
    const toastCount = current.toasts.length;
    await act(async () => current.updateActiveMeeting({ title: 'Silent retry' }, true));
    expect(current.toasts).toHaveLength(toastCount);

    await act(async () => current.updateActiveSummary({ summary: 'Edited notes' }));
    expect(current.activeMeeting?.summary?.summary).toBe('Edited notes');
    handlers.set('saveMeetingSummary', () => { throw new Error('Summary store unavailable'); });
    await act(async () => current.updateActiveSummary({ summary: 'Retry notes' }));
    expect(current.toasts.some(toast => toast.title === 'Save failed' && toast.subtitle === 'Summary store unavailable')).toBe(true);
  });
});

describe('models, templates, and recording controls', () => {
  test('handles native model progress, failures, completions, built-in readiness, and listener cleanup', async () => {
    const whisper = { id: 'whisper-base', name: 'Whisper Base', status: 'not_downloaded' };
    const parakeet = { id: 'parakeet-tdt-0.6b-v3-int8', name: 'Parakeet', status: 'not_downloaded' };
    handlers.set('getTranscriptionModels', () => ({ models: [whisper, parakeet], activeModel: whisper }));
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
    await mount();

    expect(eventListeners.size).toBe(8);
    await act(async () => {
      eventListeners.get('model-download-progress')?.({ payload: { modelName: 'base', progress: 37 } });
      eventListeners.get('parakeet-model-download-progress')?.({
        payload: { modelName: parakeet.id, progress: 63, downloaded_mb: 126, total_mb: 200, speed_mbps: 2.5 },
      });
    });
    expect(current.transcriptionModels.find(({ id }) => id === whisper.id)).toMatchObject({
      status: 'downloading', downloadProgress: 37, downloadSpeed: '12.5 MB/s',
    });
    expect(current.transcriptionModels.find(({ id }) => id === parakeet.id)).toMatchObject({
      status: 'downloading', downloadProgress: 63, downloadedMB: 126, totalMB: 200, downloadSpeed: '2.5 MB/s',
    });
    expect(JSON.parse(storage.get('minomeet_download_state_whisper-base') || '{}')).toMatchObject({ downloadProgress: 37 });
    expect(JSON.parse(storage.get(`minomeet_download_state_${parakeet.id}`) || '{}')).toMatchObject({ downloadedMB: 126 });

    await act(async () => {
      eventListeners.get('model-download-error')?.({ payload: { modelName: 'base', error: 'Network interrupted' } });
    });
    expect(current.transcriptionModels.find(({ id }) => id === whisper.id)).toMatchObject({
      status: 'error', errorMessage: 'Network interrupted', downloadProgress: 0,
    });
    expect(storage.has('minomeet_download_state_whisper-base')).toBe(false);
    expect(current.toasts.some(({ title, type }) => title === 'Download failed' && type === 'error')).toBe(true);

    await act(async () => {
      eventListeners.get('parakeet-model-download-complete')?.({ payload: { modelName: parakeet.id } });
      eventListeners.get('builtin-ai-download-progress')?.({ payload: { status: 'completed', model: 'Qwen 3.5' } });
      await flushPromises();
    });
    expect(storage.has(`minomeet_download_state_${parakeet.id}`)).toBe(false);
    expect(current.toasts.some(({ title }) => title === 'Model Ready!')).toBe(true);
    expect(current.toasts.some(({ title, subtitle }) => title === 'AI Model Ready' && subtitle?.includes('Qwen 3.5') === true)).toBe(true);
    expect(calls.some(({ name }) => name === 'getTranscriptionEngineStatus')).toBe(true);

    await act(async () => renderer?.unmount());
    renderer = undefined;
    expect(eventListeners.size).toBe(0);
  });

  test('updates transcription model state for pause, resume, stop, delete, and selection', async () => {
    const model = { id: 'whisper-small', name: 'Whisper Small', status: 'downloading' };
    let selectedModel = model;
    handlers.set('getTranscriptionModels', () => ({ models: [selectedModel], activeModel: selectedModel }));
    await mount();
    await act(async () => {
      await current.pauseTranscriptionModel(model.id);
      await current.resumeTranscriptionModel(model.id);
      await current.stopTranscriptionModel(model.id);
    });
    expect(current.transcriptionModels[0].status).toBe('not_downloaded');
    handlers.set('selectTranscriptionModel', () => {
      selectedModel = { ...model, name: 'Whisper Base' };
      return selectedModel;
    });
    await act(async () => current.selectTranscriptionModel(model.id));
    expect(current.activeTranscriptionModel?.name).toBe('Whisper Base');
    await act(async () => current.deleteTranscriptionModel(model.id));
    expect(calls.filter(({ name }) => name === 'deleteTranscriptionModel')).toHaveLength(1);
  });

  test('reports native model download, control, selection, and package-install failures', async () => {
    const model = { id: 'whisper-small', name: 'Whisper Small', status: 'not_downloaded' };
    handlers.set('getTranscriptionModels', () => ({ models: [model], activeModel: model }));
    await mount();

    for (const command of [
      'downloadTranscriptionModel', 'pauseTranscriptionModel', 'resumeTranscriptionModel',
      'stopTranscriptionModel', 'deleteTranscriptionModel', 'selectTranscriptionModel',
    ]) {
      handlers.set(command, () => { throw new Error(`${command} unavailable`); });
    }
    await act(async () => {
      await current.downloadTranscriptionModel(model.id);
      await current.pauseTranscriptionModel(model.id);
      await current.resumeTranscriptionModel(model.id);
      await current.stopTranscriptionModel(model.id);
      await current.deleteTranscriptionModel(model.id);
      await current.selectTranscriptionModel(model.id);
    });
    expect(current.transcriptionModels[0]).toMatchObject({ status: 'error', errorMessage: 'downloadTranscriptionModel unavailable' });
    for (const title of ['Download failed', 'Failed to pause download', 'Failed to resume download', 'Failed to stop download', 'Failed to delete model', 'Failed to select model']) {
      expect(current.toasts.some((toast) => toast.title === title)).toBe(true);
    }

    handlers.set('installPythonPackages', () => ({ success: false, output: '' }));
    await act(async () => current.installPythonPackages());
    expect(current.toasts.some((toast) => toast.title === 'Installation Note' && toast.subtitle === 'Check terminal output')).toBe(true);
    handlers.set('installPythonPackages', () => { throw new Error('installer unavailable'); });
    await act(async () => current.installPythonPackages());
    expect(current.toasts.some((toast) => toast.title === 'Installation error' && toast.subtitle === 'installer unavailable')).toBe(true);
  });

  test('creates, updates, deletes, and selects a default template', async () => {
    await mount();
    const created = { id: 'custom-1', name: 'Sprint', sections: [] };
    handlers.set('createTemplate', () => created);
    let createdResult: unknown;
    await act(async () => { createdResult = await current.createTemplate({ name: 'Sprint' } as any); });
    expect(createdResult).toEqual(created);
    handlers.set('updateTemplate', (_id, updates) => ({ ...created, ...(updates as object) }));
    let updatedResult: unknown;
    await act(async () => { updatedResult = await current.updateTemplate(created.id, { name: 'Sprint Review' } as any); });
    expect(updatedResult).toMatchObject({ name: 'Sprint Review' });
    await flushPromises();
    expect(current.templates.find(({ id }) => id === created.id)?.name).toBe('Sprint Review');
    let deleted: boolean | undefined;
    await act(async () => { deleted = await current.deleteTemplate(created.id); });
    expect(deleted).toBe(true);
    handlers.set('setDefaultTemplate', () => ({ id: 'standard', name: 'Standard' }));
    await act(async () => current.setDefaultTemplate('standard'));
    expect(current.templates.every(({ isDefault }) => isDefault === (current.templates[0].id === 'standard'))).toBe(true);
  });

  test('saves a blank meeting title using its suggested default and preserves the no-summary choice', async () => {
    await mount();
    await act(async () => current.openNameMeetingModal({
      meetingId: 'named-meeting', defaultTitle: 'Planning follow-up', transcript: [], duration: '00:35', shouldAutoSummarize: true,
    }));
    await act(async () => current.confirmNameMeeting('   ', { autoSummarize: false }));
    expect(current.currentScreen).toBe('notes');
    expect(current.modals.nameMeeting).toBe(false);
    expect(current.meetings[0].title).toBe('Planning follow-up');
    expect(calls.find(({ name }) => name === 'updateMeeting')?.args).toEqual(['named-meeting', { title: 'Planning follow-up' }]);
    expect(calls.some(({ name }) => name === 'summarize')).toBe(false);

    await act(async () => current.openNameMeetingModal({
      meetingId: 'another-meeting', defaultTitle: 'Suggested title', transcript: [], duration: '00:10', shouldAutoSummarize: false,
    }));
    await act(async () => current.skipNameMeeting());
    expect(current.meetings.some(({ id, title }) => id === 'another-meeting' && title === 'Suggested title')).toBe(true);
  });

  test('shows recovery messages for failed title, meeting, template, settings, and storage operations', async () => {
    const meeting = defaultMeeting('failure-target', 'Failure target');
    handlers.set('getMeetings', () => [meeting]);
    await mount();

    handlers.set('updateMeeting', () => { throw new Error('title write failed'); });
    await act(async () => current.openNameMeetingModal({
      meetingId: meeting.id, defaultTitle: 'Failure target', transcript: [], duration: '00:10', shouldAutoSummarize: false,
    }));
    await act(async () => current.confirmNameMeeting('Updated target'));
    expect(current.toasts.some(({ title, subtitle }) => title === 'Failed to save meeting title' && subtitle === 'title write failed')).toBe(true);

    handlers.set('deleteMeeting', () => { throw new Error('delete blocked'); });
    await act(async () => current.openDeleteModal(meeting));
    await act(async () => current.confirmDeleteMeeting());
    expect(current.toasts.some(({ title }) => title === 'Delete failed')).toBe(true);

    handlers.set('createTemplate', () => { throw new Error('template create blocked'); });
    handlers.set('updateTemplate', () => { throw new Error('template update blocked'); });
    handlers.set('deleteTemplate', () => { throw new Error('template delete blocked'); });
    handlers.set('setDefaultTemplate', () => { throw new Error('default template blocked'); });
    await act(async () => {
      await current.createTemplate({ name: 'Broken template' });
      await current.updateTemplate('standard', { name: 'Changed' });
      expect(await current.deleteTemplate('standard')).toBe(false);
      await current.setDefaultTemplate('standard');
    });
    expect(current.toasts.some(({ title }) => title === 'Failed to create template')).toBe(true);
    expect(current.toasts.some(({ title }) => title === 'Failed to update template')).toBe(true);
    expect(current.toasts.some(({ title }) => title === 'Failed to delete template')).toBe(true);
    expect(current.toasts.some(({ title }) => title === 'Failed to set default template')).toBe(true);

    handlers.set('updateSettings', () => { throw new Error('settings unavailable'); });
    handlers.set('openFolder', () => { throw new Error('folder unavailable'); });
    handlers.set('purgeRecordings', () => { throw new Error('purge unavailable'); });
    await act(async () => {
      await current.updateSettings({ theme: 'dark' } as any);
      await current.openStorageFolder();
      await current.purgeOldRecordings(7);
    });
    expect(current.toasts.some(({ title }) => title === 'Failed to update settings')).toBe(true);
    expect(current.toasts.some(({ title }) => title === 'Could not open folder')).toBe(true);
    expect(current.toasts.some(({ title }) => title === 'Purge Failed')).toBe(true);
  });

  test('rolls a failed recording start back to home and resets recording state', async () => {
    speechMock.startCapture = async () => { throw new Error('No microphone'); };
    await mount();
    let startError: unknown;
    await act(async () => {
      try {
        await current.startRecording('mic');
      } catch (error) {
        startError = error;
      }
    });
    expect(startError).toBeInstanceOf(Error);
    expect((startError as Error).message).toBe('No microphone');
    expect(current.isRecording).toBe(false);
    expect(current.currentScreen).toBe('home');
    speechMock.startCapture = async () => ({ success: false, hasSystemAudio: false });
  });

  test('returns to home when capture starts without an audio device and cleans up timers', async () => {
    speechMock.startCapture = async () => ({ success: false, hasSystemAudio: false });
    await mount();
    await act(async () => current.startRecording('system'));
    expect(current.isRecording).toBe(false);
    expect(current.currentScreen).toBe('home');
    expect(current.toasts.some((toast) => toast.title === 'Failed to start recording')).toBe(false);
    speechMock.startCapture = async () => ({ success: false, hasSystemAudio: false });
  });

  test('asks for a title after recording when the naming preference is enabled', async () => {
    handlers.set('getSettings', () => ({
      settings: { ...defaultSettings, askToNameMeetings: true, autoSummaryOnConclude: false },
      storageStats: defaultStorageStats,
    }));
    (speechMock as any).startCapture = async () => ({ success: true, hasSystemAudio: false });
    (speechMock as any).stopCapture = async () => null;
    await mount();
    await act(async () => {
      await current.startRecording('mic', 'Weekly review');
      await current.stopRecording();
    });
    expect(current.activeMeeting?.title).toBe('Weekly review');
    expect(current.modals.nameMeeting).toBe(true);
    expect(current.currentScreen).toBe('recording');
    expect(current.toasts.some((toast) => toast.title === 'Transcription Complete')).toBe(true);
    (speechMock as any).startCapture = async () => ({ success: false, hasSystemAudio: false });
    (speechMock as any).stopCapture = async () => null;
  });

  test('records transcript callbacks, saves audio, and persists the finished meeting', async () => {
    handlers.set('getSettings', () => ({
      settings: {
        ...defaultSettings,
        saveAudio: true,
        audioFormat: 'wav',
        askToNameMeetings: false,
      },
      storageStats: defaultStorageStats,
    }));

    let finalSegment: ((line: any, meta?: any) => void) | undefined;
    let partialSegment: ((text: string, meta?: any) => void) | undefined;
    let uploadedName = '';
    (speechMock as any).startCapture = async (
      onFinal: (line: any, meta?: any) => void,
      _source: unknown,
      _device: unknown,
      onPartial: (text: string, meta?: any) => void,
    ) => {
      finalSegment = onFinal;
      partialSegment = onPartial;
      return { success: true, hasSystemAudio: true };
    };
    (speechMock as any).stopCapture = async () => new Blob(['wave-data'], { type: 'audio/wav' });
    handlers.set('uploadAudio', async (file: File) => {
      uploadedName = file.name;
      return { filePath: 'recordings/meeting.wav' };
    });

    await mount();
    await act(async () => current.startRecording('mic', 'Sprint planning'));
    expect(current.isRecording).toBe(true);
    expect(current.currentScreen).toBe('recording');

    await act(async () => {
      partialSegment?.('Later microphone draft', {
        segmentId: 'preview-mic', sequenceId: 9, time: '00:08', startMs: 8000,
        source: 'Microphone', revision: 1,
      });
      partialSegment?.('Earlier system draft', {
        segmentId: 'preview-system', sequenceId: 8, time: '00:01', startMs: 1000,
        source: 'System Audio', revision: 1,
      });
    });
    expect(current.interimLines.map(({ segmentId }) => segmentId)).toEqual(['preview-system', 'preview-mic']);
    expect(current.interimLine?.segmentId).toBe('preview-mic');
    expect(current.interimTranscript).toBe('Later microphone draft');

    await act(async () => {
      finalSegment?.({
        id: 'preview-system', sequenceId: 8, time: '00:01', speaker: 'Ari',
        text: 'Review the launch plan.', startMs: 1000, endMs: 2500,
      }, { source: 'System Audio', revision: 1 });
      finalSegment?.({
        id: 'preview-mic', sequenceId: 9, time: '00:08', speaker: 'You',
        text: 'The first microphone sentence.', startMs: 8000, endMs: 10_000,
      }, { source: 'Microphone', revision: 1 });
      finalSegment?.({
        id: 'preview-mic', sequenceId: 9, time: '00:08', speaker: 'You',
        text: 'The corrected microphone sentence.', startMs: 8000, endMs: 10_000,
      }, { source: 'Microphone', revision: 2, replaced: true });
      finalSegment?.({
        id: 'preview-mic', sequenceId: 9, time: '00:08', speaker: 'You',
        text: 'Stale transcription must not overwrite the final.', startMs: 8000, endMs: 10_000,
      }, { source: 'Microphone', revision: 1 });
    });
    expect(current.liveTranscript.map(({ id }) => id)).toEqual(['preview-system', 'preview-mic']);
    expect(current.liveTranscript[1].text).toBe('The corrected microphone sentence.');
    expect(current.interimTranscript).toBe('');
    expect(current.interimLines).toEqual([]);

    await act(async () => current.stopRecording());
    expect(current.isRecording).toBe(false);
    expect(current.interimTranscript).toBe('');
    expect(current.activeMeeting?.title).toBe('Sprint planning');
    expect(current.activeMeeting?.transcript.map(({ text }) => text)).toEqual([
      'Review the launch plan.',
      'The corrected microphone sentence.',
    ]);
    expect(uploadedName).toMatch(/\.wav$/);
    expect(calls.find(({ name }) => name === 'createMeeting')?.args[0]).toMatchObject({
      title: 'Sprint planning',
      audioPath: 'recordings/meeting.wav',
      autoSummarize: false,
      transcript: [
        { id: 'preview-system', text: 'Review the launch plan.' },
        { id: 'preview-mic', text: 'The corrected microphone sentence.' },
      ],
    });
    expect(calls.some(({ name, args }) => name === 'updateMeeting' && (args[1] as any)?.summaryStatus === 'not_generated')).toBe(true);

    (speechMock as any).startCapture = async () => ({ success: false, hasSystemAudio: false });
    (speechMock as any).stopCapture = async () => null;
  });

  test('auto-generates notes after a successful recording stop when that preference is enabled', async () => {
    handlers.set('getSettings', () => ({
      settings: { ...defaultSettings, autoSummaryOnConclude: true },
      storageStats: defaultStorageStats,
    }));
    (speechMock as any).startCapture = async () => ({ success: true, hasSystemAudio: false });
    let created: Meeting | undefined;
    handlers.set('createMeeting', (input) => {
      created = { ...defaultMeeting('auto-summary-meeting'), ...(input as object) } as Meeting;
      return created;
    });
    const generated = momSummary({ summary: 'The meeting notes are ready.' });
    handlers.set('summarize', () => generated);
    handlers.set('updateMeeting', (_id, updates) => ({ ...created, ...(updates as object) }));

    await mount();
    await act(async () => current.startRecording('system'));
    await act(async () => current.stopRecording());

    expect(calls.find(({ name }) => name === 'summarize')?.args[0]).toMatchObject({
      title: created?.title,
      agentId: 'mom_synthesis',
      transcript: [{ text: 'Meeting discussion session concluded.' }],
    });
    expect(current.activeMeeting?.summary).toEqual(generated);
    expect(current.activeMeeting?.summaryStatus).toBe('completed');
    expect(current.isGeneratingSummary).toBe(false);
    expect(current.toasts.some(({ title }) => title === 'Summary generated successfully!')).toBe(true);
  });

  test('cancels a recording without creating a meeting', async () => {
    await mount();
    await act(async () => {
      await current.startRecording('mic');
      await current.cancelRecording();
    });
    expect(current.isRecording).toBe(false);
    expect(current.liveTranscript).toEqual([]);
    expect(current.currentScreen).toBe('home');
    expect(calls.some(({ name }) => name === 'createMeeting')).toBe(false);
  });

  test('updates settings, refreshes storage, and operates on recording folders', async () => {
    await mount();
    handlers.set('updateSettings', (updates) => ({ ...defaultSettings, ...(updates as object) }));
    await act(async () => {
      await current.updateSettings({ storagePath: '/tmp/recordings' } as any);
      await current.openStorageFolder('/tmp/recordings');
      await current.purgeOldRecordings(30);
    });
    expect(current.settings?.storagePath).toBe('/tmp/recordings');
    expect(calls.some(({ name, args }) => name === 'openFolder' && args[0] === '/tmp/recordings')).toBe(true);
    expect(calls.some(({ name, args }) => name === 'purgeRecordings' && args[0] === 30)).toBe(true);
  });
});

describe('interpreter session controls', () => {
  test('starts a session, applies a safe direction and toggles pause, mute and gains', async () => {
    await mount();
    const config = {
      direction: 'incoming' as const,
      participantLanguage: 'es',
      myLanguage: 'en',
      enableIncomingVoice: true,
      enableOutgoingVoice: true,
      masterVolume: 0.8,
      audioDucking: true,
    } as any;
    await act(async () => current.startInterpreter(config));
    await flushPromises();
    expect(current.interpreterSessionId).toBe('session-1');
    expect(current.isInterpreterActive).toBe(true);
    expect(current.interpreterConfig?.enableOutgoingVoice).toBe(false);
    const segment = {
      segmentId: 'segment-1',
      sessionId: 'session-1',
      streamId: 'incoming',
      direction: 'incoming' as const,
      sequenceNumber: 1,
      revision: 1,
      configuredSourceLanguage: 'es',
      targetLanguage: 'en',
      originalText: 'Buenos días',
      translatedText: 'Good morning',
      startTimeMs: 100,
      endTimeMs: 500,
      translationStatus: 'failed',
      isFinal: true,
    };
    await act(async () => {
      eventListeners.get('interpreter-transcript')?.({ payload: { segment } });
      eventListeners.get('interpreter-diagnostics')?.({
        payload: { state: 'active', sessionId: 'session-1', micFramesReceived: 4 } as any,
      });
    });
    expect(current.interpreterSegments).toEqual([segment]);
    expect(current.interpreterDiagnostics).toMatchObject({ state: 'active', micFramesReceived: 4 });
    await act(async () => eventListeners.get('interpreter-transcript')?.({
      payload: { segment: { ...segment, segmentId: 'stale', sessionId: 'old-session' } },
    }));
    expect(current.interpreterSegments).toHaveLength(1);
    await act(async () => {
      await current.toggleInterpreterPause();
      await current.toggleIncomingMute();
      await current.toggleOutgoingMute();
      await current.switchInterpreterDirection('subtitles_only');
      await current.updateLiveInterpreterGains(0.6, 0.7);
    });
    expect(current.isInterpreterPaused).toBe(true);
    expect(current.isIncomingMuted).toBe(true);
    expect(current.isOutgoingMuted).toBe(true);
    expect(current.interpreterConfig?.direction).toBe('subtitles_only');
    expect(current.interpreterConfig?.incomingTranslatedVolume).toBe(0.7);
    await act(async () => current.cancelRecording());
    expect(current.isInterpreterActive).toBe(false);
  });
});
