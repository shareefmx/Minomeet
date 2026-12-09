// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const invoked: Array<{ command: string; args?: Record<string, unknown> }> = [];
const invokeFailures = new Set<string>();
const invokeResults = new Map<string, unknown>();
const serviceCalls: string[] = [];
const toastErrors: Array<{ message: string; options?: Record<string, unknown> }> = [];
const betaSaves: unknown[] = [];
const dispatchedEvents: Event[] = [];
let savedModel: Record<string, unknown> | null = { provider: 'openai', model: 'gpt-4o', whisperModel: 'tiny' };
let transcriptConfig: Record<string, unknown> | null = { provider: 'parakeet', model: 'parakeet-test', apiKey: 'transcript-key' };
let customConfig: Record<string, unknown> | null = null;
let recordingPrefs: Record<string, unknown> | null = { preferred_mic_device: 'mic-1', preferred_system_device: 'loopback-1' };
let serviceFailures = new Set<string>();
let unlistenCount = 0;
let modelConfigListener: ((event: { payload: Record<string, unknown> }) => void) | null = null;

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  invoked.push({ command, args });
  if (invokeFailures.has(command)) throw new Error(`invoke failed: ${command}`);
  if (command === 'api_get_api_key') return `${String(args?.provider)}-key` as T;
  return invokeResults.get(command) as T;
}

const configService = {
  async getTranscriptConfig() {
    serviceCalls.push('getTranscriptConfig');
    if (serviceFailures.has('transcript')) throw new Error('transcript service failed');
    return transcriptConfig;
  },
  async getModelConfig() {
    serviceCalls.push('getModelConfig');
    if (serviceFailures.has('model')) throw new Error('model service failed');
    return savedModel;
  },
  async getCustomOpenAIConfig() {
    serviceCalls.push('getCustomOpenAIConfig');
    if (serviceFailures.has('custom')) throw new Error('custom service failed');
    return customConfig;
  },
  async getRecordingPreferences() {
    serviceCalls.push('getRecordingPreferences');
    if (serviceFailures.has('recording')) throw new Error('recording preferences failed');
    return recordingPrefs;
  },
};

mock.module('@tauri-apps/api/core', () => ({ invoke }));
mock.module('@tauri-apps/api/event', () => ({
  listen: async (_event: string, listener: (event: { payload: Record<string, unknown> }) => void) => {
    modelConfigListener = listener;
    return () => { unlistenCount += 1; };
  },
}));
mock.module('@/services/configService', () => ({ configService }));
mock.module('@/lib/analytics', () => ({ default: {
  async track() { return undefined; },
} }));
mock.module('sonner', () => ({
  toast: { error: (message: string, options?: Record<string, unknown>) => toastErrors.push({ message, options }) },
}));
mock.module('@/types/betaFeatures', () => ({
  loadBetaFeatures: () => ({ importAndRetranscribe: true }),
  saveBetaFeatures: (features: unknown) => betaSaves.push(features),
}));

const { ConfigProvider, useConfig } = await import('../../src/contexts/ConfigContext');

const originalLocalStorage = globalThis.localStorage;
const originalWindow = globalThis.window;
const originalConsole = { log: console.log, error: console.error };
let renderer: ReactTestRenderer | null = null;
let config: ReturnType<typeof useConfig>;
let localValues: Map<string, string>;

function installBrowserStorage() {
  localValues = new Map<string, string>();
  const storage: Storage = {
    get length() { return localValues.size; },
    clear() { localValues.clear(); },
    getItem(key) { return localValues.get(key) ?? null; },
    key(index) { return [...localValues.keys()][index] ?? null; },
    removeItem(key) { localValues.delete(key); },
    setItem(key, value) { localValues.set(key, String(value)); },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      dispatchEvent: (event: Event) => { dispatchedEvents.push(event); return true; },
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    },
  });
}

function notificationSettings(recordingNotifications: boolean) {
  return {
    recording_notifications: recordingNotifications,
    time_based_reminders: false,
    meeting_reminders: false,
    respect_do_not_disturb: false,
    notification_sound: false,
    system_permission_granted: true,
    consent_given: true,
    manual_dnd_mode: false,
    notification_preferences: {
      show_recording_started: true,
      show_recording_stopped: true,
      show_recording_paused: true,
      show_recording_resumed: true,
      show_transcription_complete: true,
      show_meeting_reminders: true,
      show_system_errors: true,
      meeting_reminder_minutes: [5],
    },
  };
}

