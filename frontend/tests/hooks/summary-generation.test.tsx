// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { useEffect, useState } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { parseSummaryContent } from '../../src/lib/summary-content';
import type { MeetingSummary, SummaryProcessResponse } from '../../src/types';

// Bun shares module mocks between test files; restore application modules after this suite.
const originalCore = { ...await import('@tauri-apps/api/core') };
const originalNavigation = { ...await import('next/navigation') };
const originalRecordingState = { ...await import('../../src/contexts/RecordingStateContext') };
const originalAnalytics = { ...await import('../../src/lib/analytics') };
const originalPreferences = { ...await import('../../src/lib/summary-language-preferences') };
const originalToast = { ...await import('sonner') };
afterAll(() => {
  mock.module('@tauri-apps/api/core', () => originalCore);
  mock.module('next/navigation', () => originalNavigation);
  mock.module('../../src/contexts/RecordingStateContext', () => originalRecordingState);
  mock.module('../../src/lib/analytics', () => originalAnalytics);
  mock.module('../../src/lib/summary-language-preferences', () => originalPreferences);
  mock.module('sonner', () => originalToast);
});

mock.module('next/navigation', () => ({ usePathname: () => '/meeting-details', useRouter: () => ({}) }));
mock.module('../../src/contexts/RecordingStateContext', () => ({ useRecordingState: () => ({ isRecording: false }) }));
const notify = mock(() => {});
mock.module('sonner', () => ({ toast: { info: notify, error: notify, success: notify, warning: notify } }));
const trackCompletion = mock(async (..._args: Parameters<typeof originalAnalytics.default.trackSummaryGenerationCompleted>) => {});
const trackCustomPrompt = mock(async (_length: number) => {});
mock.module('../../src/lib/analytics', () => ({ default: {
  trackBackendConnection() {}, trackSummaryGenerationStarted: async () => {}, trackCustomPromptUsed: trackCustomPrompt,
  trackSummaryGenerationCompleted: trackCompletion,
} }));
let startProcess: () => Promise<{ process_id: string }>;
let getSummary: (meetingId: string) => Promise<SummaryProcessResponse>;
let transcriptPage: { transcripts: Array<{ text: string; timestamp: string }>; total_count: number };
let ollamaModels: unknown[];
let builtinModelReady: boolean;
let commandFailures: Map<string, Error>;
let cancelResult: { cancelled: boolean } = { cancelled: true };
const invoke = mock(async (command: string, args?: Record<string, unknown>): Promise<unknown> => {
  const failure = commandFailures.get(command);
  if (failure) throw failure;
  if (command === 'api_get_meetings') return [];
  if (command === 'doodle_sync') return null;
  if (command === 'api_get_summary') return getSummary(args!.meetingId as string);
  if (command === 'api_get_meeting_transcripts') return transcriptPage;
  if (command === 'get_ollama_models') return ollamaModels;
  if (command === 'builtin_ai_is_model_ready') return builtinModelReady;
  if (command === 'api_process_transcript') return startProcess();
  if (command === 'api_cancel_summary') return cancelResult;
  throw new Error(`Unexpected command: ${command}`);
});
mock.module('@tauri-apps/api/core', () => ({ ...originalCore, invoke }));
mock.module('../../src/lib/summary-language-preferences', () => ({
  readCachedDetectedSummaryLanguage: async () => null,
  detectAndCacheSummaryLanguage: async () => ({ language: 'en' }),
  readMeetingSummaryLanguage: async () => ({ language: 'en', storage: 'metadata' }),
}));
const { SidebarProvider, useSidebar } = await import('../../src/components/Sidebar/SidebarProvider');
const { useSummaryGeneration } = await import('../../src/hooks/meeting-details/useSummaryGeneration');

