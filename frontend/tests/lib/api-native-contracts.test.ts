// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';

const originalCore = { ...(await import('@tauri-apps/api/core')) };
type NativeCall = { command: string; args?: Record<string, unknown> };
const calls: NativeCall[] = [];
const replies = new Map<string, unknown>();
const failures = new Map<string, Error>();
const invoke = mock(async (command: string, args?: Record<string, unknown>) => {
  calls.push({ command, args });
  const failure = failures.get(command);
  if (failure) throw failure;
  return replies.get(command);
});

mock.module('@tauri-apps/api/core', () => ({ ...originalCore, invoke }));
const { api, defaultSettings, toCanonicalModelId, toTauriModelName } = await import('../../src/services/api');

function requestHostname(url: string): string {
  try {
    return new URL(url, 'https://minomeet.test').hostname;
  } catch {
    return '';
  }
}

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear() { values.clear(); },
    getItem(key) { return values.get(key) ?? null; },
    key(index) { return [...values.keys()][index] ?? null; },
    removeItem(key) { values.delete(key); },
    setItem(key, value) { values.set(key, String(value)); },
  };
}

let store: Storage;
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const originalSessionStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');

function installWindow(tauri = true) {
  store = memoryStorage();
  const windowValue: Record<string, unknown> = {
    localStorage: store,
    navigator: {},
    dispatchEvent: () => true,
    open: () => null,
  };
  if (tauri) windowValue.__TAURI_INTERNALS__ = {};
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: windowValue });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: store });
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, writable: true, value: memoryStorage() });
}

function setReply(command: string, value: unknown) {
  replies.set(command, value);
}

function meeting(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    title: `Meeting ${id}`,
    createdAt: '2026-12-08T10:00:00.000Z',
    updatedAt: '2026-12-08T10:00:00.000Z',
    duration: '01:00',
    transcript: [],
    ...overrides,
  };
}

beforeEach(() => {
  calls.length = 0;
  replies.clear();
  failures.clear();
  installWindow();
  invoke.mockClear();
});

afterEach(() => {
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
  else Reflect.deleteProperty(globalThis, 'window');
  if (originalLocalStorage) Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
  if (originalSessionStorage) Object.defineProperty(globalThis, 'sessionStorage', originalSessionStorage);
  else Reflect.deleteProperty(globalThis, 'sessionStorage');
  if (originalFetch) Object.defineProperty(globalThis, 'fetch', originalFetch);
  else Reflect.deleteProperty(globalThis, 'fetch');
});

afterAll(() => mock.module('@tauri-apps/api/core', () => originalCore));

