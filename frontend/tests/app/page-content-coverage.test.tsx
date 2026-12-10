// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { MeetingSummary, TranscriptSegmentData } from '../../src/types';
import type { MeetingDetailsResponse } from '../../src/app/meeting-details/page';
import type { ModelConfig } from '../../src/components/ModelSettingsModal';

const events: Array<{ name: string; payload: unknown }> = [];
const toasts: string[] = [];
const invokes: Array<{ name: string; args?: Record<string, unknown> }> = [];
let invokeError: Error | null = null;
let aiSummary: MeetingSummary | null = null;
let summaryStatus = 'idle';
let isModelConfigLoading = false;
let transcripts: Array<{ text: string }> = [];
let currentSummaryOptions: Record<string, unknown> | null = null;
const generatedPrompts: string[] = [];
let selectedTemplate: Record<string, unknown> = { id: 'standard', name: 'Standard' };
let openedModelSettings = 0;
let currentSummaryText = '';
let isSummaryDirty = false;

const modelConfig: ModelConfig = { provider: 'openai', model: 'gpt-4o', whisperModel: 'base' };
const setModelConfig = () => undefined;
const meetingData = {
  get transcripts() { return transcripts; },
  get aiSummary() { return aiSummary; },
  meetingTitle: 'Planning',
  isSaving: false,
  isSummaryDirty,
  blockNoteSummaryRef: { current: null },
  updateMeetingTitle: async () => undefined,
  setAiSummary: () => undefined,
  saveAllChanges: async () => undefined,
  handleSaveSummary: async () => undefined,
  handleSummaryChange: (text: string) => { currentSummaryText = text; },
  setIsSummaryDirty: (value: boolean) => { isSummaryDirty = value; },
};
const generateSummary = async (prompt = '') => { generatedPrompts.push(prompt); };
const stopSummary = async () => undefined;
const regenerateSummary = async () => undefined;
const selectTemplate = (template: Record<string, unknown>) => { selectedTemplate = template; };

mock.module('framer-motion', () => ({ motion: { div: (props: React.HTMLAttributes<HTMLDivElement>) => <div {...props} /> } }));
mock.module('@/components/Sidebar/SidebarProvider', () => ({ useSidebar: () => ({ serverAddress: 'http://localhost' }) }));
mock.module('@/lib/analytics', () => ({ default: { trackPageView: mock(() => undefined) } }));
mock.module('@tauri-apps/api/core', () => ({
  invoke: async (name: string, args?: Record<string, unknown>) => {
    invokes.push({ name, args });
    if (invokeError) throw invokeError;
    return undefined;
  },
}));
mock.module('@tauri-apps/api/event', () => ({ emit: async (name: string, payload: unknown) => { events.push({ name, payload }); } }));
mock.module('sonner', () => ({ toast: {
  success: (message: string) => toasts.push(`success:${message}`),
  error: (message: string) => toasts.push(`error:${message}`),
} }));
mock.module('@/components/MeetingDetails/TranscriptPanel', () => ({
  TranscriptPanel: (props: { onPromptChange: (prompt: string) => void; transcripts: Array<{ text: string }> }) => (
    <section data-testid="transcript-panel">
      <span>{props.transcripts.map((line) => line.text).join('|')}</span>
      <button onClick={() => props.onPromptChange('focus on decisions')}>Set prompt</button>
    </section>
  ),
}));
mock.module('@/components/MeetingDetails/SummaryPanel', () => ({
  SummaryPanel: (props: {
    onOpenModelSettings: (open: () => void) => void;
    onSaveModelConfig: (config?: ModelConfig) => Promise<void>;
    onTemplateSelect: (template: Record<string, unknown>) => void;
    onSummaryChange: (text: string) => void;
    customPrompt: string;
  }) => (
    <section data-testid="summary-panel" data-prompt={props.customPrompt}>
      <button onClick={() => props.onOpenModelSettings(() => { openedModelSettings += 1; })}>Register settings opener</button>
      <button onClick={() => props.onSaveModelConfig(modelConfig)}>Save model config</button>
      <button onClick={() => props.onTemplateSelect({ id: 'custom', name: 'Custom' })}>Select template</button>
      <button onClick={() => props.onSummaryChange('Edited summary')}>Edit summary</button>
      <span>{String(selectedTemplate.id)}</span>
    </section>
  ),
}));
mock.module('@/components/MeetingDetails/MeetingDetailsSplitView', () => ({
  MeetingDetailsSplitView: (props: {
    activeTab: string;
    onTabChange: (tab: 'transcript' | 'summary') => void;
    transcript: React.ReactNode;
    summary: React.ReactNode;
  }) => (
    <main data-active-tab={props.activeTab}>
      <button onClick={() => props.onTabChange('transcript')}>Transcript tab</button>
      <button onClick={() => props.onTabChange('summary')}>Summary tab</button>
      {props.transcript}{props.summary}
    </main>
  ),
}));
mock.module('@/hooks/meeting-details/useMeetingData', () => ({ useMeetingData: () => meetingData }));
mock.module('@/hooks/meeting-details/useSummaryGeneration', () => ({
  useSummaryGeneration: (options: Record<string, unknown>) => {
    currentSummaryOptions = options;
    return {
      summaryStatus,
      summaryError: null,
      handleGenerateSummary: generateSummary,
      handleStopGeneration: stopSummary,
      handleRegenerateSummary: regenerateSummary,
      getSummaryStatusMessage: () => 'Ready',
    };
  },
}));
mock.module('@/hooks/meeting-details/useTemplates', () => ({
  useTemplates: () => ({
    availableTemplates: [selectedTemplate],
    selectedTemplate,
    handleTemplateSelection: selectTemplate,
  }),
}));
mock.module('@/hooks/meeting-details/useCopyOperations', () => ({ useCopyOperations: () => ({
  handleCopyTranscript: async () => undefined,
  handleCopySummary: async () => undefined,
}) }));
mock.module('@/hooks/meeting-details/useMeetingOperations', () => ({ useMeetingOperations: () => ({
  handleOpenMeetingFolder: async () => undefined,
}) }));
mock.module('@/contexts/ConfigContext', () => ({ useConfig: () => ({ modelConfig, setModelConfig, isModelConfigLoading }) }));