async function mountProvider() {
  function CaptureConfig() {
    config = useConfig();
    return null;
  }
  await act(async () => {
    renderer = create(React.createElement(ConfigProvider, null, React.createElement(CaptureConfig)));
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  await act(async () => { await Promise.resolve(); });
}

beforeEach(() => {
  invoked.length = 0;
  invokeFailures.clear();
  invokeResults.clear();
  serviceCalls.length = 0;
  toastErrors.length = 0;
  betaSaves.length = 0;
  dispatchedEvents.length = 0;
  serviceFailures = new Set();
  unlistenCount = 0;
  modelConfigListener = null;
  savedModel = { provider: 'openai', model: 'gpt-4o', whisperModel: 'tiny' };
  transcriptConfig = { provider: 'parakeet', model: 'parakeet-test', apiKey: 'transcript-key' };
  customConfig = null;
  recordingPrefs = { preferred_mic_device: 'mic-1', preferred_system_device: 'loopback-1' };
  console.log = () => undefined;
  console.error = () => undefined;
  installBrowserStorage();
  invokeResults.set('get_ollama_models', [{ name: 'llama3.2:latest', id: 'llama3.2:latest', size: '2GB', modified: 'now' }]);
  invokeResults.set('get_notification_settings', notificationSettings(true));
  invokeResults.set('get_database_directory', '/data/db');
  invokeResults.set('whisper_get_models_directory', '/data/models');
  invokeResults.set('get_default_recordings_folder_path', '/data/recordings');
});

afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = null;
  console.log = originalConsole.log;
  console.error = originalConsole.error;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: originalLocalStorage });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: originalWindow });
});

