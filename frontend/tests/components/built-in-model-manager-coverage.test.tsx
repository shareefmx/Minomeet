// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

type ModelRow = {
  name: string;
  display_name: string;
  status: { type: string; progress?: number };
  size_mb: number;
  context_size: number;
  description: string;
  gguf_file: string;
};
type ProgressEvent = {
  model: string;
  progress: number;
  downloaded_mb?: number;
  total_mb?: number;
  speed_mbps?: number;
  status: string;
};

const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
const failures = new Map<string, unknown>();
const toasts: Array<{ kind: string; message: string }> = [];
let rows: ModelRow[] = [];
let progressListener: ((event: { payload: ProgressEvent }) => void) | null = null;
let unlistenCount = 0;
const originalConsoleError = console.error;

const invoke = async (command: string, args?: Record<string, unknown>): Promise<unknown> => {
  calls.push({ command, args });
  const failure = failures.get(command);
  if (failure) throw failure;
  if (command === 'builtin_ai_list_models') return rows;
  return undefined;
};

mock.module('@tauri-apps/api/core', () => ({ invoke }));
mock.module('@tauri-apps/api/event', () => ({
  listen: async (_event: string, callback: (event: { payload: ProgressEvent }) => void) => {
    progressListener = callback;
    return () => { unlistenCount += 1; };
  },
}));
mock.module('@/components/ui/button', () => ({
  Button: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => React.createElement('button', props),
}));
mock.module('@/components/ui/alert', () => ({
  Alert: ({ children }: { children: React.ReactNode }) => React.createElement('div', { role: 'alert' }, children),
  AlertDescription: ({ children }: { children: React.ReactNode }) => React.createElement('p', null, children),
}));
mock.module('sonner', () => ({
  toast: {
    error: (message: string) => toasts.push({ kind: 'error', message }),
    info: (message: string) => toasts.push({ kind: 'info', message }),
    success: (message: string) => toasts.push({ kind: 'success', message }),
  },
}));

const { BuiltInModelManager } = await import('../../src/components/BuiltInModelManager');

function text(node: ReactTestInstance): string {
  return node.children.map(child => typeof child === 'string' ? child : text(child)).join('');
}

function model(name: string, status: string, extra: Partial<ModelRow> = {}): ModelRow {
  return {
    name,
    display_name: `${name} display`,
    status: { type: status },
    size_mb: 1024,
    context_size: 4096,
    description: `${name} model description`,
    gguf_file: `${name}.gguf`,
    ...extra,
  };
}

async function mount(selectedModel = 'qwen3.5:4b', layout: 'inline' | 'dialog' = 'inline') {
  let renderer!: ReactTestRenderer;
  const selected: string[] = [];
  await act(async () => {
    renderer = create(<BuiltInModelManager selectedModel={selectedModel} onModelSelect={name => selected.push(name)} layout={layout} />);
    await Promise.resolve();
  });
  await act(async () => { await Promise.resolve(); });
  return { renderer, selected };
}

function click(renderer: ReactTestRenderer, label: string) {
  const button = renderer.root.findAllByType('button').find(candidate => text(candidate) === label);
  if (!button) throw new Error(`Missing button: ${label}`);
  return button.props.onClick({ stopPropagation() {} });
}

function progress(payload: ProgressEvent) {
  if (!progressListener) throw new Error('Progress listener was not installed');
  progressListener({ payload });
}

beforeEach(() => {
  calls.length = 0;
  failures.clear();
  toasts.length = 0;
  unlistenCount = 0;
  progressListener = null;
  console.error = () => undefined;
  rows = [
    model('qwen3.5:4b', 'available'),
    model('gemma3:1b', 'not_downloaded'),
    model('mistral:7b', 'corrupted'),
    model('legacy:3b', 'error'),
  ];
});

afterEach(() => { console.error = originalConsoleError; });

