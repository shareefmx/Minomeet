// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

const mockPaths = [
  '@/components/AISummary/BlockNoteSummaryView',
  '@/components/EmptyStateSummary',
  '@/components/MeetingDetails/SummaryGeneratorButtonGroup',
  '@/components/MeetingDetails/SummaryUpdaterButtonGroup',
  '@/components/MeetingDetails/MeetingInsightsCard',
  '@/components/MeetingDetails/ActionItemSyncModal',
  '@/components/ui/button',
  '@/components/ui/popover',
  '@/components/LanguagePickerPopover',
  '@/hooks/useRecentLanguages',
  '@/lib/analytics',
  '@/lib/summary-language-preferences',
  'sonner',
];
const originalModules = await Promise.all(mockPaths.map(async path => [path, await import(path)] as const));

let loadedLanguage: { language: string | null; storage: 'metadata' | 'local_fallback' } = { language: null, storage: 'metadata' };
let saveResult: { language: string | null; storage: 'metadata' | 'local_fallback' } = { language: null, storage: 'metadata' };
let loadFailure: Error | null = null;
let saveFailure: Error | null = null;
const recentlyAdded: string[] = [];
const addRecent = mock((language: string) => recentlyAdded.push(language));
const readMeetingSummaryLanguage = mock(async (meetingId: string) => {
  if (meetingId !== 'meeting-1') throw new Error('unexpected meeting');
  if (loadFailure) throw loadFailure;
  return loadedLanguage;
});
const saveMeetingSummaryLanguage = mock(async (meetingId: string, language: string | null) => {
  if (meetingId !== 'meeting-1') throw new Error('unexpected meeting');
  if (saveFailure) throw saveFailure;
  return { ...saveResult, language };
});
const toastCalls: Array<[string, string]> = [];
const trackButtonClick = mock(() => undefined);
const saveAll = mock(async () => undefined);
const copySummary = mock(async () => undefined);
const saveSummary = mock(async () => undefined);
const regenerateSummary = mock(async () => undefined);
const generateSummary = mock(async () => undefined);

const MockBlockNoteSummaryView = React.forwardRef((props: { onRegenerateSummary: () => void; onSave: () => void; onSummaryChange: () => void; onDirtyChange: () => void }, ref: React.ForwardedRef<unknown>) => <section ref={ref as React.Ref<HTMLElement>}>
    <button title="regenerate-summary" onClick={props.onRegenerateSummary}>Regenerate</button>
    <button title="save-summary" onClick={props.onSave}>Save summary</button>
    <button title="change-summary" onClick={props.onSummaryChange}>Change summary</button>
    <button title="dirty-summary" onClick={props.onDirtyChange}>Dirty summary</button>
  </section>);