const { default: PageContent } = await import('../../src/app/meeting-details/page-content');
let renderer: ReactTestRenderer | undefined;
const meeting: MeetingDetailsResponse = {
  id: 'meeting-1', title: 'Planning', created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z',
  transcripts: [{ id: 'transcript-1', text: 'first transcript', timestamp: '00:00' }], folder_path: '/tmp/meeting-1',
};

async function mount(overrides: Partial<React.ComponentProps<typeof PageContent>> = {}) {
  await act(async () => {
    renderer = create(<PageContent meeting={meeting} summaryData={null} initialSummary={null} {...overrides} />);
  });
}

beforeEach(() => {
  events.length = 0;
  toasts.length = 0;
  invokes.length = 0;
  invokeError = null;
  aiSummary = null;
  summaryStatus = 'idle';
  isModelConfigLoading = false;
  transcripts = [{ text: 'first transcript' }];
  currentSummaryOptions = null;
  generatedPrompts.length = 0;
  selectedTemplate = { id: 'standard', name: 'Standard' };
  openedModelSettings = 0;
  currentSummaryText = '';
  isSummaryDirty = false;
});

afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = undefined;
});

describe('meeting details page content', () => {
  it('tracks the view, wires transcript and summary actions, and preserves manual tab selection', async () => {
    aiSummary = { markdown: 'Existing summary' } as MeetingSummary;
    await mount({
      segments: [{ id: 'segment-1', timestamp: 0, text: 'loaded segment' } satisfies TranscriptSegmentData], hasMore: true, isLoadingMore: false,
      totalCount: 4, loadedCount: 2, onLoadMore: () => undefined,
    });
    expect(renderer!.root.findByType('main').props['data-active-tab']).toBe('summary');
    expect(renderer!.root.findByProps({ 'data-testid': 'transcript-panel' }).findByType('span').children).toEqual(['first transcript']);
    expect(currentSummaryOptions).toMatchObject({ meeting, modelConfig, selectedTemplate });

    await act(async () => renderer!.root.findAllByType('button').find(button => button.children.includes('Transcript tab'))!.props.onClick());
    aiSummary = { markdown: 'Updated summary' } as MeetingSummary;
    await act(async () => renderer!.update(<PageContent meeting={meeting} summaryData={null} initialSummary={null} />));
    expect(renderer!.root.findByType('main').props['data-active-tab']).toBe('transcript');

    await act(async () => renderer!.root.findAllByType('button').find(button => button.children.includes('Set prompt'))!.props.onClick());
    expect(renderer!.root.findByProps({ 'data-testid': 'summary-panel' }).props['data-prompt']).toBe('focus on decisions');
    await act(async () => renderer!.root.findAllByType('button').find(button => button.children.includes('Register settings opener'))!.props.onClick());
    const openSettings = currentSummaryOptions?.onOpenModelSettings as (() => void) | undefined;
    openSettings?.();
    expect(openedModelSettings).toBe(1);

    await act(async () => renderer!.root.findAllByType('button').find(button => button.children.includes('Select template'))!.props.onClick());
    expect(selectedTemplate.id).toBe('custom');
    await act(async () => renderer!.root.findAllByType('button').find(button => button.children.includes('Edit summary'))!.props.onClick());
    expect(currentSummaryText).toBe('Edited summary');
  });

  it('auto-generates once only after configuration and transcript data are ready', async () => {
    isModelConfigLoading = true;
    transcripts = [];
    let completed = 0;
    await mount({ shouldAutoGenerate: true, onAutoGenerateComplete: () => { completed += 1; } });
    expect(generatedPrompts).toHaveLength(0);
    isModelConfigLoading = false;
    transcripts = [{ text: 'ready transcript' }];
    await act(async () => renderer!.update(<PageContent
      meeting={meeting} summaryData={null} initialSummary={null} shouldAutoGenerate
      onAutoGenerateComplete={() => { completed += 1; }}
    />));
    expect(generatedPrompts).toEqual(['']);
    expect(completed).toBe(1);
    await act(async () => renderer!.update(<PageContent
      meeting={meeting} summaryData={null} initialSummary={null} shouldAutoGenerate
      onAutoGenerateComplete={() => { completed += 1; }}
    />));
    expect(generatedPrompts).toHaveLength(1);
  });

  it('saves model settings and reports both success and backend failures', async () => {
    await mount();
    await act(async () => renderer!.root.findAllByType('button').find(button => button.children.includes('Save model config'))!.props.onClick());
    expect(invokes[0]).toEqual({
      name: 'api_save_model_config',
      args: { provider: 'openai', model: 'gpt-4o', whisperModel: 'base', apiKey: null, ollamaEndpoint: null },
    });
    expect(events).toEqual([{ name: 'model-config-updated', payload: modelConfig }]);
    expect(toasts).toContain('success:Model settings saved successfully');

    invokeError = new Error('database unavailable');
    await act(async () => renderer!.root.findAllByType('button').find(button => button.children.includes('Save model config'))!.props.onClick());
    expect(toasts).toContain('error:Failed to save model settings');
    expect(events).toHaveLength(1);
  });
});