describe('BuiltInModelManager model and download states', () => {
  it('loads each model state, auto-selects a ready model, and only selects available entries', async () => {
    const state = await mount('');
    const content = text(state.renderer.root.findByType('div'));
    expect(content).toContain('qwen3.5:4b display');
    expect(content).toContain('Ready');
    expect(content).toContain('Corrupted');
    expect(content).toContain('Retry');
    expect(state.selected).toEqual(['qwen3.5:4b']);
    expect(state.renderer.root.findAllByType('button').map(text)).toContain('Download');
    expect(state.renderer.root.findAllByType('button').map(text)).toContain('Delete');

    const availableCard = state.renderer.root.findAllByType('div').find(node =>
      typeof node.props.onClick === 'function' && text(node).includes('qwen3.5:4b display'))!;
    act(() => availableCard.props.onClick());
    expect(state.selected).toEqual(['qwen3.5:4b', 'qwen3.5:4b']);
    const pendingCard = state.renderer.root.findAllByType('div').find(node =>
      typeof node.props.onClick === 'function' && text(node).includes('gemma3:1b display'))!;
    act(() => pendingCard.props.onClick());
    expect(state.selected).toHaveLength(2);
    act(() => state.renderer.unmount());
    expect(unlistenCount).toBe(1);
  });

  it('tracks live download progress and clears progress after completed, cancelled, and failed events', async () => {
    const state = await mount();
    await act(async () => click(state.renderer, 'Download'));
    expect(calls).toContainEqual({ command: 'builtin_ai_download_model', args: { modelName: 'gemma3:1b' } });
    expect(state.renderer.root.findAllByType('button').map(text)).toContain('Cancel');

    act(() => progress({ model: 'gemma3:1b', progress: 43.6, downloaded_mb: 20, total_mb: 50, speed_mbps: 4.5, status: 'downloading' }));
    const view = text(state.renderer.root.findByType('div'));
    expect(view).toContain('44%');
    expect(view).toContain('20.0 MiB / 50.0 MiB');
    expect(view).toContain('4.5 MiB/s');

    act(() => progress({ model: 'mistral:7b', progress: 25, status: 'downloading' }));
    expect(text(state.renderer.root.findByType('div'))).toContain('25%');
    expect(text(state.renderer.root.findByType('div'))).toContain('1.0 GiB');

    await act(async () => click(state.renderer, 'Cancel'));
    expect(calls).toContainEqual({ command: 'builtin_ai_cancel_download', args: { modelName: 'gemma3:1b' } });
    expect(toasts).toContainEqual({ kind: 'info', message: 'Download of gemma3:1b cancelled' });

    act(() => progress({ model: 'gemma3:1b', progress: 100, status: 'completed' }));
    expect(toasts).toContainEqual({ kind: 'success', message: 'Model gemma3:1b downloaded successfully' });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    act(() => progress({ model: 'mistral:7b', progress: 0, status: 'cancelled' }));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    act(() => progress({ model: 'legacy:3b', progress: 0, status: 'error' }));
    expect(state.renderer.root.findAllByType('button').map(text)).toContain('Retry');
    act(() => state.renderer.unmount());
  });

  it('handles API errors, cancellation errors, delete success/failure, and an empty model catalog', async () => {
    const state = await mount();
    failures.set('builtin_ai_download_model', new Error('download unavailable'));
    await act(async () => click(state.renderer, 'Download'));
    expect(toasts).toContainEqual({ kind: 'error', message: 'Failed to download gemma3:1b' });

    failures.set('builtin_ai_download_model', 'CANCELLED:user requested');
    await act(async () => click(state.renderer, 'Download'));
    expect(toasts.filter(item => item.message.startsWith('Failed to download'))).toHaveLength(1);
    failures.delete('builtin_ai_download_model');

    failures.set('builtin_ai_delete_model', new Error('delete denied'));
    await act(async () => click(state.renderer, 'Delete'));
    expect(toasts).toContainEqual({ kind: 'error', message: 'Failed to delete mistral:7b' });
    failures.delete('builtin_ai_delete_model');
    await act(async () => click(state.renderer, 'Delete'));
    expect(toasts).toContainEqual({ kind: 'success', message: 'Model mistral:7b deleted' });
    act(() => state.renderer.unmount());

    rows = [];
    const empty = await mount();
    expect(text(empty.renderer.root.findByProps({ role: 'alert' }))).toContain('No models found');
    act(() => empty.renderer.unmount());

    failures.set('builtin_ai_list_models', new Error('catalog offline'));
    const failed = await mount();
    expect(toasts).toContainEqual({ kind: 'error', message: 'Failed to load models' });
    expect(text(failed.renderer.root.findByProps({ role: 'alert' }))).toContain('No models found');
    act(() => failed.renderer.unmount());
  });
});
