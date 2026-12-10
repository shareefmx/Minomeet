// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

type Model = { provider: string; name: string; displayName: string; size_mb: number };
const availableModels: Model[] = [
  { provider: 'whisper', name: 'base', displayName: 'Whisper Base', size_mb: 140 },
  { provider: 'parakeet', name: 'tdt-0.6b', displayName: 'Parakeet', size_mb: 600 },
];
const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
const failures = new Map<string, Error>();
const listeners = new Map<string, (event: { payload: Record<string, unknown> }) => void>();
const toasts: Array<{ kind: string; message: string }> = [];
const analytics: Array<{ method: string; args: unknown[] }> = [];
const opened: boolean[] = [];
const completed: string[] = [];
const modelFetchCalls: string[] = [];
const originalConsoleError = console.error;
let selectedModelKey = 'whisper:base';
let selectedLanguage = 'es';
let resetCount = 0;

const invoke = async (command: string, args?: Record<string, unknown>) => {
  calls.push({ command, args });
  const failure = failures.get(command);
  if (failure) throw failure;
};
const originalCore = { ...(await import('@tauri-apps/api/core')) };
const originalEvent = { ...(await import('@tauri-apps/api/event')) };

mock.module('@tauri-apps/api/core', () => ({ ...originalCore, invoke }));
mock.module('@tauri-apps/api/event', () => ({
  ...originalEvent,
  listen: async (name: string, listener: (event: { payload: Record<string, unknown> }) => void) => {
    listeners.set(name, listener);
    return () => { listeners.delete(name); };
  },
}));
mock.module('@/contexts/ConfigContext', () => ({
  useConfig: () => ({ selectedLanguage, transcriptModelConfig: { provider: 'whisper', model: 'base' } }),
}));
mock.module('@/hooks/useTranscriptionModels', () => ({
  useTranscriptionModels: () => ({
    availableModels,
    selectedModelKey,
    setSelectedModelKey: (value: string) => { selectedModelKey = value; },
    loadingModels: false,
    fetchModels: async () => { modelFetchCalls.push('fetch'); },
    resetSelection: () => { resetCount += 1; },
  }),
}));
mock.module('@/lib/analytics', () => ({
  default: {
    track: async (...args: unknown[]) => { analytics.push({ method: 'track', args }); },
    trackError: async (...args: unknown[]) => { analytics.push({ method: 'trackError', args }); },
  },
}));
mock.module('sonner', () => ({
  toast: {
    success: (message: string) => toasts.push({ kind: 'success', message }),
    info: (message: string) => toasts.push({ kind: 'info', message }),
  },
}));
mock.module('../../src/components/ui/dialog', () => ({
  Dialog: ({ open, children, onOpenChange }: { open: boolean; children: React.ReactNode; onOpenChange: (open: boolean) => void }) =>
    open ? React.createElement('div', { role: 'dialog', onOpenChange }, children) : null,
  DialogContent: ({ children, onEscapeKeyDown, onInteractOutside }: {
    children: React.ReactNode;
    onEscapeKeyDown: (event: KeyboardEvent) => void;
    onInteractOutside: (event: Event) => void;
  }) => React.createElement('section', { onEscapeKeyDown, onInteractOutside }, children),
  DialogDescription: ({ children }: { children: React.ReactNode }) => React.createElement('p', null, children),
  DialogFooter: ({ children }: { children: React.ReactNode }) => React.createElement('footer', null, children),
  DialogHeader: ({ children }: { children: React.ReactNode }) => React.createElement('header', null, children),
  DialogTitle: ({ children }: { children: React.ReactNode }) => React.createElement('h2', null, children),
}));
mock.module('../../src/components/ui/button', () => ({ Button: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => React.createElement('button', props) }));
mock.module('../../src/components/ui/select', () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (value: string) => void; children: React.ReactNode }) =>
    React.createElement('div', { role: 'select', value, onValueChange }, children),
  SelectContent: ({ children }: { children: React.ReactNode }) => children,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => React.createElement('button', { 'data-value': value }, children),
  SelectTrigger: ({ children }: { children: React.ReactNode }) => children,
  SelectValue: () => null,
}));

const { RetranscribeDialog } = await import('../../src/components/MeetingDetails/RetranscribeDialog');

function text(node: ReactTestInstance): string {
  return node.children.map(child => typeof child === 'string' ? child : text(child)).join('');
}

async function mount(overrides: Partial<React.ComponentProps<typeof RetranscribeDialog>> = {}) {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(<RetranscribeDialog
      open
      onOpenChange={value => opened.push(value)}
      meetingId="meeting-7"
      meetingFolderPath="/meetings/meeting-7"
      onComplete={() => completed.push('done')}
      {...overrides}
    />);
    await Promise.resolve();
  });
  await act(async () => { await Promise.resolve(); });
  return renderer;
}

function click(renderer: ReactTestRenderer, label: string) {
  const button = renderer.root.findAllByType('button').find(node => text(node).trim() === label);
  if (!button) throw new Error(`Missing button: ${label}`);
  return button.props.onClick({ stopPropagation() {} });
}

function emit(name: string, payload: Record<string, unknown>) {
  const listener = listeners.get(name);
  if (!listener) throw new Error(`Missing listener ${name}`);
  listener({ payload });
}