const response = (overrides: Partial<SummaryProcessResponse> = {}): SummaryProcessResponse => ({
  meeting_id: 'meeting-a', status: 'pending', start: 'attempt-a', end: null,
  data: null, error: null, meetingName: 'Meeting A', ...overrides,
});
let configuredModel = 'test';
let configuredProvider: 'ollama' | 'builtin-ai' = 'ollama';
let modelConfigLoading = false;
const openModelSettings = mock(() => {});
const updateMeeting = mock(async () => {});
let state: ReturnType<typeof useSummaryGeneration>;
function Status({ initialSummary, meetingId = 'meeting-a' }: {
  initialSummary: SummaryProcessResponse; meetingId?: string;
}) {
  const [summary, setAiSummary] = useState<MeetingSummary | null>(() => parseSummaryContent(initialSummary.data));
  const [title, updateMeetingTitle] = useState('Original title');
  state = useSummaryGeneration({
    meeting: { id: meetingId, created_at: '2026-09-01T00:00:00Z' },
    transcripts: [], modelConfig: { provider: configuredProvider, model: configuredModel, whisperModel: 'base' },
    isModelConfigLoading: modelConfigLoading, selectedTemplate: 'daily_standup',
    setAiSummary, updateMeetingTitle, initialSummary,
    onOpenModelSettings: openModelSettings, onMeetingUpdated: updateMeeting,
  });
  return <output>{state.summaryStatus}:{state.summaryError}:{title}:{JSON.stringify(summary)}</output>;
}

let renderer: ReactTestRenderer;
const timers = new Map<number, () => Promise<void>>();
let nextTimer = 0;
const realSetInterval = globalThis.setInterval;
const realClearInterval = globalThis.clearInterval;
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
beforeEach(() => {
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: Object.assign(new EventTarget(), { visibilityState: 'visible' }),
  });
  renderer = undefined as unknown as ReactTestRenderer;
  configuredModel = 'test'; configuredProvider = 'ollama'; modelConfigLoading = false;
  transcriptPage = { transcripts: [{ text: 'Meeting transcript', timestamp: '00:00' }], total_count: 1 };
  ollamaModels = [{ name: 'test' }]; builtinModelReady = true; commandFailures = new Map();
  cancelResult = { cancelled: true };
  openModelSettings.mockClear(); updateMeeting.mockClear(); trackCustomPrompt.mockClear();
  timers.clear(); notify.mockClear(); trackCompletion.mockClear(); invoke.mockClear();
  getSummary = async () => response();
  startProcess = async () => ({ process_id: 'attempt-a' });
  globalThis.setInterval = ((callback: () => Promise<void>) => {
    const id = ++nextTimer; timers.set(id, callback); return id;
  }) as typeof setInterval;
  globalThis.clearInterval = ((id: number) => { timers.delete(id); }) as typeof clearInterval;
});
afterEach(async () => {
  if (renderer) await act(async () => renderer.unmount());
  globalThis.setInterval = realSetInterval;
  globalThis.clearInterval = realClearInterval;
  if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
  else Reflect.deleteProperty(globalThis, 'document');
});
async function show(initialSummary: SummaryProcessResponse | null, meetingId = 'meeting-a') {
  await act(async () => {
    const view = <SidebarProvider>{initialSummary && <Status key={meetingId} initialSummary={initialSummary} meetingId={meetingId} />}</SidebarProvider>;
    if (renderer) renderer.update(view); else renderer = create(view);
  });
}
const text = () => JSON.stringify(renderer.toJSON());
async function tick() {
  await act(async () => { for (const callback of [...timers.values()]) callback(); });
}

