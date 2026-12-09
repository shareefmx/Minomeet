// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

type UpdateEvent =
  | { event: 'Started'; data: { contentLength?: number } }
  | { event: 'Progress'; data: { chunkLength?: number } }
  | { event: 'Finished'; data: Record<string, never> };

const notifications: Array<{ kind: string; message: string }> = [];
const opened: boolean[] = [];
const originalConsoleError = console.error;
const originalConsoleLog = console.log;
let checkImpl: () => Promise<UpdateLike | null>;
let relaunchImpl: () => Promise<void>;
let downloadImpl: (callback: (event: UpdateEvent) => void) => Promise<void>;
let checkCount = 0;
let relaunchCount = 0;

type UpdateLike = {
  available: boolean;
  downloadAndInstall: (callback: (event: UpdateEvent) => void) => Promise<void>;
};

const defaultUpdate: UpdateLike = {
  available: true,
  downloadAndInstall: callback => downloadImpl(callback),
};

mock.module('@tauri-apps/plugin-updater', () => ({
  check: async () => { checkCount += 1; return checkImpl(); },
}));
mock.module('@tauri-apps/plugin-process', () => ({
  relaunch: async () => { relaunchCount += 1; return relaunchImpl(); },
}));
mock.module('sonner', () => ({
  toast: {
    success: (message: string) => notifications.push({ kind: 'success', message }),
    error: (message: string) => notifications.push({ kind: 'error', message }),
  },
}));
mock.module('../../src/components/ui/dialog', () => ({
  Dialog: ({ open, children, onOpenChange }: {
    open: boolean;
    children: React.ReactNode;
    onOpenChange: (open: boolean) => void;
  }) => open ? React.createElement('div', { role: 'dialog', onOpenChange }, children) : null,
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
mock.module('../../src/components/ui/button', () => ({
  Button: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => React.createElement('button', props),
}));

const { UpdateDialog } = await import('../../src/components/UpdateDialog');

function text(node: ReactTestInstance): string {
  return node.children.map(child => typeof child === 'string' ? child : text(child)).join('');
}

function click(renderer: ReactTestRenderer, label: string) {
  const button = renderer.root.findAllByType('button').find(node => text(node).trim() === label);
  if (!button) throw new Error(`Missing button: ${label}`);
  return button.props.onClick();
}

async function mount(overrides: Partial<React.ComponentProps<typeof UpdateDialog>> = {}) {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(<UpdateDialog
      open
      onOpenChange={value => opened.push(value)}
      updateInfo={{
        available: true,
        version: '2.0.0',
        currentVersion: '1.9.0',
        date: '2026-12-01T00:00:00.000Z',
        body: 'Security and stability improvements',
      }}
      {...overrides}
    />);
    await Promise.resolve();
  });
  await act(async () => { await Promise.resolve(); });
  return renderer;
}

beforeEach(() => {
  notifications.length = 0;
  opened.length = 0;
  checkCount = 0;
  relaunchCount = 0;
  checkImpl = async () => defaultUpdate;
  relaunchImpl = async () => undefined;
  downloadImpl = async callback => {
    callback({ event: 'Started', data: { contentLength: 2048 } });
    callback({ event: 'Progress', data: { chunkLength: 1024 } });
    callback({ event: 'Progress', data: { chunkLength: 4096 } });
    callback({ event: 'Finished', data: {} });
  };
  console.error = () => undefined;
  console.log = () => undefined;
});

afterEach(() => {
  console.error = originalConsoleError;
  console.log = originalConsoleLog;
});

describe('UpdateDialog updater lifecycle and failure handling', () => {
  it('renders release details, downloads with progress, closes, and relaunches after installation', async () => {
    let finishDownload!: () => void;
    downloadImpl = async callback => {
      callback({ event: 'Started', data: { contentLength: 2048 } });
      callback({ event: 'Progress', data: { chunkLength: 1024 } });
      callback({ event: 'Progress', data: { chunkLength: 4096 } });
      await new Promise<void>(resolve => { finishDownload = resolve; });
      callback({ event: 'Finished', data: {} });
    };
    const renderer = await mount();
    expect(checkCount).toBe(1);
    expect(text(renderer.root)).toContain('Update Available');
    expect(text(renderer.root)).toContain('Security and stability improvements');
    expect(text(renderer.root)).toContain('1.9.0');
    expect(text(renderer.root)).toContain('2.0.0');

    let installPromise!: Promise<void>;
    act(() => { installPromise = click(renderer, 'Download & Install'); });
    await act(async () => { await Promise.resolve(); });
    expect(text(renderer.root)).toContain('Downloading Update');
    expect(text(renderer.root)).toContain('250% complete');
    expect(text(renderer.root)).toContain('5 KB / 2 KB');
    await act(async () => { finishDownload(); await installPromise; });
    expect(notifications).toContainEqual({
      kind: 'success',
      message: 'Update installed successfully. The app will restart...',
    });
    expect(opened).toEqual([false]);
    expect(relaunchCount).toBe(1);
    await act(async () => renderer.unmount());
  });

  it('handles unavailable update information and updater preparation failures', async () => {
    const unavailable = await mount({ updateInfo: { available: false, version: '', currentVersion: '' } });
    expect(unavailable.toJSON()).toBeNull();
    await act(async () => unavailable.unmount());

    checkImpl = async () => null;
    const missing = await mount();
    expect(text(missing.root)).toContain('Update no longer available');
    await act(async () => missing.unmount());

    checkImpl = async () => { throw new Error('signature metadata unavailable'); };
    const preparationFailure = await mount();
    expect(text(preparationFailure.root)).toContain('Failed to prepare update: signature metadata unavailable');
    await act(async () => preparationFailure.unmount());

  });

  it('recovers from an install error, allows closing after failure, and blocks escape/outside close while active', async () => {
    const failedUpdate: UpdateLike = {
      available: true,
      downloadAndInstall: async () => { throw new Error('disk full'); },
    };
    checkImpl = async () => failedUpdate;
    const failed = await mount();
    await act(async () => click(failed, 'Download & Install'));
    expect(text(failed.root)).toContain('disk full');
    expect(notifications).toContainEqual({ kind: 'error', message: 'Update failed: disk full' });
    await act(async () => click(failed, 'Close'));
    expect(opened).toEqual([false]);
    await act(async () => failed.unmount());
    opened.length = 0;

    let finishDownload!: () => void;
    const pendingUpdate: UpdateLike = {
      available: true,
      downloadAndInstall: async () => await new Promise<void>(resolve => { finishDownload = resolve; }),
    };
    checkImpl = async () => pendingUpdate;
    const active = await mount();
    let escapePrevented = false;
    let outsidePrevented = false;
    let installPromise!: Promise<void>;
    act(() => { installPromise = click(active, 'Download & Install'); });
    await act(async () => { await Promise.resolve(); });
    const content = active.root.findByType('section');
    act(() => content.props.onEscapeKeyDown({ preventDefault: () => { escapePrevented = true; } }));
    act(() => content.props.onInteractOutside({ preventDefault: () => { outsidePrevented = true; } }));
    active.root.findByProps({ role: 'dialog' }).props.onOpenChange(false);
    expect(escapePrevented).toBe(true);
    expect(outsidePrevented).toBe(true);
    expect(opened).toEqual([]);
    await act(async () => { finishDownload(); await installPromise; });
    await act(async () => active.unmount());
  });
});