MockBlockNoteSummaryView.displayName = 'MockBlockNoteSummaryView';
mock.module('@/components/AISummary/BlockNoteSummaryView', () => ({ BlockNoteSummaryView: MockBlockNoteSummaryView }));
mock.module('@/components/EmptyStateSummary', () => ({
  EmptyStateSummary: (props: { onGenerate: () => void; hasModel: boolean; isGenerating: boolean; error: string | null }) => <section data-model={props.hasModel} data-generating={props.isGenerating}>
    <p>{props.error}</p><button title="generate-empty-summary" onClick={props.onGenerate}>Generate</button>
  </section>,
}));
mock.module('@/components/MeetingDetails/SummaryGeneratorButtonGroup', () => ({
  SummaryGeneratorButtonGroup: (props: { languageSlot?: React.ReactNode; onTemplateSelect: (id: string, name: string) => void; onSaveModelConfig: () => void; onStopGeneration: () => void; onOpenModelSettings?: (open: () => void) => void }) => <nav>
    {props.languageSlot}
    <button title="select-template" onClick={() => props.onTemplateSelect('template-1', 'Weekly')}>Template</button>
    <button title="save-model" onClick={() => props.onSaveModelConfig()}>Save model</button>
    <button title="stop-generation" onClick={props.onStopGeneration}>Stop</button>
    <button title="open-model-settings" onClick={() => props.onOpenModelSettings?.(() => undefined)}>Model settings</button>
  </nav>,
}));
mock.module('@/components/MeetingDetails/SummaryUpdaterButtonGroup', () => ({
  SummaryUpdaterButtonGroup: (props: { onSave: () => void; onCopy: () => void; onOpenSyncActions: () => void }) => <nav>
    <button title="save-all" onClick={props.onSave}>Save all</button>
    <button title="copy-summary" onClick={props.onCopy}>Copy</button>
    <button title="sync-actions" onClick={props.onOpenSyncActions}>Sync actions</button>
  </nav>,
}));
mock.module('@/components/MeetingDetails/MeetingInsightsCard', () => ({ MeetingInsightsCard: () => <aside>Insights</aside> }));
mock.module('@/components/MeetingDetails/ActionItemSyncModal', () => ({
  ActionItemSyncModal: (props: { open: boolean; summaryText: string; onOpenChange: (open: boolean) => void }) => props.open
    ? <section><output>{props.summaryText}</output><button title="close-sync" onClick={() => props.onOpenChange(false)}>Close</button></section>
    : null,
}));
mock.module('@/components/ui/button', () => ({ Button: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props} /> }));
mock.module('@/components/ui/popover', () => ({
  Popover: (props: { children: React.ReactNode }) => <>{props.children}</>,
  PopoverTrigger: (props: { children: React.ReactNode }) => <>{props.children}</>,
  PopoverContent: (props: { children: React.ReactNode }) => <>{props.children}</>,
}));
mock.module('@/components/LanguagePickerPopover', () => ({
  LanguagePickerPopover: (props: { value: string | null; onChange: (code: string | null) => void; onClose: () => void; autoSubtitle: string }) => <div>
    <output>{props.value ?? 'auto'}:{props.autoSubtitle}</output>
    <button title="select-spanish" onClick={() => props.onChange('es')}>Spanish</button>
    <button title="select-auto" onClick={() => props.onChange(null)}>Auto</button>
    <button title="close-language-picker" onClick={props.onClose}>Close language picker</button>
  </div>,
}));
mock.module('@/hooks/useRecentLanguages', () => ({ useRecentLanguages: () => ({ addRecent }) }));
mock.module('@/lib/analytics', () => ({ default: { trackButtonClick } }));
mock.module('@/lib/summary-language-preferences', () => ({
  readMeetingSummaryLanguage,
  saveMeetingSummaryLanguage,
}));
mock.module('sonner', () => ({ toast: {
  info: (message: string) => toastCalls.push(['info', message]),
  warning: (message: string) => toastCalls.push(['warning', message]),
  error: (message: string) => toastCalls.push(['error', message]),
} }));

const { SummaryPanel } = await import('../../src/components/MeetingDetails/SummaryPanel');

let renderer: ReactTestRenderer | undefined;
function text(node: ReactTestInstance): string {
  return node.children.map(child => typeof child === 'string' ? child : text(child)).join('');
}
function byTitle(title: string) {
  return renderer!.root.findByProps({ title });
}

function props(overrides: Record<string, unknown> = {}) {
  return {
    meeting: { id: 'meeting-1', title: 'Planning', created_at: '2026-12-01T00:00:00.000Z' },
    meetingTitle: 'Planning',
    isSummaryDirty: false,
    summaryRef: React.createRef(),
    isSaving: false,
    onSaveAll: saveAll,
    onCopySummary: copySummary,
    aiSummary: null,
    summaryStatus: 'idle' as const,
    transcripts: [],
    modelConfig: { provider: 'builtin-ai', model: 'small', whisperModel: 'whisper-base' },
    setModelConfig: () => undefined,
    onSaveModelConfig: async () => undefined,
    onGenerateSummary: generateSummary,
    onStopGeneration: () => undefined,
    customPrompt: 'Use concise bullets',
    onSaveSummary: saveSummary,
    onSummaryChange: () => undefined,
    onDirtyChange: () => undefined,
    summaryError: null,
    onRegenerateSummary: regenerateSummary,
    getSummaryStatusMessage: (status: string) => `Status: ${status}`,
    availableTemplates: [],
    selectedTemplate: 'std-mom',
    onTemplateSelect: () => undefined,
    ...overrides,
  } as React.ComponentProps<typeof SummaryPanel>;
}

beforeEach(() => {
  loadedLanguage = { language: null, storage: 'metadata' };
  saveResult = { language: null, storage: 'metadata' };
  loadFailure = null;
  saveFailure = null;
  toastCalls.length = 0;
  recentlyAdded.length = 0;
  for (const fn of [addRecent, readMeetingSummaryLanguage, saveMeetingSummaryLanguage, trackButtonClick, saveAll, copySummary, saveSummary, regenerateSummary, generateSummary]) fn.mockClear();
});
afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = undefined;
});
afterAll(() => { for (const [path, exports] of originalModules) mock.module(path, () => exports); });

