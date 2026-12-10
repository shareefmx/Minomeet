// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import type { ModelConfig } from '../../src/components/ModelSettingsModal';

const analyticsCalls: string[][] = [];
let dialogOpen = false;
let dialogChange: ((open: boolean) => void) | undefined;

mock.module('@/lib/analytics', () => ({
  default: { trackButtonClick: (...args: string[]) => analyticsCalls.push(args) },
}));
mock.module('@/components/ModelSettingsModal', () => ({
  ModelSettingsModal: (props: { modelConfig: ModelConfig; onSave: (config: ModelConfig) => Promise<void> }) =>
    React.createElement('button', {
      title: 'save-model',
      onClick: () => props.onSave(props.modelConfig),
    }, 'Save model'),
}));
mock.module('@/components/ui/button', () => ({
  Button: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => React.createElement('button', props),
}));
mock.module('@/components/ui/button-group', () => ({
  ButtonGroup: ({ children }: { children: React.ReactNode }) => React.createElement('div', { role: 'group' }, children),
}));
mock.module('@/components/ui/visually-hidden', () => ({ VisuallyHidden: ({ children }: { children: React.ReactNode }) => children }));
mock.module('@/components/ui/dialog', () => ({
  Dialog: ({ open, onOpenChange, children }: { open: boolean; onOpenChange: (open: boolean) => void; children: React.ReactNode }) => {
    dialogOpen = open;
    dialogChange = onOpenChange;
    return React.createElement('div', null, children);
  },
  DialogTrigger: ({ children }: { children: React.ReactElement }) => React.cloneElement(children, {
    onClick: () => dialogChange?.(!dialogOpen),
  }),
  DialogContent: ({ children }: { children: React.ReactNode }) => dialogOpen ? React.createElement('section', null, children) : null,
  DialogTitle: ({ children }: { children: React.ReactNode }) => React.createElement('h2', null, children),
}));
mock.module('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => children,
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children),
  DropdownMenuItem: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => React.createElement('button', props),
}));

const { SummaryGeneratorButtonGroup } = await import('../../src/components/MeetingDetails/SummaryGeneratorButtonGroup');
type Props = React.ComponentProps<typeof SummaryGeneratorButtonGroup>;

const config: ModelConfig = { provider: 'ollama', model: 'qwen3.5:4b', whisperModel: 'base' };
const templates = [
  { id: 'standard', name: 'Standard', description: 'Standard notes' },
  { id: 'standup', name: 'Standup', description: 'Standup notes' },
];
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');

function text(node: ReactTestInstance): string {
  return node.children.map(child => typeof child === 'string' ? child : text(child)).join('');
}

function mount(overrides: Partial<Props> = {}) {
  const generated: string[] = [];
  const stopped: string[] = [];
  const saved: Array<ModelConfig | undefined> = [];
  const selected: string[][] = [];
  const opened: Array<() => void> = [];
  const props: Props = {
    modelConfig: config,
    setModelConfig: () => undefined,
    onSaveModelConfig: async model => { saved.push(model); },
    onGenerateSummary: async prompt => { generated.push(prompt); },
    onStopGeneration: () => { stopped.push('stopped'); },
    customPrompt: 'Use concise notes',
    summaryStatus: 'idle',
    availableTemplates: templates,
    selectedTemplate: 'standard',
    onTemplateSelect: (id, name) => selected.push([id, name]),
    onOpenModelSettings: open => opened.push(open),
    ...overrides,
  };
  let renderer!: ReactTestRenderer;
  act(() => { renderer = create(<SummaryGeneratorButtonGroup {...props} />); });
  return { renderer, generated, stopped, saved, selected, opened };
}

beforeEach(() => {
  analyticsCalls.length = 0;
  dialogOpen = false;
  dialogChange = undefined;
});

afterEach(() => {
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
  else Reflect.deleteProperty(globalThis, 'window');
});

describe('SummaryGeneratorButtonGroup controls', () => {
  it('hides all controls without transcripts and registers the settings opener', () => {
    const { renderer, opened } = mount({ hasTranscripts: false });
    expect(renderer.toJSON()).toBeNull();
    expect(opened).toHaveLength(1);
    act(() => opened[0]());
    expect(renderer.toJSON()).toBeNull();
    act(() => renderer.unmount());
  });

  it('generates, stops, and disables summary controls for the corresponding states', async () => {
    const idle = mount({ hasSummary: true });
    const generateButton = idle.renderer.root.findByProps({ title: 'Regenerate AI Summary' });
    await act(async () => generateButton.props.onClick());
    expect(idle.generated).toEqual(['Use concise notes']);
    expect(analyticsCalls).toContainEqual(['generate_summary', 'meeting_details']);
    act(() => idle.renderer.unmount());

    const busy = mount({ summaryStatus: 'regenerating' });
    await act(async () => busy.renderer.root.findByProps({ title: 'Stop summary generation' }).props.onClick());
    expect(busy.stopped).toEqual(['stopped']);
    expect(analyticsCalls).toContainEqual(['stop_summary_generation', 'meeting_details']);
    act(() => busy.renderer.unmount());

    const loading = mount({ isModelConfigLoading: true });
    const disabled = loading.renderer.root.findByProps({ title: 'Loading model configuration...' });
    expect(disabled.props.disabled).toBe(true);
    expect(loading.renderer.root.findAllByType('span').map(text)).toContain('Processing...');
    act(() => loading.renderer.unmount());
  });

  it('opens model settings, saves the selected configuration, and closes the dialog', async () => {
    const state = mount();
    act(() => state.opened[0]());
    expect(state.renderer.root.findByType('section')).toBeDefined();
    await act(async () => state.renderer.root.findByProps({ title: 'save-model' }).props.onClick());
    expect(state.saved).toEqual([config]);
    expect(state.renderer.root.findAllByType('section')).toHaveLength(0);
    act(() => state.renderer.unmount());
  });

  it('selects templates, marks the selected item, opens Ask AI, and omits an empty template menu', () => {
    const openedAsk: string[] = [];
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { openAskMeetingsAI: () => openedAsk.push('opened') },
    });
    const state = mount();
    expect(state.renderer.root.findAllByType('button').map(text)).toContain('Standard');
    expect(state.renderer.root.findAllByType('button').some(button => button.props.title === 'Select summary template')).toBe(true);
    expect(text(state.renderer.root.findByProps({ title: 'Standard notes' }))).toBe('Standard');
    act(() => state.renderer.root.findAllByType('button').find(button => text(button) === 'Standup')!.props.onClick());
    expect(state.selected).toEqual([['standup', 'Standup']]);
    state.renderer.root.findByProps({ title: 'Ask questions about this meeting with AI' }).props.onClick();
    expect(openedAsk).toEqual(['opened']);
    act(() => state.renderer.unmount());

    const empty = mount({ availableTemplates: [] });
    expect(empty.renderer.root.findAllByProps({ title: 'Select summary template' })).toHaveLength(0);
    act(() => empty.renderer.unmount());
  });
});