describe('summary state restored when returning to a meeting', () => {
  test('repeated recovery read failures end regeneration and retain visible notes', async () => {
    await show(response({ data: { markdown: 'Previous summary' } }));
    getSummary = async () => { throw new Error('Database unavailable'); };
    await tick();
    expect(state.summaryStatus).toBe('error');
    expect(state.summaryError).toContain('Database unavailable');
    expect(text()).toContain('Previous summary');
    expect(timers.size).toBe(0);
  });

  test('failed cancellation recovery ends loading without discarding visible notes', async () => {
    await show(response({ data: { markdown: 'Previous summary' } }));
    let reads = 0;
    getSummary = async () => {
      if (++reads === 1) return response({ status: 'cancelled' });
      throw new Error('Database unavailable');
    };
    await tick();
    expect(state.summaryStatus).toBe('error');
    expect(text()).toContain('Previous summary');
    expect(timers.size).toBe(0);
  });

  test.each(['read', 'callback'])('polling stops when %s fails and its error callback also rejects', async (failure) => {
    function RejectingConsumer() {
      const { startSummaryPolling } = useSidebar();
      useEffect(() => {
        startSummaryPolling('meeting-a', 'attempt-a', async () => {
          throw new Error('Consumer failed');
        });
      }, [startSummaryPolling]);
      return null;
    }
    await act(async () => {
      renderer = create(<SidebarProvider><RejectingConsumer /></SidebarProvider>);
    });
    getSummary = async () => {
      if (failure === 'read') throw new Error('Database unavailable');
      return response({ status: 'completed', data: { markdown: 'Finished summary' } });
    };
    await tick();
    expect(timers.size).toBe(0);
  });

  test('resumes pending generation after leaving and returning, then displays completion', async () => {
    await show(response());
    expect(text()).toContain('processing');
    await show(null);
    expect(timers.size).toBe(0);
    await show(response());
    expect(text()).toContain('processing');
    getSummary = async () => response({ status: 'completed', data: { markdown: 'Finished summary' }, meetingName: 'New title' });
    await tick();
    expect(text()).toContain('completed');
    expect(text()).toContain('Finished summary');
    expect(text()).toContain('New title');
    expect(timers.size).toBe(0);
  });

  test('keeps regeneration loading with old content and restores content on failure', async () => {
    await show(response({ data: { markdown: 'Previous summary' } }));
    expect(text()).toContain('processing');
    getSummary = async () => response({ status: 'failed', error: 'Model unavailable', data: { markdown: 'Previous summary' } });
    await tick();
    expect(text()).toContain('completed');
    expect(text()).toContain('Previous summary');
  });

  test('shows a failure that happened while the meeting was closed', async () => {
    await show(response({ status: 'failed', error: 'Model unavailable' }));
    expect(text()).toContain('error');
    expect(text()).toContain('Model unavailable');
    expect(timers.size).toBe(0);
  });

  test('keeps restored notes and exposes a regeneration failure that happened while away', async () => {
    await show(response({ status: 'failed', error: 'Model unavailable', data: { markdown: 'Previous summary' } }));
    expect(state.summaryStatus).toBe('error');
    expect(text()).toContain('Model unavailable');
    expect(text()).toContain('Previous summary');
    expect(notify).not.toHaveBeenCalled();
  });

  test('ordinary rerenders keep the existing poll attached', async () => {
    const initial = response();
    await show(initial);
    const timer = [...timers.keys()][0];
    await show(initial);
    expect([...timers.keys()]).toEqual([timer]);
    getSummary = async () => response({ status: 'completed', data: { markdown: 'Finished summary' } });
    await tick();
    expect(state.summaryStatus).toBe('completed');
  });

  test('hydrates completed and cancelled records without replaying notifications or analytics', async () => {
    await show(response({ status: 'completed', data: { markdown: 'Finished while away' } }));
    expect(state.summaryStatus).toBe('completed');
    expect(text()).toContain('Finished while away');
    await show(null);
    await show(response({ status: 'cancelled', data: { markdown: 'Restored summary' } }));
    expect(state.summaryStatus).toBe('completed');
    expect(text()).toContain('Restored summary');
    expect(timers.size).toBe(0);
    expect(notify).not.toHaveBeenCalled();
    expect(trackCompletion).not.toHaveBeenCalled();
  });

  test('ignores a response belonging to another meeting', async () => {
    await show(response({ meeting_id: 'meeting-b' }));
    expect(state.summaryStatus).toBe('idle');
    expect(timers.size).toBe(0);
  });

  test('Stop uses the restored process token', async () => {
    await show(response());
    await act(async () => state.handleStopGeneration());
    expect(invoke.mock.calls).toContainEqual(['api_cancel_summary', { meetingId: 'meeting-a', processId: 'attempt-a' }]);
    expect(state.summaryStatus).toBe('idle');
    expect(timers.size).toBe(0);
  });

  test('exposes readable status labels and handles a stop request while no process is active', async () => {
    await show(response({ status: 'idle', start: null }));
    expect([
      state.getSummaryStatusMessage('processing'),
      state.getSummaryStatusMessage('summarizing'),
      state.getSummaryStatusMessage('regenerating'),
      state.getSummaryStatusMessage('completed'),
      state.getSummaryStatusMessage('error'),
      state.getSummaryStatusMessage('idle'),
    ]).toEqual([
      'Processing transcript...', 'Generating summary...', 'Regenerating summary...',
      'Summary completed', 'Error generating summary', '',
    ]);
    await act(async () => state.handleStopGeneration());
    expect(state.summaryStatus).toBe('idle');
    expect(notify).toHaveBeenCalledWith('Summary generation stopped', expect.any(Object));
    expect(invoke).not.toHaveBeenCalledWith('api_cancel_summary', expect.anything());
  });

  test('keeps a live process polling when stop is rejected or reports that it is finishing', async () => {
    await show(response());
    cancelResult = { cancelled: false };
    await act(async () => state.handleStopGeneration());
    expect(state.summaryStatus).toBe('processing');
    expect(notify).toHaveBeenCalledWith('Summary is already finishing', expect.any(Object));
    expect(timers.size).toBe(1);

    const originalError = console.error;
    console.error = () => {};
    try {
      commandFailures.set('api_cancel_summary', new Error('cancel command failed'));
      await act(async () => state.handleStopGeneration());
      expect(notify).toHaveBeenCalledWith('Failed to stop summary generation', expect.any(Object));
      expect(timers.size).toBe(1);
    } finally {
      console.error = originalError;
    }
  });

  test('marks completed responses with no usable notes as a retryable failure', async () => {
    await show(response({ status: 'idle', start: null }));
    await act(async () => state.handleGenerateSummary());
    getSummary = async () => response({ status: 'completed', data: { markdown: '   ' } });
    await tick();
    expect(state.summaryStatus).toBe('error');
    expect(state.summaryError).toBe('Summary generation completed without visible content. Please retry.');
    expect(trackCompletion.mock.calls[0]?.[4]).toBe('empty_result');
    expect(timers.size).toBe(0);
  });

  test('rejects regeneration when the meeting has no saved transcript lines', async () => {
    transcriptPage = { transcripts: [], total_count: 0 };
    await show(response({ status: 'completed', data: { markdown: 'Existing notes' } }));
    await act(async () => state.handleRegenerateSummary());
    expect(notify).toHaveBeenCalledWith('No transcripts available for summary regeneration');
    expect(invoke).not.toHaveBeenCalledWith('api_process_transcript', expect.anything());
    expect(text()).toContain('Existing notes');
  });

  test('a late completion from meeting A cannot change meeting B', async () => {
    let resolve!: (value: SummaryProcessResponse) => void;
    getSummary = () => new Promise(done => { resolve = done; });
    await show(response());
    await tick();
    await show(response({ meeting_id: 'meeting-b', status: 'idle', start: null }), 'meeting-b');
    await act(async () => resolve(response({ status: 'completed', data: { markdown: 'Wrong meeting' } })));
    expect(state.summaryStatus).toBe('idle');
    expect(text()).not.toContain('Wrong meeting');
    expect(notify).not.toHaveBeenCalled();
  });

  test('leaving before the start response arrives keeps the backend job running for a later visit', async () => {
    let resolve!: (value: { process_id: string }) => void;
    startProcess = () => new Promise(done => { resolve = done; });
    await show(response({ status: 'idle', start: null }));
    let generation!: Promise<void>;
    await act(async () => { generation = state.handleGenerateSummary(); });
    await show(null);
    await act(async () => { resolve({ process_id: 'attempt-a' }); await generation; });
    expect(invoke.mock.calls.filter(([command]) => command === 'api_cancel_summary')).toEqual([]);
    expect(timers.size).toBe(0);
    await show(response());
    expect(state.summaryStatus).toBe('processing');
    getSummary = async () => response({ status: 'completed', data: { markdown: 'Finished summary' } });
    await tick();
    expect(state.summaryStatus).toBe('completed');
  });

  test('completion analytics retain the model used to start the attempt after settings change', async () => {
    const initial = response({ status: 'idle', start: null });
    await show(initial);
    await act(async () => state.handleGenerateSummary());
    configuredModel = 'different-model';
    await show(initial);
    getSummary = async () => response({ status: 'completed', data: { markdown: 'Finished summary' } });
    await tick();
    expect(trackCompletion.mock.calls[0]?.slice(0, 3)).toEqual(['ollama', 'test', true]);
  });

  test('old in-flight poll cannot stop a resumed poll for the same process', async () => {
    let resolve!: (value: SummaryProcessResponse) => void;
    getSummary = () => new Promise(done => { resolve = done; });
    await show(response());
    await tick();
    await show(null);
    await show(response());
    await act(async () => resolve(response({ status: 'completed', data: { markdown: 'Finished summary' } })));
    getSummary = async () => response({ status: 'completed', data: { markdown: 'Finished summary' } });
    await tick();
    expect(state.summaryStatus).toBe('completed');
    expect(text()).toContain('Finished summary');
  });

  test('preflight handles loading configuration, empty transcripts, and transcript read failures', async () => {
    modelConfigLoading = true;
    await show(response({ status: 'idle', start: null }));
    await act(async () => state.handleGenerateSummary());
    expect(notify).toHaveBeenCalledWith('Loading model configuration, please wait...');
    expect(invoke).not.toHaveBeenCalledWith('api_get_meeting_transcripts', expect.anything());

    modelConfigLoading = false;
    transcriptPage = { transcripts: [], total_count: 0 };
    await show(response({ status: 'idle', start: null }));
    await act(async () => state.handleGenerateSummary());
    expect(state.summaryError).toBe('No transcripts available for summary');

    commandFailures.set('api_get_meeting_transcripts', new Error('Database unavailable'));
    await show(response({ status: 'idle', start: null }));
    await act(async () => state.handleGenerateSummary());
    expect(state.summaryError).toBe('No transcripts available for summary');
    expect(notify).toHaveBeenCalledWith('Failed to fetch transcripts for summary generation');
  });

  test('preflight rejects unavailable Ollama and built-in model configurations', async () => {
    ollamaModels = [];
    await show(response({ status: 'idle', start: null }));
    await act(async () => state.handleGenerateSummary());
    expect(state.summaryError).toBe('No Ollama models found. Please download gemma3:1b from Model Settings.');

    configuredProvider = 'builtin-ai';
    configuredModel = '';
    await show(response({ status: 'idle', start: null }));
    await act(async () => state.handleGenerateSummary());
    expect(state.summaryError).toBe('No built-in AI model selected. Please select a model in settings.');
    expect(openModelSettings).toHaveBeenCalledTimes(1);
    expect(invoke).not.toHaveBeenCalledWith('builtin_ai_is_model_ready', expect.anything());

    configuredModel = 'qwen3.5:4b';
    builtinModelReady = false;
    await show(response({ status: 'idle', start: null }));
    await act(async () => state.handleGenerateSummary());
    expect(state.summaryError).toBe('Built-in AI model is not ready. Please check model settings.');
    expect(openModelSettings).toHaveBeenCalledTimes(2);
  });

  test('generation failures retain a useful message and finish prompt analytics once', async () => {
    await show(response({ status: 'idle', start: null }));
    startProcess = async () => { throw new Error('Provider rejected the prompt'); };
    await act(async () => state.handleGenerateSummary('  Focus on decisions  '));

    expect(state.summaryStatus).toBe('error');
    expect(state.summaryError).toBe('Provider rejected the prompt');
    expect(trackCustomPrompt).toHaveBeenCalledWith('Focus on decisions'.length);
    expect(trackCompletion.mock.calls[0]?.slice(0, 3)).toEqual(['ollama', 'test', false]);
    expect(trackCompletion.mock.calls[0]?.[4]).toBe('generation_error');
  });

  test('completed polling updates the title, refreshes the meeting and tracks fallback output', async () => {
    await show(response({ status: 'idle', start: null }));
    await act(async () => state.handleGenerateSummary());
    getSummary = async () => response({
      status: 'completed',
      data: { markdown: 'Generated notes', MeetingName: 'Renamed meeting', normalization_fallback: true },
    });
    await tick();

    expect(state.summaryStatus).toBe('completed');
    expect(text()).toContain('Generated notes');
    expect(text()).toContain('Renamed meeting');
    expect(updateMeeting).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith('Summary generated with fallback', expect.any(Object));
    expect(trackCompletion.mock.calls[0]?.slice(0, 3)).toEqual(['ollama', 'test', true]);
    expect(trackCompletion.mock.calls[0]?.[4]).toBe('fallback');
  });
});