describe('API service contracts across native and browser storage', () => {
  test('canonicalizes shipped transcription model aliases and preserves unknown IDs', () => {
    expect(toCanonicalModelId(' GGML-TINY.BIN ')).toBe('whisper-tiny');
    expect(toCanonicalModelId('parakeet-tdt-0.6b-v3-int8-onnx')).toBe('parakeet-tdt-0.6b-v3-int8');
    expect(toCanonicalModelId('Whisper Small Q5')).toBe('Whisper Small Q5');
    expect(toTauriModelName('whisper-large-v3-turbo')).toBe('large-v3-turbo');
    expect(toTauriModelName('parakeet-tdt-0.6b-v3-int8')).toBe('parakeet-tdt-0.6b-v3-int8');
  });

  test('validates, persists, updates, defaults, and deletes custom meeting templates', async () => {
    installWindow(false);
    const section = [{ id: 'summary', title: 'Summary', type: 'text' as const }];
    const created = await api.createTemplate({ name: '  Weekly Sync  ', sections: section });
    expect(created.name).toBe('Weekly Sync');
    expect(created.isBuiltIn).toBe(false);
    expect((await api.getTemplates()).some((item) => item.id === created.id)).toBe(true);

    const updated = await api.updateTemplate(created.id, { name: 'Weekly Review' });
    expect(updated.name).toBe('Weekly Review');
    await expect(api.createTemplate({ name: '   ', sections: section })).rejects.toThrow('between 1 and 80');
    await expect(api.createTemplate({ name: 'Weekly Review', sections: section })).rejects.toThrow('already exists');
    await expect(api.createTemplate({ name: 'x'.repeat(81), sections: section })).rejects.toThrow('between 1 and 80');
    await expect(api.createTemplate({ name: 'No sections', sections: [] })).rejects.toThrow('between 1 and 10');
    await expect(api.createTemplate({ name: 'Too many sections', sections: Array.from({ length: 11 }, (_, index) => ({ id: `section-${index}`, title: `Section ${index}`, type: 'text' as const })) })).rejects.toThrow('between 1 and 10');
    await expect(api.updateTemplate(created.id, { name: '   ' })).rejects.toThrow('between 1 and 80');
    const other = await api.createTemplate({ name: 'Weekly Other', sections: section });
    await expect(api.updateTemplate(other.id, { name: 'Weekly Review' })).rejects.toThrow('already exists');
    await expect(api.updateTemplate(other.id, { sections: [] })).rejects.toThrow('between 1 and 10');
    await expect(api.updateTemplate(other.id, { sections: Array.from({ length: 11 }, (_, index) => ({ id: `update-${index}`, title: `Update ${index}`, type: 'text' as const })) })).rejects.toThrow('between 1 and 10');
    await expect(api.updateTemplate('missing-template', { name: 'Missing' })).rejects.toThrow('Template not found');
    await expect(api.updateTemplate('std-mom', { name: 'Changed' })).rejects.toThrow('read-only');

    const changedDefault = await api.setDefaultTemplate(created.id);
    expect(changedDefault.isDefault).toBe(true);
    expect((await api.getSettings()).settings.defaultTemplateId).toBe(created.id);
    expect(await api.deleteTemplate(created.id)).toBe(true);
    await expect(api.deleteTemplate(created.id)).rejects.toThrow('Template not found');
    await expect(api.deleteTemplate('std-mom')).rejects.toThrow('protected');

    const fixedId = await api.createTemplate({ id: 'custom-fixed-id', name: 'Fixed ID', sections: section });
    expect(fixedId.id).toBe('custom-fixed-id');
    const duplicateId = await api.createTemplate({ id: 'custom-fixed-id', name: 'Second fixed ID', sections: section });
    expect(duplicateId.id).not.toBe('custom-fixed-id');
  });

  test('enforces the custom template limit and recovers from unreadable template storage', async () => {
    store.clear();
    const sections = [{ id: 'summary', title: 'Summary', type: 'text' as const }];
    for (let index = 0; index < 20; index += 1) {
      await api.createTemplate({ name: `Custom ${index}`, sections });
    }
    await expect(api.createTemplate({ name: 'Twenty First', sections })).rejects.toThrow('Maximum limit of 20');

    store.setItem('minomeet_templates_store', '{invalid json');
    const templates = await api.getTemplates();
    expect(templates.length).toBeGreaterThan(0);
    expect(JSON.parse(store.getItem('minomeet_templates_store') || '[]')).toEqual(templates);
  });

  test('summarizes the installed transcription engine from native model and FFmpeg status', async () => {
    setReply('whisper_get_available_models', [{ name: 'tiny', status: 'Available' }]);
    setReply('parakeet_get_available_models', []);
    setReply('get_ffmpeg_status', { ffmpegOk: false });
    store.setItem('minomeet_active_transcription_model', 'whisper-tiny');

    const status = await api.getTranscriptionEngineStatus();
    expect(status).toMatchObject({
      pythonInstalled: true,
      whisperInstalled: true,
      torchInstalled: true,
      ffmpegInstalled: false,
      activeModelId: 'whisper-tiny',
      totalModelsDownloaded: 1,
    });
  });

  test('supports meeting search, CRUD, and imports in a browser-only local cache', async () => {
    installWindow(false);
    store.setItem('minomeet_meetings_store', JSON.stringify([
      meeting('browser-1', {
        title: 'Design review',
        tags: ['Design', 'Release'],
        transcript: [{ id: 'line-1', speaker: 'Morgan', text: 'Confirm the launch date.' }],
        summary: { summary: 'Approve the timeline.' },
      }),
      meeting('browser-2', { title: 'Customer interview', tags: ['Research'], transcript: [] }),
    ]));

    expect((await api.getMeetings('release')).map(({ id }) => id)).toEqual(['browser-1']);
    expect((await api.getMeetings('approve')).map(({ id }) => id)).toEqual(['browser-1']);
    expect((await api.getMeetings('morgan')).map(({ id }) => id)).toEqual(['browser-1']);
    expect((await api.getMeeting('browser-2')).title).toBe('Customer interview');
    await expect(api.getMeeting('missing')).rejects.toThrow('Meeting not found');

    const created = await api.createMeeting({
      id: 'browser-created', title: 'Imported follow-up', duration: '01:25',
      transcript: [{ id: 'line-2', time: '00:04', speaker: 'Ari', text: 'Publish the notes.' }],
    });
    expect(created).toMatchObject({ id: 'browser-created', tags: ['General'], summaryStatus: 'not_generated' });
    const updated = await api.updateMeeting('browser-created', { title: 'Follow-up review', isPinned: true });
    expect(updated).toMatchObject({ title: 'Follow-up review', isPinned: true, duration: '01:25' });
    await api.saveMeetingSummary('browser-created', {
      title: 'Follow-up review', date: '2026-12-08', attendees: ['Ari'], summary: 'Publish the notes.',
      keyDecisions: ['Share with the team'], actionItems: [], discussionHighlights: [], template: 'Standard',
      language: 'English', modelUsed: 'local', generatedAt: '2026-12-08T10:00:00Z',
    });
    const cached = JSON.parse(store.getItem('minomeet_meetings_store') || '[]');
    expect(cached.find((row: { id: string }) => row.id === 'browser-created').summary.markdown).toContain('Publish the notes.');
    await api.deleteMeeting('browser-2');
    expect((await api.getMeetings()).map(({ id }) => id)).not.toContain('browser-2');

    expect(await api.importStart({ sourcePath: '/recordings/input.wav', title: 'Import' })).toMatch(/^mock-web-job-/);
    await expect(api.startImportAudio({ sourcePath: '/recordings/input.wav', title: 'Import' })).resolves.toEqual({ message: 'Web import started' });
    expect(await api.isImportInProgress()).toBe(false);
    await api.importCancel();
    await api.cancelImport();
    const imported = await api.importAudio({ file: new File(['audio'], 'interview.wav'), duration: '00:46', autoSummarize: false });
    expect(imported.title).toBe('interview');
    expect(imported.transcript).toHaveLength(4);
    expect(store.getItem('minomeet_meetings_store')).toContain('interview');
  });

  test('normalizes native meeting records, merges local cache rows, searches, and backfills', async () => {
    setReply('api_get_meetings', [{
      meeting_id: 'native-1',
      title: 'Launch review',
      duration: 125.6,
      created_at: '2026-12-08T10:00:00.000Z',
      transcript: [{ text: 'Ship the desktop build', speaker: '  Alex  ', timestamp: '00:10' }],
      summary: JSON.stringify({ summary: 'Release plan' }),
      is_pinned: true,
    }]);
    store.setItem('minomeet_meetings_store', JSON.stringify([
      meeting('native-1', { title: 'stale cache row' }),
      meeting('local-1', { title: 'Local launch notes', duration: '02:30', transcript: [{ text: 'Launch notes' }] }),
    ]));

    const results = await api.getMeetings('launch');
    expect(results.map((row) => row.id)).toEqual(['native-1', 'local-1']);
    expect(results[0].duration).toBe('02:06');
    expect(results[0].transcript[0]).toMatchObject({ id: 't-0', speaker: 'Alex', time: '00:10', text: 'Ship the desktop build' });
    expect(results[0].summary?.summary).toBe('Release plan');
    expect(results[0].isPinned).toBe(true);
    expect(calls.some((call) => call.command === 'api_save_transcript' && call.args?.id === 'local-1')).toBe(true);

    setReply('api_get_meeting', {
      id: 'native-1',
      title: 'Launch review',
      duration: 0,
      transcripts: [{ audio_start_time: 62.2, audio_end_time: 70, transcript: 'Decision approved', speaker: ' Pat ', enhanced: true }],
      summary: { summary: 'Decision' },
    });
    const detail = await api.getMeeting('native-1');
    expect(detail.duration).toBe('01:10');
    expect(detail.transcript[0]).toMatchObject({ time: '01:02', speaker: 'Pat', text: 'Decision approved', enhanced: true });

    setReply('api_get_meeting', { id: 'native-duration', duration: 125, transcripts: [{ text: 'Timed line', time: '00:02' }] });
    expect((await api.getMeeting('native-duration')).duration).toBe('02:05');
  });

  test('writes native meetings and summaries while keeping cache fields intact', async () => {
    setReply('api_save_transcript', { meeting_id: 'db-id' });
    const created = await api.createMeeting({
      id: 'client-id', title: 'Review', duration: '01:02:03', audioPath: '/recordings/review.wav',
      transcript: [{ id: 't-1', time: '00:02', speaker: 'Morgan', text: 'Review the launch plan' }],
    });
    expect(created.id).toBe('db-id');
    const saveCall = calls.find((call) => call.command === 'api_save_transcript');
    expect(saveCall?.args).toMatchObject({ duration: 3723, folderPath: '/recordings/review.wav' });
    expect((JSON.parse(store.getItem('minomeet_meetings_store') || '[]') as Array<{ id: string }>)[0].id).toBe('db-id');

    await api.saveMeetingSummary('db-id', {
      title: 'Review', date: '2026-12-08', attendees: ['Morgan'], summary: 'Launch details',
      keyDecisions: ['Ship safely'], actionItems: [{ id: 'a-1', task: 'Publish', owner: 'Morgan', due: '', notes: '' }],
      discussionHighlights: [], template: 'standard', language: 'en', modelUsed: 'test', generatedAt: '2026-12-08T10:00:00Z',
    });
    const saved = calls.find((call) => call.command === 'api_save_meeting_summary');
    expect(saved?.args?.summary).toMatchObject({ markdown: expect.stringContaining('Launch details') });
    expect(JSON.parse(store.getItem('minomeet_meetings_store') || '[]')[0].summary.markdown).toContain('Ship safely');

    await api.syncMeetingTranscriptToDb({
      ...meeting('db-id'), duration: '02:03', transcript: [{ id: 't-1', time: '00:00', text: 'hello' }],
    });
    expect(calls.findLast((call) => call.command === 'api_save_transcript')?.args).toMatchObject({ duration: 123 });

    const updated = await api.updateMeeting('db-id', { title: 'Launch review', isPinned: true });
    expect(updated).toMatchObject({ title: 'Launch review', isPinned: true, transcript: expect.any(Array) });
    expect(calls.some((call) => call.command === 'api_save_meeting_title')).toBe(true);
    expect(await api.deleteMeeting('db-id')).toBe(true);
    await api.updateMeeting('db-id', { summary: { summary: 'Updated notes' } as any });
    expect(calls.some(call => call.command === 'api_save_meeting_summary')).toBe(true);
    expect(await api.uploadAudio(new File(['audio'], 'meeting audio.wav'))).toMatchObject({ success: true, filePath: expect.stringContaining('meeting_audio.wav') });
  });

  test('handles import validation, job lifecycle, orphan folders, and bulk delete results', async () => {
    const info = { path: '/tmp/talk.wav', filename: 'talk.wav', duration_seconds: 14, size_bytes: 900, format: 'WAV' };
    setReply('validate_audio_file_command', info);
    setReply('select_and_validate_audio_command', null);
    setReply('import_start', 'job-42');
    setReply('import_status', { jobId: 'job-42', status: 'processing' });
    setReply('is_import_in_progress_command', true);
    setReply('api_scan_orphan_folders', [{ name: 'lost', segmentCount: 3 }]);
    setReply('api_trash_orphan_folders', { trashed: ['lost'], failed: [] });
    setReply('api_import_orphan_folder', { meetingId: 'imported', title: 'Talk' });
    setReply('api_bulk_delete_meetings', { deletedIds: ['old'], failed: [['stuck', 'locked']] });

    expect(await api.validateAudioFile('/tmp/talk.wav')).toEqual(info);
    expect(await api.selectAndValidateAudio()).toBeNull();
    expect(await api.startImportAudio({ sourcePath: info.path, title: 'Talk' })).toEqual({ message: 'Import started', jobId: 'job-42' });
    expect(await api.importStatus('job-42')).toEqual({ jobId: 'job-42', status: 'processing' });
    expect(await api.isImportInProgress()).toBe(true);
    await api.cancelImport('job-42');
    expect(calls.some((call) => call.command === 'import_cancel' && call.args?.jobId === 'job-42')).toBe(true);
    expect(await api.scanOrphanFolders()).toHaveLength(1);
    expect(await api.trashOrphanFolders(['lost'])).toEqual({ trashed: ['lost'], failed: [] });
    expect(await api.importOrphanFolder('lost')).toMatchObject({ meetingId: 'imported' });
    expect(await api.bulkDeleteMeetings(['old', 'stuck'])).toEqual({ deletedIds: ['old'], failed: [['stuck', 'locked']] });
    expect(await api.bulkDeleteMeetings([])).toEqual({ deletedIds: [], failed: [] });
  });

  test('hydrates native provider, recording, transcription, timing, and storage settings safely', async () => {
    setReply('api_get_default_llm', { provider: 'gemini', model: 'gemini-2.5-flash', endpoint: 'https://ai.example/v1', keyPresent: true, ready: true });
    setReply('ai_provider_load_status', { masked_key: '••••-masked' });
    setReply('api_get_transcript_config', { model: 'whisper-medium' });
    setReply('api_get_live_timing_settings', { livePauseMs: 900, liveMaxSegmentMs: 7000, liveSpeakerChangeCut: false });
    setReply('get_recording_preferences', { default_audio_source: 'microphone', noise_suppression: false, echo_cancellation: true, auto_gain_control: false, system_audio_backend: 'native' });
    setReply('api_get_storage_stats', {
      audioFilesCount: 4, audioFoldersCount: 3, audioStorageBytes: 1024, audioStorageFormatted: '1 KB',
      modelsCount: 1, modelsStorageBytes: 2048, modelsStorageFormatted: '2 KB', dbSizeBytes: 50, dbSizeFormatted: '50 B',
      realUploadsPath: '/recordings', realModelsPath: '/models', realDataPath: '/meeting_minutes.sqlite',
    });

    const { settings, storageStats } = await api.getSettings();
    expect(settings).toMatchObject({ activeAIProvider: 'google', selectedModel: 'gemini-2.5-flash', transcriptionEngine: 'whisper-medium', livePauseMs: 900, defaultAudioSource: 'mic', noiseSuppression: false });
    expect(settings.aiProviders?.google?.apiKey).toBe('••••-masked');
    expect(storageStats?.audioFilesCount).toBe(4);

    setReply('api_save_live_timing_settings', { livePauseMs: 1100, liveMaxSegmentMs: 8000, liveSpeakerChangeCut: true });
    await api.updateSettings({
      activeAIProvider: 'openai', selectedModel: 'gpt-4o', summaryProvider: 'openai', summaryModel: 'gpt-4o',
      aiProviders: { openai: { apiKey: 'local-test-secret', selectedModel: 'gpt-4o', status: 'connected' } },
      noiseSuppression: true, echoCancellation: false, autoGainControl: true,
      systemAudioBackend: 'coreaudio', defaultAudioSource: 'mixed', selectedMicDeviceId: 'default',
      selectedSystemDeviceId: 'sink-1', transcriptionEngine: 'parakeet-tdt-0.6b-v3-int8', livePauseMs: 1100,
    });
    const persisted = store.getItem('minomeet_settings_store') || '';
    expect(persisted).not.toContain('local-test-secret');
    expect(calls.some((call) => call.command === 'set_recording_filters')).toBe(true);
    expect(calls.some((call) => call.command === 'set_audio_backend' && call.args?.backend === 'coreaudio')).toBe(true);
    expect(calls.some((call) => call.command === 'set_recording_preferences')).toBe(true);
    expect(calls.some((call) => call.command === 'api_save_transcript_config' && call.args?.provider === 'parakeet')).toBe(true);
    expect(calls.some((call) => call.command === 'api_save_live_timing_settings')).toBe(true);
  });

  test('tracks downloaded native models, selects only available models, and persists download state', async () => {
    setReply('whisper_get_available_models', [{ name: 'medium', status: 'Available' }]);
    setReply('parakeet_get_available_models', [{ name: 'parakeet-tdt-0.6b-v3-int8', status: { Available: null } }]);
    store.setItem('minomeet_active_transcription_model', 'medium');
    store.setItem('minomeet_download_state_whisper-base', JSON.stringify({ status: 'paused', downloadProgress: 40 }));

    const { models, activeModel } = await api.getTranscriptionModels();
    expect(activeModel?.id).toBe('whisper-medium');
    expect(models.find((model) => model.id === 'whisper-medium')?.status).toBe('downloaded');
    expect(models.find((model) => model.id === 'whisper-base')?.downloadProgress).toBe(40);
    expect(models.find((model) => model.id === 'parakeet-tdt-0.6b-v3-int8')?.status).toBe('downloaded');

    await expect(api.selectTranscriptionModel('whisper-tiny')).rejects.toThrow('is not downloaded yet');
    const selected = await api.selectTranscriptionModel('medium');
    expect(selected.id).toBe('whisper-medium');
    expect(store.getItem('minomeet_active_transcription_model')).toBe('whisper-medium');
    expect(calls.some((call) => call.command === 'whisper_load_model')).toBe(true);
    expect(await api.pauseTranscriptionModel('whisper-base')).toBe(true);
    expect(JSON.parse(store.getItem('minomeet_download_state_whisper-base') || '{}').status).toBe('paused');
    expect(await api.resumeTranscriptionModel('whisper-base')).toBe(true);
    expect(JSON.parse(store.getItem('minomeet_download_state_whisper-base') || '{}').status).toBe('downloading');
    expect(await api.stopTranscriptionModel('whisper-base')).toBe(true);
    expect(store.getItem('minomeet_download_state_whisper-base')).toBeNull();
  });

  test('returns normalized AI, calendar, FFmpeg, and reset results from native commands', async () => {
    setReply('ai_provider_save', { provider: 'openai', model: 'gpt-4o', has_key: true, masked_key: '••••xyz' });
    setReply('ai_provider_load_status', { provider: 'openai', model: 'gpt-4o', has_key: true, masked_key: '••••xyz' });
    setReply('ai_provider_test', { success: true, status: 'connected', message: 'ok' });
    setReply('api_get_default_llm', { provider: 'openai', model: 'gpt-4o', key_present: true, ready: true, last_ok: true });
    setReply('api_set_default_llm', { provider: 'builtin-ai', model: 'qwen3.5:4b', ready: true });
    setReply('calendar_get_providers_config', { googleConfigured: true, microsoftConfigured: false });
    setReply('calendar_list_accounts', [{ id: 'cal-1', provider: 'google' }]);
    setReply('calendar_start_sign_in', { ok: true, account: { id: 'cal-2', provider: 'google' } });
    setReply('calendar_fetch_events', [{ id: 'event-1' }]);
    setReply('calendar_get_use_keychain', true);
    setReply('calendar_set_use_keychain', true);
    setReply('calendar_clear_cached_events', 3);
    setReply('calendar_sign_out_all', true);
    const ffmpeg = { ffmpegOk: true, resolvedPath: '/app/ffmpeg', source: 'sidecar', version: '7.1', isLgpl: true, status: 'ready', progress: 100, downloadedBytes: 5, totalBytes: 5, error: null } as const;
    setReply('get_ffmpeg_status', ffmpeg);
    setReply('recheck_ffmpeg_status', ffmpeg);
    setReply('download_ffmpeg_tool', ffmpeg);
    setReply('reset_application_data', { removedEntries: 2, removedModels: true, clearedCache: true, clearedDatabase: true, deletedRecordings: false });

    expect((await api.aiProviderSave({ provider: 'openai', model: 'gpt-4o' })).hasKey).toBe(true);
    expect((await api.aiProviderLoadStatus('openai')).maskedKey).toBe('••••xyz');
    expect((await api.aiProviderTest({ provider: 'openai', model: 'gpt-4o' })).success).toBe(true);
    expect((await api.getDefaultLlm()).lastCheckOk).toBe(true);
    expect((await api.setDefaultLlm({ provider: 'builtin-ai', model: 'qwen3.5:4b' })).kind).toBe('local');
    expect(await api.saveAIModelSettings({ provider: 'openai', model: 'gpt-4o' })).toBe(true);
    await api.aiProviderClear('openai');

    expect((await api.getCalendarProvidersConfig()).microsoftConfigured).toBe(false);
    expect(await api.getCalendarAccounts()).toHaveLength(1);
    expect((await api.startCalendarSignIn('google')).id).toBe('cal-2');
    expect(await api.fetchCalendarEvents('2026-12-01', '2026-12-31')).toHaveLength(1);
    expect(await api.getCalendarUseKeychain()).toBe(true);
    expect(await api.setCalendarUseKeychain(false)).toBe(true);
    expect(await api.clearCalendarCache()).toBe(3);
    expect(await api.signOutAllCalendar()).toBe(true);
    expect(await api.getFfmpegStatus()).toEqual(ffmpeg);
    expect(await api.recheckFfmpegStatus()).toEqual(ffmpeg);
    expect(await api.downloadFfmpegTool()).toEqual(ffmpeg);
    await api.pauseFfmpegDownload();
    await api.cancelFfmpegDownload();
    expect(await api.resetApplication(false)).toMatchObject({ removedEntries: 2, deletedRecordings: false });
    expect(calls.some((call) => call.command === 'relaunch_application')).toBe(false);
    await api.relaunchApplication();
    expect(calls.some((call) => call.command === 'relaunch_application')).toBe(true);
  });

  test('summarizes through the structured native path and keeps grounded output on provider failure', async () => {
    setReply('api_get_default_llm', { provider: 'builtin-ai', model: 'qwen3.5:4b', ready: true, keyPresent: false });
    setReply('api_get_model_config', null);
    setReply('ai_provider_load_status', null);
    setReply('api_get_transcript_config', null);
    setReply('api_get_live_timing_settings', null);
    setReply('get_recording_preferences', null);
    setReply('api_get_storage_stats', { audioFilesCount: 0 });
    setReply('api_generate_structured_mom', {
      title: 'Design review', attendees: ['Jo'], summary: 'Keep the rollout staged.',
      keyDecisions: ['Use a canary'], actionItems: [{ task: 'Prepare metrics' }],
    });
    const transcript = [{ id: 't1', time: '00:01', speaker: 'Jo', text: 'We will keep the rollout staged and watch the error budget.' }];
    const result = await api.summarize({ meetingId: 'm-1', title: 'Design review', transcript });
    expect(result).toMatchObject({ title: 'Design review', summary: 'Keep the rollout staged.', attendees: ['Jo'], keyDecisions: ['Use a canary'] });
    expect(calls.some((call) => call.command === 'api_generate_structured_mom')).toBe(true);

    failures.set('api_generate_structured_mom', new Error('provider unavailable'));
    const fallback = await api.summarize({ title: 'Design review', transcript });
    expect(fallback.summary).toContain('grounded discussion points');
    expect(fallback.discussionHighlights).toContain(transcript[0].text);
    failures.set('api_generate_structured_mom', new Error('generation cancelled by user'));
    await expect(api.summarize({ transcript })).rejects.toThrow('generation cancelled by user');
  });

  test('answers empty, native, scoped RAG, and cross-meeting action queries', async () => {
    expect((await api.askMeetings('   ')).answer).toContain('Please enter a question');

    setReply('api_ask_meetings_ai', {
      answer: 'The recorded answer is long enough to use the native result directly.',
      sources: [{ meeting_id: 'm-1', title: 'Launch' }],
      suggested_follow_ups: ['What is next?'],
      model_used: 'Local Qwen',
    });
    expect(await api.askMeetings('What was decided?', 'm-1')).toMatchObject({
      answer: 'The recorded answer is long enough to use the native result directly.',
      suggestedFollowUps: ['What is next?'],
      modelUsed: 'Local Qwen',
    });

    failures.set('api_ask_meetings_ai', new Error('native model offline'));
    setReply('api_get_default_llm', { provider: 'builtin-ai', model: 'qwen3.5:4b', ready: true });
    setReply('api_get_model_config', null);
    setReply('ai_provider_load_status', null);
    setReply('api_get_transcript_config', null);
    setReply('api_get_live_timing_settings', null);
    setReply('get_recording_preferences', null);
    setReply('api_get_storage_stats', { audioFilesCount: 0 });
    setReply('api_get_meetings', [{
      id: 'm-1', title: 'Launch plan', created_at: '2026-12-08T10:00:00.000Z', duration: '20:00',
      transcript: [{ text: 'We reviewed the migration plan.' }],
      summary: {
        date: '2026-12-08', attendees: ['Jo', 'Mina'], summary: 'The team approved a staged release.',
        keyDecisions: ['Use a canary rollout'],
        actionItems: [{ task: 'Add rollout metrics', owner: 'Mina', due: 'Friday', completed: false }],
        discussionHighlights: ['Monitoring will catch regressions early.'],
      },
    }]);

    const actions = await api.askMeetings('Who owns the rollout task?', 'm-1');
    expect(actions.answer).toContain('Add rollout metrics');
    expect(actions.answer).toContain('Mina');
    expect(actions.sources[0].type).toBe('action_item');

    const decisions = await api.askMeetings('What decisions were approved?', 'm-1');
    expect(decisions.answer).toContain('Use a canary rollout');

    const attendees = await api.askMeetings('Who attended this meeting?', 'm-1');
    expect(attendees.answer).toContain('Jo, Mina');
    expect(attendees.answer).toContain('Task Ownership Breakdown');

    const timeline = await api.askMeetings('When did this meeting occur?', 'm-1');
    expect(timeline.answer).toContain('20:00');
    expect(timeline.answer).toContain('Friday');

    const singleOverview = await api.askMeetings('Summarize this meeting', 'm-1');
    expect(singleOverview.answer).toContain('Executive Briefing');
    expect(singleOverview.answer).toContain('The team approved a staged release.');

    const allActions = await api.askMeetings('List all tasks across meetings');
    expect(allActions.answer).toContain('Analyzed 1 recorded meetings');
    expect(allActions.answer).toContain('Add rollout metrics');

    const allDecisions = await api.askMeetings('Show decisions agreed across all meetings');
    expect(allDecisions.answer).toContain('Confirmed Strategic Decisions Across Meetings');
    expect(allDecisions.answer).toContain('Use a canary rollout');

    const archiveOverview = await api.askMeetings('Give an overview of the release');
    expect(archiveOverview.answer).toContain('Cross-Meeting Intelligence Summary');
    expect(archiveOverview.sources[0].meetingId).toBe('m-1');

    setReply('api_get_meetings', []);
    expect((await api.askMeetings('Summarize this meeting', 'missing-meeting')).answer)
      .toContain('selected meeting does not have any notes');
    expect((await api.askMeetings('Summarize all notes')).answer)
      .toContain("don't have any meetings recorded");
  }, 15_000);

  test('returns provider answers with source metadata and handles meetings without decisions or actions', async () => {
    setReply('api_get_meetings', [{
      ...meeting('m-rag', { title: 'Planning' }),
      summary: { date: '2026-12-08', summary: 'The team discussed the next release.', attendees: ['Alex'], keyDecisions: [], actionItems: [] },
    }]);
    setReply('api_ask_meetings_ai', undefined);
    setReply('api_query_default_llm', { content: 'The planned release follows the validation phase.' });
    const providerAnswer = await api.askMeetings('When will the release happen?', 'm-rag');
    expect(providerAnswer).toMatchObject({ answer: expect.stringContaining('validation phase'), sources: [{ meetingId: 'm-rag', meetingTitle: 'Planning', type: 'summary' }] });

    failures.set('api_ask_meetings_ai', new Error('Use the local fallback'));
    setReply('api_query_default_llm', undefined);
    const decisions = await api.askMeetings('What decisions were approved?', 'm-rag');
    expect(decisions.answer).toContain('No formal decisions were flagged');
    const actions = await api.askMeetings('What action items are assigned?', 'm-rag');
    expect(actions.answer).toContain('No open action items were recorded');
  }, 10_000);

  test('normalizes native transcript enhancement and title responses and uses safe fallbacks', async () => {
    setReply('transcript_enhance', {
      meeting_id: 'm-5', total_segments: 2, changed_count: 1, kept_original_count: 1, partial_timeout: true,
      segments: [{ id: 's-1', original_text: 'hello', enhanced_text: 'Hello.', changed: true }, { id: 's-2', reason_kept: 'already clear' }],
    });
    expect(await api.enhanceTranscript('m-5', { batchSize: 2 })).toEqual({
      meetingId: 'm-5', totalSegments: 2, changedCount: 1, keptOriginalCount: 1, partialTimeout: true,
      segments: [
        { id: 's-1', originalText: 'hello', enhancedText: 'Hello.', changed: true, reasonKept: undefined },
        { id: 's-2', originalText: '', enhancedText: '', changed: false, reasonKept: 'already clear' },
      ],
    });
    setReply('meeting_transcript_revert', { meeting_id: 'm-5', reverted_count: 2 });
    expect(await api.revertTranscript('m-5')).toEqual({ meetingId: 'm-5', revertedCount: 2 });
    setReply('transcript_segment_revert', true);
    expect(await api.revertTranscriptSegment('m-5', 's-1')).toBe(true);
    setReply('cancel_transcript_enhance', false);
    expect(await api.cancelEnhanceTranscript('m-5')).toBe(false);

    setReply('api_suggest_meeting_title', '  Release Readiness Review.  ');
    expect(await api.suggestMeetingTitle([{ id: 't', time: '00:00', speaker: 'Lee', text: 'The team will ship after QA.' }])).toBe('Release Readiness Review.');
    failures.set('api_suggest_meeting_title', new Error('native title service unavailable'));
    setReply('api_query_default_llm', { content: '  Sprint Planning Sync.  ' });
    expect(await api.suggestMeetingTitle('We reviewed the backlog.')).toBe('Sprint Planning Sync');
    expect(await api.suggestMeetingTitle('', 'Fallback title')).toBe('Fallback title');
  });

  test('covers AI provider discovery and connection result branches without real network calls', async () => {
    expect(await api.fetchAIProviderModels({ provider: 'builtin-ai' })).toMatchObject({ success: true, models: ['qwen3.5:4b'] });
    expect(await api.fetchAIProviderModels({ provider: 'openai' })).toMatchObject({ success: false, status: 'not_configured' });
    await expect(api.fetchAIProviderModels({ provider: 'custom', baseUrl: 'http://169.254.169.254/latest' })).rejects.toThrow('Refusing link-local');
    setReply('api_test_ai_connection', { success: false, status: 'invalid', message: 'API key required', fetchedModels: [] });
    expect(await api.testAIConnection({ provider: 'openai', model: 'gpt-4o' })).toMatchObject({ success: false, status: 'invalid', message: 'API key required' });

    let fetchCount = 0;
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: async () => {
        fetchCount++;
        if (fetchCount === 1) return { ok: true, status: 200, json: async () => ({ models: [{ name: 'qwen:latest' }, { model: 'llama:latest' }] }) };
        if (fetchCount === 2) return { ok: true, status: 200, json: async () => ({ data: [{ id: 'gpt-4o' }, { id: 'text-embedding-3-small' }] }) };
        return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'pong' } }] }) };
      },
    });
    expect(await api.fetchAIProviderModels({ provider: 'ollama', baseUrl: 'http://localhost:11434/' })).toMatchObject({ success: true, models: ['qwen:latest', 'llama:latest'] });
    expect(await api.fetchAIProviderModels({ provider: 'custom', baseUrl: 'http://localhost:8000/v1' })).toMatchObject({ success: true, models: ['gpt-4o'] });
    installWindow(false);
    const connection = await api.testAIConnection({ provider: 'custom', model: 'gpt-4o', baseUrl: 'http://localhost:8000/v1' });
    expect(connection).toMatchObject({ success: true, status: 'connected' });
    expect(fetchCount).toBe(3);
  });

  test('queries configured browser AI providers using their expected response formats', async () => {
    installWindow(false);
    const requests: string[] = [];
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: async (input: unknown) => {
        const url = String(input);
        requests.push(url);
        if (url.startsWith('/api/settings/storage')) {
          return { ok: true, status: 200, json: async () => ({ storageStats: { audioFilesCount: 0 } }) };
        }
        if (requestHostname(url) === 'generativelanguage.googleapis.com') {
          return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: ' Gemini reply ' }] } }] }) };
        }
        if (requestHostname(url) === 'api.anthropic.com') {
          return { ok: true, status: 200, json: async () => ({ content: [{ text: ' Claude reply ' }] }) };
        }
        if (url.includes('/api/chat')) {
          return { ok: true, status: 200, json: async () => ({ message: { content: ' Ollama reply ' } }) };
        }
        return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: ' OpenAI reply ' } }] }) };
      },
    });

    const setProvider = (provider: string, baseUrl?: string) => {
      store.setItem('minomeet_settings_store', JSON.stringify({
        activeAIProvider: provider,
        selectedModel: 'default-chat-model',
        aiProviders: { [provider]: { apiKey: 'unit-test-key', selectedModel: 'provider-chat-model', baseUrl } },
      }));
    };

    setProvider('google');
    expect(await api.queryActiveLLM('What changed?', 'Summarize')).toBe('Gemini reply');
    setProvider('anthropic');
    expect(await api.queryActiveLLM('What changed?', 'Summarize')).toBe('Claude reply');
    setProvider('openai');
    expect(await api.queryActiveLLM('What changed?', 'Summarize')).toBe('OpenAI reply');
    setProvider('ollama', 'http://localhost:11434');
    expect(await api.queryActiveLLM('What changed?', 'Summarize')).toBe('Ollama reply');
    setProvider('custom', 'http://localhost:8000/v1');
    expect(await api.queryActiveLLM('What changed?', 'Summarize')).toBe('OpenAI reply');
    expect(requests.some((url) => url.includes('/chat/completions'))).toBe(true);
    expect(requests.some((url) => url.endsWith('/api/chat'))).toBe(true);

    installWindow();
    store.setItem('minomeet_settings_store', JSON.stringify({ activeAIProvider: 'builtin-ai', selectedModel: 'qwen3.5:4b' }));
    setReply('api_query_default_llm', { content: ' Native local answer. ' });
    expect(await api.queryActiveLLM('What changed?', 'Summarize')).toBe('Native local answer.');
  });

  test('discovers cloud provider model catalogs and classifies connection outcomes', async () => {
    installWindow(false);
    let connectionStatus = 401;
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: async (input: unknown) => {
        const url = String(input);
        if (url.endsWith('/chat/completions')) {
          return { ok: connectionStatus === 200, status: connectionStatus, json: async () => ({ error: { message: 'invalid key' } }), text: async () => 'invalid key' };
        }
        if (url.endsWith('/auth/key')) return { ok: true, status: 200, json: async () => ({ data: { label: 'test account' } }) };
        if (requestHostname(url) === 'generativelanguage.googleapis.com') {
          return { ok: true, status: 200, json: async () => ({ models: [
            { name: 'models/gemini-2.0-flash' }, { name: 'models/gemini-2.5-flash' }, { name: 'models/whisper-gemini' },
          ] }) };
        }
        if (requestHostname(url) === 'api.anthropic.com') {
          return { ok: true, status: 200, json: async () => ({ data: [{ id: 'claude-sonnet' }, { id: 'gpt-4o' }, { id: 'claude-audio' }] }) };
        }
        if (requestHostname(url) === 'api.openai.com') {
          return { ok: true, status: 200, json: async () => ({ data: [{ id: 'gpt-4o' }, { id: 'o1-mini' }, { id: 'whisper-1' }, { id: 'text-embedding-3-small' }] }) };
        }
        if (requestHostname(url) === 'api.groq.com') {
          return { ok: true, status: 200, json: async () => ({ data: [{ id: 'llama-3.3-70b-versatile' }, { id: 'whisper-large-v3' }] }) };
        }
        if (requestHostname(url) === 'openrouter.ai') {
          return { ok: true, status: 200, json: async () => ({ data: [{ id: 'meta-llama/llama-3.3-70b-instruct' }, { id: 'openai/whisper' }] }) };
        }
        return { ok: false, status: 404, json: async () => ({ error: { message: 'model missing' } }), text: async () => 'model missing' };
      },
    });

    const key = 'unit-test-key';
    expect(await api.fetchAIProviderModels({ provider: 'openai', apiKey: key })).toMatchObject({ success: true, models: ['gpt-4o', 'o1-mini'] });
    expect(await api.fetchAIProviderModels({ provider: 'anthropic', apiKey: key })).toMatchObject({ success: true, models: ['claude-sonnet'] });
    expect(await api.fetchAIProviderModels({ provider: 'google', apiKey: key })).toMatchObject({ success: true, models: ['gemini-2.5-flash', 'gemini-2.0-flash'] });
    expect(await api.fetchAIProviderModels({ provider: 'groq', apiKey: key })).toMatchObject({ success: true, models: ['llama-3.3-70b-versatile'] });
    expect(await api.fetchAIProviderModels({ provider: 'openrouter', apiKey: key })).toMatchObject({ success: true, models: ['meta-llama/llama-3.3-70b-instruct'] });
    expect(await api.fetchAIProviderModels({ provider: 'unlisted-provider', apiKey: key })).toMatchObject({ success: false, status: 'error' });

    expect(await api.testAIConnection({ provider: 'builtin' })).toMatchObject({ success: true, status: 'connected' });
    expect(await api.testAIConnection({ provider: 'google', apiKey: key })).toMatchObject({ success: true, status: 'connected' });
    const invalid = await api.testAIConnection({ provider: 'custom', baseUrl: 'http://localhost:8000/v1' });
    expect(invalid).toMatchObject({ success: false, status: 'invalid' });
    connectionStatus = 404;
    const missing = await api.testAIConnection({ provider: 'custom', model: 'missing-model', baseUrl: 'http://localhost:8000/v1' });
    expect(missing).toMatchObject({ success: false, status: 'error' });
    expect(missing.message).toContain('not found');
  });

  test('normalizes provider discovery authentication, endpoint, and network failures', async () => {
    installWindow(false);
    let mode = 'http-error';
    let status = 401;
    let openRouterCall = 0;
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: async (input: unknown) => {
        const url = String(input);
        if (mode === 'network-error') throw new Error('provider offline');
        if (url.includes('openrouter.ai')) {
          openRouterCall += 1;
          if (mode === 'openrouter-models-error' && url.endsWith('/models')) {
            return { ok: false, status: 503, json: async () => ({ error: { message: 'model catalog unavailable' } }) };
          }
          if (mode === 'openrouter-auth-error' && url.endsWith('/auth/key')) {
            return { ok: false, status: 401, json: async () => ({ error: { message: 'invalid OpenRouter key' } }) };
          }
          if (url.endsWith('/auth/key')) return { ok: true, status: 200, json: async () => ({ data: { label: 'account' } }) };
        }
        if (mode === 'empty-custom') return { ok: true, status: 200, json: async () => ({ data: [] }) };
        if (mode === 'empty-ollama') return { ok: true, status: 200, json: async () => ({ models: [] }) };
        return {
          ok: false,
          status,
          json: async () => ({ error: { message: 'provider says no' } }),
        };
      },
    });

    expect(await api.fetchAIProviderModels({ provider: 'ollama' })).toMatchObject({ success: false, status: 'error' });
    mode = 'empty-ollama';
    expect(await api.fetchAIProviderModels({ provider: 'ollama' })).toMatchObject({ success: false, status: 'invalid', models: [] });
    mode = 'empty-custom';
    expect(await api.fetchAIProviderModels({ provider: 'custom', baseUrl: 'http://localhost:8000/v1' })).toMatchObject({
      success: true, status: 'connected', models: ['custom-model'],
    });

    mode = 'http-error';
    status = 401;
    for (const provider of ['openai', 'anthropic', 'google', 'groq']) {
      const result = await api.fetchAIProviderModels({ provider, apiKey: 'test-key' });
      expect(result).toMatchObject({ success: false, status: 'invalid', models: [] });
      expect(result.error).toContain('provider says no');
    }

    mode = 'openrouter-auth-error';
    expect(await api.fetchAIProviderModels({ provider: 'openrouter', apiKey: 'test-key' })).toMatchObject({
      success: false, status: 'invalid', error: 'OpenRouter authentication failed (401): invalid OpenRouter key',
    });

    mode = 'openrouter-models-error';
    openRouterCall = 0;
    expect(await api.fetchAIProviderModels({ provider: 'openrouter', apiKey: 'test-key' })).toMatchObject({
      success: false, status: 'error', error: 'OpenRouter models request returned HTTP 503',
    });
    expect(openRouterCall).toBe(2);

    mode = 'network-error';
    for (const provider of ['ollama', 'custom', 'openai', 'anthropic', 'google', 'groq', 'openrouter']) {
      const result = await api.fetchAIProviderModels({ provider, apiKey: 'test-key', baseUrl: 'http://localhost:8000/v1' });
      expect(result.success).toBe(false);
      expect(result.status).toBe('error');
    }
  });

  test('covers browser AI connection response classes, Ollama fallbacks, Tauri errors, and engine diagnostics', async () => {
    installWindow(false);
    let status = 401;
    let bodyFailure = false;
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: async () => ({
        ok: false,
        status,
        statusText: 'Gateway failure',
        json: async () => {
          if (bodyFailure) throw new Error('not json');
          return { error: { message: 'invalid provider credential' } };
        },
        text: async () => 'plain provider response',
      }),
    });

    expect(await api.testAIConnection({ provider: 'openai' })).toMatchObject({ success: false, status: 'invalid' });
    for (const [code, message] of [
      [401, 'Invalid API key'], [404, 'not found'], [429, 'Rate limit'], [500, 'temporarily unavailable'], [422, 'invalid provider credential'],
    ] as const) {
      status = code;
      const result = await api.testAIConnection({ provider: 'openai', apiKey: 'test-key', model: 'gpt-test' });
      expect(result).toMatchObject({ success: false, status: code === 401 ? 'invalid' : 'error' });
      expect(result.message).toContain(message);
    }
    status = 422;
    bodyFailure = true;
    expect((await api.testAIConnection({ provider: 'openai', apiKey: 'test-key' })).message).toContain('plain provider response');

    let ollamaMode = 'empty';
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: async (input: unknown) => {
        const url = String(input);
        if (ollamaMode === 'network') throw new Error('daemon offline');
        if (url.endsWith('/api/tags')) {
          return ollamaMode === 'http-error'
            ? { ok: false, status: 503 }
            : { ok: true, status: 200, json: async () => ({ models: ollamaMode === 'empty' ? [] : [{ name: 'qwen:latest' }] }) };
        }
        if (ollamaMode === 'generation-error') return { ok: false, status: 500, statusText: 'generation rejected', text: async () => '' };
        return { ok: true, status: 200, json: async () => ({ message: { content: 'pong' } }) };
      },
    });
    expect(await api.testAIConnection({ provider: 'ollama' })).toMatchObject({ success: false, status: 'invalid' });
    ollamaMode = 'http-error';
    expect(await api.testAIConnection({ provider: 'ollama' })).toMatchObject({ success: false, status: 'error' });
    ollamaMode = 'generation-error';
    expect((await api.testAIConnection({ provider: 'ollama' })).message).toContain('generation rejected');
    ollamaMode = 'ready';
    expect(await api.testAIConnection({ provider: 'ollama' })).toMatchObject({ success: true, status: 'connected', fetchedModels: ['qwen:latest'] });
    ollamaMode = 'network';
    expect((await api.testAIConnection({ provider: 'ollama' })).message).toContain("Ensure 'ollama serve' is running");

    installWindow(true);
    failures.set('api_test_ai_connection', new Error('native test unavailable'));
    expect(await api.testAIConnection({ provider: 'openai' })).toMatchObject({ success: false, status: 'error', message: 'native test unavailable', fetchedModels: [] });
    failures.delete('api_test_ai_connection');
    setReply('api_test_ai_connection', { success: true, status: 'connected', message: 'native connection', latencyMs: 7, fetchedModels: ['gpt-test'] });
    expect(await api.testAIConnection({ provider: 'openai' })).toMatchObject({ success: true, status: 'connected', message: 'native connection', latencyMs: 7, fetchedModels: ['gpt-test'] });

    setReply('whisper_get_available_models', [{ name: 'base', status: 'Available' }]);
    setReply('parakeet_get_available_models', []);
    store.setItem('minomeet_active_transcription_model', 'whisper-base');
    setReply('whisper_is_model_loaded', false);
    setReply('whisper_validate_model_ready', 'whisper-base');
    setReply('whisper_get_models_directory', '/models/whisper');
    const whisperDiagnostics = await api.testTranscriptionEngine();
    expect(whisperDiagnostics).toMatchObject({ healthy: true, isLoaded: true, modelName: 'whisper-base', modelsDir: '/models/whisper', latencyMs: 185 });

    failures.set('whisper_is_model_loaded', new Error('engine status unavailable'));
    const diagnosticFallback = await api.testTranscriptionEngine();
    expect(diagnosticFallback.healthy).toBe(true);
    expect(diagnosticFallback.isLoaded).toBe(false);
  });

  test('keeps browser meeting edits, deletion, and audio import fallbacks usable', async () => {
    installWindow(false);
    store.setItem('minomeet_meetings_store', JSON.stringify([
      meeting('browser-edit', {
        title: 'Original title',
        duration: '03:10',
        transcript: [{ id: 'segment-1', time: '00:12', speaker: 'Alex', text: 'Keep the transcript' }],
        summary: { summary: 'Keep the summary' },
        summaryStatus: 'completed',
      }),
      meeting('browser-delete'),
    ]));

    const updated = await api.updateMeeting('browser-edit', { title: 'Updated title' });
    expect(updated.title).toBe('Updated title');
    expect(updated.duration).toBe('03:10');
    expect(updated.transcript[0].text).toBe('Keep the transcript');
    expect(updated.summary?.summary).toBe('Keep the summary');

    const missing = await api.updateMeeting('browser-missing', { tags: ['Imported'] });
    expect(missing).toMatchObject({ id: 'browser-missing', title: 'Meeting', duration: '00:00', tags: ['Imported'] });
    expect(await api.deleteMeeting('browser-delete')).toBe(true);
    expect(await api.bulkDeleteMeetings([])).toEqual({ deletedIds: [], failed: [] });
    expect(await api.bulkDeleteMeetings(['browser-edit'])).toEqual({ deletedIds: ['browser-edit'], failed: [] });
    expect(JSON.parse(store.getItem('minomeet_meetings_store') || '[]')).toEqual([]);

    expect(await api.scanOrphanFolders()).toEqual([]);
    expect(await api.trashOrphanFolders(['old-recording'])).toEqual({ trashed: [], failed: [] });
    await expect(api.importOrphanFolder('old-recording')).rejects.toThrow('only available in the desktop app');
    expect(await api.validateAudioFile('/recordings/launch-review.mp3')).toMatchObject({
      filename: 'launch-review.mp3', format: 'MP3', duration_seconds: 60,
    });
    expect(await api.selectAndValidateAudio()).toBeNull();
    expect(await api.importStart({ sourcePath: '/recordings/launch-review.mp3', title: 'Launch review' })).toMatch(/^mock-web-job-/);
    expect(await api.startImportAudio({ sourcePath: '/recordings/launch-review.mp3', title: 'Launch review' })).toEqual({ message: 'Web import started' });
    expect(await api.importStatus('web-job')).toBeNull();
    expect(await api.isImportInProgress()).toBe(false);
    await api.importCancel('web-job');
    await api.cancelImport('web-job');

    const imported = await api.importAudio({ file: new File(['audio'], 'quarterly-review.wav'), autoSummarize: false });
    expect(imported).toMatchObject({ title: 'quarterly-review', duration: '04:12', summaryStatus: 'not_generated' });
    expect(imported.transcript).toHaveLength(4);
  });

  test('loads browser preferences, provider status, and storage statistics through each fallback', async () => {
    installWindow(false);
    const storageStats = {
      audioFilesCount: 2,
      audioFoldersCount: 1,
      audioStorageBytes: 28_000_000,
      audioStorageFormatted: '28 MB',
      modelsCount: 0,
      modelsStorageBytes: 0,
      modelsStorageFormatted: '0 B',
      dbSizeBytes: 0,
      dbSizeFormatted: '0 B',
      realUploadsPath: '/recordings',
      realModelsPath: '/models',
      realDataPath: '/data',
    };
    let statsMode: 'storage' | 'stats' | 'offline' = 'storage';
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: async (input: unknown) => {
        const url = String(input);
        if (statsMode === 'offline') throw new Error('web companion unavailable');
        if (url.endsWith('/storage')) {
          return statsMode === 'storage'
            ? { ok: true, status: 200, json: async () => ({ storageStats }) }
            : { ok: false, status: 503, json: async () => ({}) };
        }
        return { ok: true, status: 200, json: async () => ({ storageStats: { audioFilesCount: 7, audioStorageFormatted: '98 MB' } }) };
      },
    });
    store.setItem('minomeet_settings_store', JSON.stringify({
      activeAIProvider: 'openai',
      selectedModel: 'gpt-4o-mini',
      notifications: false,
      aiProviders: { openai: { apiKey: 'browser-test-key', selectedModel: 'gpt-4o-mini', status: 'connected' } },
    }));

    const loaded = await api.getSettings();
    expect(loaded.settings).toMatchObject({ activeAIProvider: 'openai', selectedModel: 'gpt-4o-mini', notifications: false });
    expect(loaded.storageStats).toEqual(storageStats);
    expect(await api.updateSettings({ notifications: true })).toMatchObject({ notifications: true });

    statsMode = 'stats';
    expect(await api.getStorageStats()).toMatchObject({ audioFilesCount: 7, audioStorageFormatted: '98 MB' });
    statsMode = 'offline';
    store.setItem('minomeet_meetings_store', JSON.stringify([meeting('storage-meeting', { audioPath: '/recordings/one.wav' })]));
    const localStats = await api.getStorageStats();
    expect(localStats).toMatchObject({ audioFilesCount: 1, audioStorageFormatted: '14 MB', modelsStorageFormatted: '0 B' });

    expect(await api.aiProviderSave({ provider: 'custom', model: 'local-model', endpoint: 'http://localhost:8000/v1', apiKey: 'test-key' }))
      .toMatchObject({ provider: 'custom', hasKey: true, maskedKey: '••••••••' });
    expect(await api.aiProviderLoadStatus('custom')).toMatchObject({ provider: 'custom', hasKey: false, maskedKey: null });
    await api.aiProviderClear('custom');
    expect(await api.aiProviderTest({ provider: 'custom', model: 'local-model' })).toMatchObject({ success: true, status: 'connected' });
    expect(await api.getDefaultLlm()).toMatchObject({ provider: 'openai', model: 'gpt-4o-mini', kind: 'cloud', keyPresent: true, ready: true });
    expect(await api.setDefaultLlm({ provider: 'builtin-ai', model: 'qwen3.5:4b' })).toMatchObject({ ready: true, keyPresent: false });
    expect(await api.saveAIModelSettings({ provider: 'openai', model: 'gpt-4o-mini' })).toBe(true);
    expect(await api.getFfmpegStatus()).toMatchObject({ ffmpegOk: true, status: 'ready', source: 'sidecar' });
    expect(await api.recheckFfmpegStatus()).toMatchObject({ ffmpegOk: true });
    expect(await api.downloadFfmpegTool()).toMatchObject({ ffmpegOk: true });
    await api.pauseFfmpegDownload();
    await api.cancelFfmpegDownload();

    expect(await api.resetApplication(true)).toMatchObject({ removedEntries: 0, clearedDatabase: true, deletedRecordings: true });
    await api.relaunchApplication();
  });

  test('returns deterministic follow-up drafts and safely merges a valid backup', async () => {
    installWindow(false);
    const withSummary = meeting('email-1', {
      title: 'Launch sync',
      summary: {
        date: '2026-12-08', attendees: ['Ari', 'Lee'], summary: 'Prepare a safe launch.', modelUsed: 'Local model',
        keyDecisions: ['Ship behind a flag'], actionItems: [{ task: 'Write rollback plan', owner: 'Lee', due: 'Friday' }],
        nextSteps: ['Review the rollout dashboard'],
      },
    });
    store.setItem('minomeet_meetings_store', JSON.stringify([withSummary]));
    const needsSummary = await api.generateFollowUpEmail('missing-meeting');
    expect(needsSummary).toMatchObject({ needsSummary: true, modelUsed: 'Not Generated' });
    const professional = await api.generateFollowUpEmail('email-1', 'professional', undefined, 1);
    expect(professional.subject).toBe('Meeting recap: Launch sync');
    expect(professional.body).toContain('Lee: Write rollback plan');
    expect(professional.modelUsed).toBe('Local model');
    const actionEmail = await api.generateFollowUpEmail('email-1', 'action-oriented', undefined, 0);
    expect(actionEmail.subject).toBe('Action items: Launch sync');

    const backup = {
      meetings: [meeting('restore-1', { title: 'Restored note' })],
      templates: [{ id: 'custom-imported', name: 'Imported Template', sections: [{ id: 'summary', title: 'Summary', type: 'text' }] }],
    };
    const restored = await api.restoreBackup(JSON.stringify(backup));
    expect(restored).toMatchObject({ success: true, restoredMeetings: 1, restoredTemplates: 1 });
    expect((await api.getMeetings()).map((row) => row.id)).toContain('restore-1');
    expect((await api.getTemplates()).map((row) => row.id)).toContain('custom-imported');
    expect((await api.restoreBackup(JSON.stringify({ meetings: [meeting('restore-1')] }))).restoredMeetings).toBe(0);
  });

  test('checks release cache, update safety boundary, rate limits, and offline fallback', async () => {
    installWindow(false);
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: async () => ({
        status: 200,
        json: async () => ({ tag_name: 'v0.1.31', name: 'Maintenance release', body: 'Fixes', html_url: 'https://github.com/shareefmx/Minomeet/releases/tag/v0.1.31' }),
      }),
    });
    const available = await api.checkUpdate({ currentVersion: '0.1.30', force: true });
    expect(available).toMatchObject({ status: 'update_available', latestVersion: 'v0.1.31', hasUpdate: true, isCached: false });
    expect(await api.checkUpdate({ currentVersion: '0.1.30' })).toMatchObject({ status: 'update_available', isCached: true });

    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: async () => ({ status: 200, json: async () => ({ tag_name: 'v0.2.0' }) }),
    });
    expect(await api.checkUpdate({ currentVersion: '0.1.30', force: true })).toMatchObject({ status: 'up_to_date', hasUpdate: false });

    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: async () => ({ status: 429 }),
    });
    expect(await api.checkUpdate({ currentVersion: '0.1.30', force: true })).toMatchObject({ status: 'rate_limited', hasUpdate: false });

    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: async () => { throw new Error('network offline'); },
    });
    expect(await api.checkUpdate({ currentVersion: '0.1.30', force: true })).toMatchObject({ status: 'offline', hasUpdate: false });
  });

  test('purges old audio paths without deleting saved notes or transcripts', async () => {
    installWindow(false);
    const old = meeting('old-recording', {
      createdAt: '2024-01-01T00:00:00.000Z', audioPath: '/recordings/old.wav',
      transcript: [{ id: 't-1', text: 'Keep these notes' }],
    });
    const recent = meeting('recent-recording', { audioPath: '/recordings/recent.wav' });
    store.setItem('minomeet_meetings_store', JSON.stringify([old, recent]));
    expect(await api.purgeRecordings(30)).toMatchObject({ success: true, deletedCount: 1, freedFormatted: '18.0 MB' });
    const rows = JSON.parse(store.getItem('minomeet_meetings_store') || '[]') as Array<{
      id: string;
      audioPath?: string;
      transcript: Array<{ id: string; text: string }>;
    }>;
    expect(rows.find((row) => row.id === 'old-recording')?.audioPath).toBeUndefined();
    expect(rows.find((row) => row.id === 'old-recording')?.transcript).toEqual(old.transcript);
    expect(rows.find((row) => row.id === 'recent-recording')?.audioPath).toBe('/recordings/recent.wav');
    expect(await api.purgeRecordings(0)).toMatchObject({ success: true, deletedCount: 0, freedFormatted: '0 B' });
  });

  test('uses safe browser defaults and records the native calendar sign-in failure', async () => {
    installWindow(false);
    Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: async () => ({ ok: false }) });
    expect(await api.getCalendarProvidersConfig()).toEqual({ googleConfigured: true, microsoftConfigured: true });
    expect(await api.getCalendarAccounts()).toEqual([]);
    expect(await api.getCalendarUseKeychain()).toBe(false);
    expect(await api.setCalendarUseKeychain(true)).toBe(true);
    await expect(api.startCalendarSignIn('google')).rejects.toThrow('requires native');
    expect(await api.getFfmpegStatus()).toMatchObject({ ffmpegOk: true, status: 'ready' });
    expect(await api.openFolder('models')).toMatchObject({ success: true });
    expect(defaultSettings.theme).toBe('light');
  });

  test('exercises native calendar account and event commands with safe fallback behavior', async () => {
    const account = {
      id: 'account-1', provider: 'google' as const, email: 'alex@example.test',
      displayName: 'Alex', color: '#4285f4', connectedAt: '2026-12-01T00:00:00Z', status: 'active' as const,
    };
    const event = {
      id: 'event-1', accountId: account.id, provider: 'google' as const, title: 'Planning',
      start: '2026-12-10T10:00:00Z', end: '2026-12-10T10:30:00Z', isAllDay: false,
      attendeesCount: 2, status: 'confirmed' as const,
    };
    setReply('calendar_get_providers_config', { googleConfigured: true, microsoftConfigured: false });
    setReply('calendar_list_accounts', [account]);
    setReply('calendar_retry_keychain_access', account);
    setReply('calendar_get_use_keychain', true);
    setReply('calendar_set_use_keychain', true);
    setReply('calendar_start_sign_in', { ok: false, error: 'Authorization declined' });
    setReply('calendar_reauthenticate', { ok: true, account });
    setReply('calendar_fetch_events', [event]);
    setReply('calendar_clear_cached_events', 4);
    setReply('calendar_sign_out_all', true);
    failures.set('calendar_cancel_sign_in', new Error('already idle'));
    failures.set('calendar_sign_out', new Error('remote sign-out failed'));
    failures.set('calendar_proactive_refresh', new Error('no tokens to refresh'));

    expect(await api.getCalendarProvidersConfig()).toEqual({ googleConfigured: true, microsoftConfigured: false });
    expect(await api.getCalendarAccounts()).toEqual([account]);
    expect(await api.retryKeychainAccess('account-1', 'google')).toEqual(account);
    expect(await api.getCalendarUseKeychain()).toBe(true);
    expect(await api.setCalendarUseKeychain(false)).toBe(true);
    await expect(api.startCalendarSignIn('google')).rejects.toThrow('Authorization declined');
    expect(await api.reauthenticateCalendar('account-1')).toEqual(account);
    expect(await api.fetchCalendarEvents('2026-12-01', '2026-12-31')).toEqual([event]);
    expect(await api.fetchCalendarEvents('2026-12-01', '2026-12-31', ['account-1'])).toEqual([event]);
    expect(calls.filter((call) => call.command === 'calendar_fetch_events').at(-1)?.args).toMatchObject({ accountIds: ['account-1'] });
    expect(await api.clearCalendarCache()).toBe(4);

    store.setItem('minomeet_calendar_accounts', JSON.stringify([account, { ...account, id: 'account-2' }]));
    await api.cancelCalendarSignIn();
    await api.signOutCalendar('account-1');
    expect(JSON.parse(store.getItem('minomeet_calendar_accounts') || '[]').map((row: { id: string }) => row.id)).toEqual(['account-2']);
    await api.proactiveRefreshCalendar();
    expect(await api.signOutAllCalendar()).toBe(true);
    expect(calls.map((call) => call.command)).toContain('calendar_proactive_refresh');

    const opened = mock(() => null);
    (window as unknown as { open: typeof opened }).open = opened;
    failures.set('open_external_url', new Error('shell unavailable'));
    await api.openExternalUrl('https://example.test/docs');
    expect(opened).toHaveBeenCalledWith('https://example.test/docs', '_blank', 'noopener,noreferrer');
    expect(calls.find((call) => call.command === 'open_external_url')?.args).toEqual({ url: 'https://example.test/docs' });
    await expect(api.openExternalUrl('file:///etc/passwd')).rejects.toThrow('Blocked unsafe external URL scheme');
  });

  test('uses local calendar cache and account-by-account sign-out in browser mode', async () => {
    installWindow(false);
    const account = {
      id: 'browser-account', provider: 'google' as const, email: 'user@example.test',
      displayName: 'Browser User', color: '#4285f4', connectedAt: '2026-12-01T00:00:00Z', status: 'active' as const,
    };
    store.setItem('minomeet_calendar_accounts', JSON.stringify([account]));
    expect(await api.getCalendarAccounts()).toEqual([account]);
    expect(await api.retryKeychainAccess('browser-account', 'google')).toEqual(account);
    await expect(api.retryKeychainAccess('missing', 'google')).rejects.toThrow('Account not found');
    expect(await api.signOutAllCalendar()).toBe(true);
    expect(JSON.parse(store.getItem('minomeet_calendar_accounts') || '[]')).toEqual([]);

    store.setItem('minomeet_calendar_accounts', '{bad json');
    expect(await api.getCalendarAccounts()).toEqual([]);
  });

  test('generates grounded browser summaries with language and component preferences', async () => {
    installWindow(false);
    store.setItem('minomeet_settings_store', JSON.stringify({
      ...defaultSettings,
      summaryLanguage: 'same',
      transcriptionLanguage: 'auto',
      summaryComponents: { executiveSummary: false, actionItems: false, keyDecisions: false },
    }));
    const transcript = [
      { id: 't1', time: '00:01', speaker: 'Sam', text: 'We will deploy the release behind a staged rollout.' },
      { id: 't2', time: '00:15', speaker: 'Lee', text: 'The team will monitor errors and notify customers.' },
    ];

    const result = await api.summarize({ title: 'Release planning', transcript, language: 'es' });
    expect(result).toMatchObject({
      title: 'Release planning',
      attendees: ['Sam', 'Lee'],
      summary: '',
      keyDecisions: [],
      actionItems: [],
      language: 'Spanish',
      modelUsed: expect.stringContaining('qwen3.5:4b'),
    });
    expect(result.discussionHighlights).toContain('We will deploy the release behind a staged rollout.');
    expect(result.sectionsData).toBeDefined();

    store.setItem('minomeet_settings_store', JSON.stringify({
      ...defaultSettings,
      summaryLanguage: 'same',
      summaryComponents: { executiveSummary: true, actionItems: true, keyDecisions: true },
    }));
    const sparse = await api.summarize({ transcript: [], customPrompt: 'Keep it short' });
    expect(sparse.attendees).toEqual(['Participant']);
    expect(sparse.discussionHighlights).toEqual(['Session discussion recorded.']);
    expect(sparse.summary).toContain('Limited speech was captured');
  });

  test('enhances browser transcript text and reverts whole meetings or individual segments', async () => {
    installWindow(false);
    store.setItem('minomeet_meetings_store', JSON.stringify([meeting('enhance-1', {
      transcript: [
        { id: 't1', time: '00:01', speaker: 'Sam', text: '  we will do it tomorow with their support  ' },
        { id: 't2', time: '00:15', speaker: 'Lee', text: 'Already clear.' },
      ],
    })]));

    const enhanced = await api.enhanceTranscript('enhance-1');
    expect(enhanced).toMatchObject({ totalSegments: 2, changedCount: 1, keptOriginalCount: 1 });
    expect(enhanced.segments[0]).toMatchObject({
      originalText: '  we will do it tomorow with their support  ',
      enhancedText: "We will do it tomorrow with they're support.",
      changed: true,
    });
    expect(enhanced.segments[1].enhancedText).toBe('Already clear.');

    store.setItem('minomeet_meetings_store', JSON.stringify([meeting('enhance-1', {
      transcript: [
        { id: 't1', time: '00:01', text: 'Updated text.', originalText: 'Original text', enhanced: true, enhancedAt: '2026-12-01' },
        { id: 't2', time: '00:15', text: 'No source version' },
      ],
    })]));
    expect(await api.revertTranscriptSegment('enhance-1', 't1')).toBe(true);
    expect(await api.revertTranscriptSegment('enhance-1', 'missing')).toBe(false);
    expect(await api.revertTranscript('enhance-1')).toMatchObject({ meetingId: 'enhance-1', revertedCount: 1 });
    expect(await api.cancelEnhanceTranscript('enhance-1')).toBe(true);
  });

  test('normalizes native transcript enhancement results and preserves update fallbacks', async () => {
    setReply('transcript_enhance', {
      meeting_id: 'native-enhance', total_segments: 3, changed_count: 1, kept_original_count: 2,
      partial_timeout: true,
      segments: [{ id: 'segment-1', original_text: 'old', enhanced_text: 'new', changed: true, reason_kept: 'clear' }],
    });
    expect(await api.enhanceTranscript('native-enhance', { batchSize: 2 })).toEqual({
      meetingId: 'native-enhance', totalSegments: 3, changedCount: 1, keptOriginalCount: 2,
      partialTimeout: true,
      segments: [{ id: 'segment-1', originalText: 'old', enhancedText: 'new', changed: true, reasonKept: 'clear' }],
    });
    setReply('meeting_transcript_revert', { reverted_count: 2 });
    expect(await api.revertTranscript('native-enhance')).toEqual({ meetingId: 'native-enhance', revertedCount: 2 });
    setReply('transcript_segment_revert', false);
    expect(await api.revertTranscriptSegment('native-enhance', 'segment-1')).toBe(false);
    setReply('cancel_transcript_enhance', true);
    expect(await api.cancelEnhanceTranscript('native-enhance')).toBe(true);

    installWindow(false);
    const updated = meeting('cache-update', { title: 'Original', transcript: [{ id: 't1', text: 'Keep transcript' }] });
    store.setItem('minomeet_meetings_store', JSON.stringify([updated]));
    expect(await api.updateMeeting('cache-update', { title: 'Renamed', duration: '03:00', isPinned: true })).toMatchObject({
      title: 'Renamed', duration: '03:00', isPinned: true, transcript: updated.transcript,
    });
    const fallback = await api.updateMeeting('not-cached', { title: 'Fallback title' });
    expect(fallback).toMatchObject({ title: 'Fallback title', duration: '00:00', transcript: [], tags: ['General'] });
  });

  test('creates autosummarized meetings safely when generation succeeds or fails', async () => {
    const originalSummarize = api.summarize;
    const generated = { title: 'Review', summary: 'Ship in stages', template: 'Standard' } as any;
    api.summarize = async () => generated;
    try {
      setReply('api_save_transcript', { meeting_id: 'auto-summary' });
      const created = await api.createMeeting({
        id: 'client-auto', title: 'Review', duration: '02:45', autoSummarize: true,
        transcript: [{ id: 't-1', time: '00:01', speaker: 'Alex', text: 'Ship in stages.' }],
      });
      expect(created).toMatchObject({ id: 'auto-summary', summary: generated, summaryStatus: 'completed' });
      expect(calls.some(call => call.command === 'api_save_meeting_summary')).toBe(true);

      api.summarize = async () => { throw new Error('Summary engine offline'); };
      setReply('api_save_transcript', undefined);
      const fallback = await api.createMeeting({ id: 'auto-fallback', duration: 'invalid', autoSummarize: true, transcript: [{ text: 'Keep the transcript.' }] as any });
      expect(fallback).toMatchObject({ id: 'auto-fallback', duration: 'invalid', summary: undefined, summaryStatus: 'not_generated' });
    } finally {
      api.summarize = originalSummarize;
    }
  });

  test('updates or safely skips the local meeting cache', async () => {
    await api.updateLocalMeetingCache('meeting-cache', { title: 'No cache yet' });
    const cached = meeting('meeting-cache', { title: 'Before', transcript: [{ text: 'Keep this' }] });
    store.setItem('minomeet_meetings_store', JSON.stringify([cached]));
    await api.updateLocalMeetingCache('meeting-cache', { title: 'After' });
    expect(JSON.parse(store.getItem('minomeet_meetings_store') || '[]')[0]).toMatchObject({ title: 'After', transcript: cached.transcript });
    await api.updateLocalMeetingCache('missing', { title: 'Unused' });
    store.setItem('minomeet_meetings_store', '{malformed');
    await api.updateLocalMeetingCache('meeting-cache', { title: 'Still safe' });
  });

  test('uses semantic title fallbacks for meeting topics and generic transcripts', async () => {
    const originalQuery = api.queryActiveLLM;
    api.queryActiveLLM = async () => null;
    try {
      expect(await api.suggestMeetingTitle('We reviewed the sprint backlog.')).toBe('Sprint Planning & Standup Sync');
      expect(await api.suggestMeetingTitle('We reviewed the launch roadmap.')).toBe('Product Roadmap & Release Review');
      expect(await api.suggestMeetingTitle('We reviewed the backend architecture.')).toBe('Technical Architecture & System Sync');
      expect(await api.suggestMeetingTitle('We reviewed the quarterly budget.')).toBe('Quarterly Financial & Strategy Review');
      expect(await api.suggestMeetingTitle('We reviewed the Figma design prototype.')).toBe('Design Review & UI/UX Alignment');
      expect(await api.suggestMeetingTitle('We reviewed customer feedback.')).toBe('Client Strategy & Project Sync');
      expect(await api.suggestMeetingTitle('We reviewed the hiring interview.')).toBe('Team Operations & Hiring Sync');
      expect(await api.suggestMeetingTitle('We reviewed the security audit.')).toBe('Security & Compliance Review');
      expect(await api.suggestMeetingTitle('We reviewed the marketing campaign.')).toBe('Marketing & Growth Campaign Review');
      expect(await api.suggestMeetingTitle('Speaker 2: Please prepare the migration rollout', 'Fallback')).toBe('Please prepare the migration rollout');
      expect(await api.suggestMeetingTitle('Short', 'Caller fallback')).toBe('Caller fallback');
    } finally {
      api.queryActiveLLM = originalQuery;
    }
  });

  test('drafts follow-up emails from summary details and asks for a summary when needed', async () => {
    installWindow(false);
    expect(await api.generateFollowUpEmail('missing')).toMatchObject({
      modelUsed: 'Not Generated', needsSummary: true,
    });

    store.setItem('minomeet_meetings_store', JSON.stringify([meeting('email-meeting', {
      title: 'Release Review',
      summary: {
        summary: 'We agreed on a staged launch.', date: '2026-12-08', attendees: ['Alex', 'Morgan'],
        keyDecisions: ['Start at 10%'], actionItems: [{ task: 'Prepare dashboards', owner: '', due: '' }],
        nextSteps: ['Notify support'], modelUsed: 'Local Qwen',
      },
    })]));
    const email = await api.generateFollowUpEmail('email-meeting', 'action-oriented', undefined, 1);
    expect(email).toMatchObject({ subject: 'Next steps: Release Review', modelUsed: 'Local Qwen' });
    expect(email.body).toContain('Hi Alex, Morgan');
    expect(email.body).toContain('- Decision: Start at 10%');
    expect(email.body).toContain('- Unassigned: Prepare dashboards (Due: TBD)');

    store.setItem('minomeet_meetings_store', JSON.stringify([meeting('long-title', { title: 'A release review title that is intentionally long enough to require truncation and keep the subject within the email limit.' })]));
    const transcriptDraft = await api.generateFollowUpEmail('long-title', 'concise', undefined, 1, true);
    expect(transcriptDraft.subject).toStartWith('Outcomes:');
    expect(transcriptDraft.subject.length).toBeLessThan(75);
    expect(transcriptDraft.body).toContain('Aligned on project scope');
  });

  test('exports a backup without secrets and delegates native follow-up email generation', async () => {
    setReply('api_get_meetings', []);
    setReply('api_get_default_llm', null);
    setReply('api_get_model_config', null);
    setReply('api_get_transcript_config', null);
    setReply('api_get_live_timing_settings', null);
    setReply('get_recording_preferences', null);
    setReply('api_get_storage_stats', { audioFilesCount: 0 });
    const backup = JSON.parse(await api.exportBackup());
    expect(backup).toMatchObject({ app: 'Minomeet AI Meeting Assistant', totalMeetings: 0, meetings: [] });
    expect(JSON.stringify(backup.settings)).not.toContain('apiKey');

    setReply('api_generate_followup_email', { subject: 'Follow-up', body: 'Thanks for meeting.', modelUsed: 'Built-in AI' });
    expect(await api.generateFollowUpEmail('meeting-id', 'concise', 'followup', 3, true)).toEqual({
      subject: 'Follow-up', body: 'Thanks for meeting.', modelUsed: 'Built-in AI',
    });
    expect(calls.find(call => call.command === 'api_generate_followup_email')?.args).toMatchObject({ meetingId: 'meeting-id', tone: 'concise', variantSeed: 3, allowTranscriptExcerpt: true });
    expect((await api.restoreBackup('{invalid')).success).toBe(false);
  });

  test('routes model download, diagnosis, and folder fallback commands', async () => {
    setReply('whisper_get_available_models', [{ name: 'base', status: 'Available' }]);
    setReply('parakeet_get_available_models', []);
    setReply('whisper_is_model_loaded', true);
    setReply('whisper_validate_model_ready', 'base');
    setReply('whisper_get_models_directory', '/tmp/models');
    const downloaded = await api.downloadTranscriptionModel('whisper-base');
    expect(downloaded).toMatchObject({ id: 'whisper-base', status: 'downloaded' });
    expect(calls.some(call => call.command === 'whisper_download_model')).toBe(true);
    const diagnostics = await api.testTranscriptionEngine();
    expect(diagnostics).toMatchObject({ healthy: true, isLoaded: true, modelName: 'base', modelsDir: '/tmp/models' });

    failures.set('open_models_folder', new Error('Primary folder command failed'));
    expect(await api.openModelsFolder()).toBeUndefined();
    expect(calls.some(call => call.command === 'open_parakeet_models_folder')).toBe(true);
  });

  test('opens requested folders and falls back cleanly if native folder opening fails', async () => {
    expect(await api.openFolder('models')).toEqual({ success: true, path: 'models' });
    expect(await api.openFolder('data')).toEqual({ success: true, path: 'data' });
    expect(await api.openFolder()).toEqual({ success: true, path: 'recordings' });
    failures.set('open_models_folder', new Error('Folder unavailable'));
    expect(await api.openFolder('models')).toEqual({ success: true, path: 'models' });

    installWindow(false);
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true, writable: true,
      value: async () => ({ ok: true, json: async () => ({ path: '/tmp/recordings' }) }),
    });
    expect(await api.openFolder()).toEqual({ success: true, path: '/tmp/recordings' });
  });
});