describe('ConfigProvider initialization and preference updates', () => {
  it('loads model, transcript, provider-key, device and model-event state and persists UI changes', async () => {
    await mountProvider();
    expect(config.isModelConfigLoading).toBe(false);
    expect(config.modelConfig).toMatchObject({ provider: 'openai', model: 'gpt-4o', whisperModel: 'tiny' });
    expect(config.transcriptModelConfig).toMatchObject({ provider: 'parakeet', model: 'parakeet-test', apiKey: 'transcript-key' });
    expect(config.providerApiKeys).toEqual({ claude: 'claude-key', groq: 'groq-key', openai: 'openai-key', openrouter: 'openrouter-key' });
    expect(config.models[0].name).toBe('llama3.2:latest');
    expect(config.modelOptions.openai).toEqual(['gpt-4', 'gpt-4-turbo', 'gpt-3.5-turbo']);
    expect(config.selectedDevices).toEqual({ micDevice: 'mic-1', systemDevice: 'loopback-1' });
    expect(JSON.parse(localValues.get('providerModelMap')!)).toEqual({ openai: 'gpt-4o' });
    expect(modelConfigListener).toBeDefined();

    await act(async () => config.setSelectedLanguage('es'));
    expect(config.selectedLanguage).toBe('es');
    expect(localValues.get('primaryLanguage')).toBe('es');
    expect(invoked).toContainEqual({ command: 'set_language_preference', args: { language: 'es' } });

    await act(async () => config.toggleConfidenceIndicator(false));
    expect(config.showConfidenceIndicator).toBe(false);
    expect(localValues.get('showConfidenceIndicator')).toBe('false');
    expect((dispatchedEvents[0] as CustomEvent).detail).toBe(false);
    await act(async () => config.toggleIsAutoSummary(true));
    expect(config.isAutoSummary).toBe(true);
    expect(localValues.get('isAutoSummary')).toBe('true');

    await act(async () => config.toggleBetaFeature('importAndRetranscribe', false));
    expect(config.betaFeatures.importAndRetranscribe).toBe(false);
    expect(betaSaves.at(-1)).toMatchObject({ importAndRetranscribe: false });
    await act(async () => config.updateProviderApiKey('groq', 'new-groq-key'));
    expect(config.providerApiKeys.groq).toBe('new-groq-key');
    await act(async () => config.setModelConfig(prev => ({ ...prev, model: 'gpt-4.1' })));
    expect(config.modelConfig.model).toBe('gpt-4.1');

    await act(async () => modelConfigListener!({ payload: { provider: 'groq', model: 'llama-3.3', apiKey: 'event-key' } }));
    expect(config.modelConfig).toMatchObject({ provider: 'groq', model: 'llama-3.3', apiKey: 'event-key' });
    expect(config.providerApiKeys.groq).toBe('event-key');

    await act(async () => renderer!.unmount());
    renderer = null;
    expect(unlistenCount).toBe(1);
  });

  it('loads and caches notification and storage preferences and updates notifications', async () => {
    await mountProvider();
    expect(config.notificationSettings).toBeNull();
    await act(async () => config.loadPreferences());
    expect(config.notificationSettings).toMatchObject({ recording_notifications: true });
    expect(config.storageLocations).toEqual({ database: '/data/db', models: '/data/models', recordings: '/data/recordings' });
    const directoryCalls = invoked.filter(({ command }) => command === 'get_database_directory').length;
    await act(async () => config.loadPreferences());
    expect(invoked.filter(({ command }) => command === 'get_database_directory')).toHaveLength(directoryCalls);

    const update = notificationSettings(false);
    await act(async () => config.updateNotificationSettings(update));
    expect(config.notificationSettings).toEqual(update);
    expect(invoked).toContainEqual({ command: 'set_notification_settings', args: { settings: update } });
  });

  it('handles custom OpenAI config branches, missing config, and fallback keys', async () => {
    savedModel = { provider: 'custom-openai', model: 'fallback-model', whisperModel: 'base' };
    customConfig = {
      endpoint: 'https://api.example.test/v1', model: 'custom-model', apiKey: 'custom-key',
      maxTokens: 1234, temperature: 0.4, topP: 0.7,
    };
    await mountProvider();
    expect(config.modelConfig).toMatchObject({
      provider: 'custom-openai', model: 'custom-model', whisperModel: 'base',
      customOpenAIEndpoint: 'https://api.example.test/v1', customOpenAIApiKey: 'custom-key',
      maxTokens: 1234, temperature: 0.4, topP: 0.7,
    });
    expect(JSON.parse(localValues.get('providerModelMap')!)).toEqual({ 'custom-openai': 'custom-model' });
    expect(serviceCalls).toContain('getCustomOpenAIConfig');

    await act(async () => renderer!.unmount());
    renderer = null;
    serviceCalls.length = 0;
    customConfig = null;
    await mountProvider();
    expect(config.modelConfig.provider).toBe('custom-openai');
    expect(config.modelConfig.model).toBe('fallback-model');
  });

  it('contains startup failures, lazy-load failures and notification update errors, then permits retry', async () => {
    serviceFailures = new Set(['transcript', 'model', 'recording']);
    invokeFailures.add('get_ollama_models');
    invokeFailures.add('set_language_preference');
    invokeFailures.add('api_get_api_key');
    await mountProvider();
    expect(config.isModelConfigLoading).toBe(false);
    expect(config.error).toContain('invoke failed: get_ollama_models');
    expect(config.models).toEqual([]);
    expect(toastErrors).toContainEqual({ message: 'Could not load saved recording devices', options: { description: 'Error: recording preferences failed' } });

    await act(async () => config.setSelectedLanguage('fr'));
    invokeFailures.add('get_notification_settings');
    invokeFailures.add('get_database_directory');
    await act(async () => config.loadPreferences());
    expect(config.notificationSettings).toBeNull();
    expect(config.storageLocations).toBeNull();
    expect(config.isLoadingPreferences).toBe(false);

    invokeFailures.delete('get_database_directory');
    await act(async () => config.loadPreferences());
    expect(config.storageLocations?.database).toBe('/data/db');

    invokeFailures.add('set_notification_settings');
    await expect(config.updateNotificationSettings({} as never)).rejects.toThrow('set_notification_settings');
  });

  it('guards concurrent preference loads and tolerates absent initial config', async () => {
    savedModel = null;
    transcriptConfig = null;
    recordingPrefs = null;
    let resolveNotification!: (value: unknown) => void;
    invokeResults.set('get_notification_settings', new Promise(resolve => { resolveNotification = resolve; }));
    await mountProvider();
    expect(config.modelConfig.provider).toBe('ollama');
    expect(config.transcriptModelConfig.provider).toBe('parakeet');

    let firstLoad!: Promise<void>;
    await act(async () => {
      firstLoad = config.loadPreferences();
      await Promise.resolve();
      await config.loadPreferences();
    });
    expect(invoked.filter(({ command }) => command === 'get_notification_settings')).toHaveLength(1);
    resolveNotification(notificationSettings(false));
    await act(async () => firstLoad);
    expect(config.notificationSettings).toEqual(notificationSettings(false));
  });
});