beforeEach(() => {
  calls.length = 0;
  failures.clear();
  listeners.clear();
  toasts.length = 0;
  analytics.length = 0;
  opened.length = 0;
  completed.length = 0;
  modelFetchCalls.length = 0;
  selectedModelKey = 'whisper:base';
  selectedLanguage = 'es';
  resetCount = 0;
  console.error = () => undefined;
});

afterEach(() => { console.error = originalConsoleError; });

describe('RetranscribeDialog model selection and native lifecycle', () => {
  it('loads choices, starts a selected-language job, updates progress, and completes for the matching meeting', async () => {
    const renderer = await mount();
    expect(modelFetchCalls).toEqual(['fetch']);
    expect(resetCount).toBe(1);
    expect(renderer.root.findAllByProps({ role: 'select' }).map(node => node.props.value)).toEqual(['es', 'whisper:base']);

    await act(async () => click(renderer, 'Start Retranscription'));
    expect(calls[0]).toEqual({ command: 'start_retranscription_command', args: {
      meetingId: 'meeting-7', meetingFolderPath: '/meetings/meeting-7', language: 'es', model: 'base', provider: 'whisper',
    } });
    expect(text(renderer.root)).toContain('Retranscribing...');

    act(() => emit('retranscription-progress', {
      meeting_id: 'another-meeting', stage: 'decoding', progress_percentage: 101, message: 'ignored',
    }));
    expect(text(renderer.root)).not.toContain('ignored');
    act(() => emit('retranscription-progress', {
      meeting_id: 'meeting-7', stage: 'transcribing', progress_percentage: 65, message: 'Processing segment 3',
    }));
    expect(text(renderer.root)).toContain('Processing segment 3');
    expect(text(renderer.root)).toContain('65%');

    await act(async () => emit('retranscription-complete', {
      meeting_id: 'meeting-7', segments_count: 12, duration_seconds: 74, language: 'es',
    }));
    expect(toasts).toContainEqual({ kind: 'success', message: 'Retranscription complete! 12 segments created.' });
    expect(completed).toEqual(['done']);
    expect(opened.at(-1)).toBe(false);
    expect(analytics.some(item => item.method === 'track' && item.args[0] === 'enhance_transcript_completed')).toBe(true);
    act(() => renderer.unmount());
    expect(listeners.size).toBe(0);
  });

  it('blocks a missing folder, shows native errors, supports retry, and cancels active work', async () => {
    const missingFolder = await mount({ meetingFolderPath: null });
    await act(async () => click(missingFolder, 'Start Retranscription'));
    expect(text(missingFolder.root)).toContain('Meeting folder path not available');
    act(() => click(missingFolder, 'Try Again'));
    expect(text(missingFolder.root)).toContain('Retranscribe Meeting');
    act(() => missingFolder.unmount());

    failures.set('start_retranscription_command', new Error('native worker unavailable'));
    const failed = await mount();
    await act(async () => click(failed, 'Start Retranscription'));
    expect(text(failed.root)).toContain('native worker unavailable');
    expect(analytics.some(item => item.method === 'trackError' && item.args[0] === 'enhance_transcript_failed')).toBe(true);
    act(() => click(failed, 'Try Again'));
    await act(async () => click(failed, 'Start Retranscription'));
    expect(text(failed.root)).toContain('native worker unavailable');
    act(() => failed.unmount());

    failures.clear();
    const active = await mount();
    await act(async () => click(active, 'Start Retranscription'));
    const content = active.root.findByType('section');
    let escapePrevented = false;
    let outsidePrevented = false;
    act(() => content.props.onEscapeKeyDown({ preventDefault: () => { escapePrevented = true; } }));
    act(() => content.props.onInteractOutside({ preventDefault: () => { outsidePrevented = true; } }));
    active.root.findByProps({ role: 'dialog' }).props.onOpenChange(false);
    expect(escapePrevented).toBe(true);
    expect(outsidePrevented).toBe(true);
    expect(opened).toHaveLength(0);

    await act(async () => click(active, 'Cancel'));
    expect(calls.map(call => call.command)).toContain('cancel_retranscription_command');
    expect(toasts).toContainEqual({ kind: 'info', message: 'Retranscription cancelled' });
    expect(opened).toEqual([false]);
    act(() => active.unmount());
  });

  it('forces automatic language for Parakeet and responds to matching native error events', async () => {
    selectedModelKey = 'parakeet:tdt-0.6b';
    const renderer = await mount();
    await act(async () => { await Promise.resolve(); });
    expect(text(renderer.root)).toContain("Language selection isn't supported for Parakeet");
    expect(renderer.root.findAllByProps({ role: 'select' }).map(node => node.props.value)).toEqual(['parakeet:tdt-0.6b']);
    await act(async () => click(renderer, 'Start Retranscription'));
    expect(calls[0].args).toMatchObject({ language: null, model: 'tdt-0.6b', provider: 'parakeet' });

    await act(async () => emit('retranscription-error', { meeting_id: 'other', error: 'ignore this' }));
    expect(text(renderer.root)).not.toContain('ignore this');
    await act(async () => emit('retranscription-error', { meeting_id: 'meeting-7', error: 'decoder crashed' }));
    expect(text(renderer.root)).toContain('decoder crashed');
    expect(analytics.some(item => item.method === 'trackError' && item.args[1] === 'decoder crashed')).toBe(true);
    act(() => renderer.unmount());
  });
});