describe('SummaryPanel state and actions', () => {
  it('renders the empty state and forwards a generation request with the custom prompt', async () => {
    await act(async () => { renderer = create(<SummaryPanel {...props({ summaryError: 'Generation unavailable' })} />); });
    expect(renderer!.root.findByType('section').props['data-model']).toBe(true);
    expect(renderer!.root.findByType('p').children).toEqual(['Generation unavailable']);
    await act(async () => byTitle('generate-empty-summary').props.onClick());
    expect(generateSummary).toHaveBeenCalledWith('Use concise bullets');
  });

  it('shows the loading state and conditionally omits summary update actions', async () => {
    await act(async () => { renderer = create(<SummaryPanel {...props({ summaryStatus: 'regenerating', transcripts: [{ text: 'Hello' }] })} />); });
    expect(text(renderer!.root.findByType('p'))).toBe('Generating AI Summary...');
    expect(renderer!.root.findAllByProps({ title: 'save-all' })).toHaveLength(0);
    expect(renderer!.root.findAllByProps({ 'aria-label': 'Set summary language' }).length).toBeGreaterThan(0);
  });

  it('renders a saved summary, status, language controls, and action sync content', async () => {
    loadedLanguage = { language: 'fr', storage: 'local_fallback' };
    await act(async () => { renderer = create(<SummaryPanel {...props({
      aiSummary: { markdown: 'Decisions', action_items: ['Ship release'] },
      summaryStatus: 'completed',
      transcripts: [{ text: 'We agreed to ship.' }],
    })} />); });
    expect(renderer!.root.findAllByType('p').map(text)).toContain('Status: completed');
    expect(byTitle('Summary language: French (saved on this device)')).toBeDefined();
    expect(text(renderer!.root.findByType('output'))).toContain('Saved on this device');
    expect(renderer!.root.findAllByProps({ title: 'save-all' })).toHaveLength(1);

    await act(async () => byTitle('regenerate-summary').props.onClick());
    expect(trackButtonClick).toHaveBeenCalledWith('regenerate_summary', 'meeting_details');
    expect(regenerateSummary).toHaveBeenCalledTimes(1);
    await act(async () => byTitle('save-all').props.onClick());
    await act(async () => byTitle('copy-summary').props.onClick());
    expect(saveAll).toHaveBeenCalledTimes(1);
    expect(copySummary).toHaveBeenCalledTimes(1);
    await act(async () => byTitle('sync-actions').props.onClick());
    expect(renderer!.root.findAllByType('output').map(text).some(value => value.includes('- [ ] Ship release'))).toBe(true);
    act(() => byTitle('close-sync').props.onClick());
    expect(renderer!.root.findAllByProps({ title: 'close-sync' })).toHaveLength(0);
  });

  it('saves language selections and records a local fallback notice', async () => {
    saveResult = { language: 'es', storage: 'local_fallback' };
    await act(async () => { renderer = create(<SummaryPanel {...props({ aiSummary: { markdown: 'Summary' } })} />); });
    await act(async () => byTitle('select-spanish').props.onClick());
    expect(saveMeetingSummaryLanguage).toHaveBeenCalledWith('meeting-1', 'es');
    expect(recentlyAdded).toContain('es');
    expect(toastCalls).toContainEqual(['info', 'Summary language saved on this device']);
    expect(byTitle('Summary language: Spanish (saved on this device)')).toBeDefined();

    await act(async () => byTitle('select-auto').props.onClick());
    expect(saveMeetingSummaryLanguage).toHaveBeenLastCalledWith('meeting-1', null);
  });

  it('warns on language load failures and rolls back failed saves', async () => {
    const originalError = console.error;
    console.error = () => undefined;
    loadFailure = new Error('metadata unavailable');
    await act(async () => { renderer = create(<SummaryPanel {...props({ transcripts: [{ text: 'Transcript' }] })} />); });
    expect(toastCalls).toContainEqual(['warning', 'Could not load saved summary language']);
    console.error = originalError;

    saveFailure = new Error('disk full');
    const originalSaveError = console.error;
    console.error = () => undefined;
    await act(async () => byTitle('select-spanish').props.onClick());
    expect(toastCalls).toContainEqual(['error', 'Failed to save summary language']);
    expect(byTitle('Summary language: Auto')).toBeDefined();
    console.error = originalSaveError;
  });
});
