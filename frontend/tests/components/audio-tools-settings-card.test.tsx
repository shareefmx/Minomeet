// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import type { FfmpegRuntimeStatus } from '../../src/services/api';

type Listener = (event: { payload: FfmpegRuntimeStatus }) => void;

const callbacks = {
  recheck: mock<() => Promise<FfmpegRuntimeStatus>>(),
  get: mock<() => Promise<FfmpegRuntimeStatus>>(),
  download: mock<() => Promise<FfmpegRuntimeStatus>>(),
  pause: mock<() => Promise<void>>(),
  cancel: mock<() => Promise<void>>(),
};
let tauri = false;
let listener: Listener | null = null;
let unlistenCount = 0;
let listenCalls = 0;

mock.module('@/services/api', () => ({
  api: {
    recheckFfmpegStatus: callbacks.recheck,
    getFfmpegStatus: callbacks.get,
    downloadFfmpegTool: callbacks.download,
    pauseFfmpegDownload: callbacks.pause,
    cancelFfmpegDownload: callbacks.cancel,
  },
  isTauri: () => tauri,
}));
mock.module('@tauri-apps/api/event', () => ({
  listen: async (_name: string, callback: Listener) => {
    listenCalls += 1;
    listener = callback;
    return () => { unlistenCount += 1; };
  },
}));

const { AudioToolsSettingsCard } = await import('../../src/components/settings/AudioToolsCard');

const status = (overrides: Partial<FfmpegRuntimeStatus> = {}): FfmpegRuntimeStatus => ({
  ffmpegOk: false,
  resolvedPath: null,
  source: null,
  version: null,
  isLgpl: null,
  status: 'idle',
  progress: 0,
  downloadedBytes: 0,
  totalBytes: 0,
  error: null,
  ...overrides,
});

let renderer: ReactTestRenderer | null = null;

async function mount() {
  await act(async () => { renderer = create(<AudioToolsSettingsCard />); });
}

function button(label: string) {
  const found = renderer?.root.findAllByType('button').find((candidate) =>
    textContent(candidate).includes(label) || candidate.props['aria-label'] === label
  );
  expect(found).toBeDefined();
  return found!;
}

function textContent(node: ReactTestInstance): string {
  return node.children.map((child) => typeof child === 'string' ? child : textContent(child)).join('');
}

beforeEach(() => {
  tauri = false;
  listener = null;
  unlistenCount = 0;
  listenCalls = 0;
  callbacks.recheck.mockReset();
  callbacks.get.mockReset();
  callbacks.download.mockReset();
  callbacks.pause.mockReset();
  callbacks.cancel.mockReset();
  callbacks.recheck.mockResolvedValue(status());
  callbacks.get.mockResolvedValue(status());
  callbacks.download.mockResolvedValue(status());
  callbacks.pause.mockResolvedValue(undefined);
  callbacks.cancel.mockResolvedValue(undefined);
});

afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = null;
});

describe('AudioToolsSettingsCard', () => {
  it('rechecks on mount and renders the installed version and verification action', async () => {
    callbacks.recheck.mockResolvedValue(status({ ffmpegOk: true, version: 'FFmpeg 7.1' }));
    await mount();
    expect(callbacks.recheck).toHaveBeenCalledTimes(1);
    expect(renderer!.root.findAllByType('span').map(textContent).join(' ')).toContain('Installed (LGPL)');
    expect(renderer!.root.findAllByType('p')[0].children.join(' ')).toContain('FFmpeg 7.1');

    await act(async () => button('Re-verify').props.onClick());
    expect(callbacks.recheck).toHaveBeenCalledTimes(2);
    expect(listenCalls).toBe(0);
  });

  it('falls back to cached status after recheck fails and handles fallback failure', async () => {
    callbacks.recheck.mockRejectedValue(new Error('recheck unavailable'));
    callbacks.get.mockResolvedValue(status({ ffmpegOk: true, version: 'cached build' }));
    await mount();
    expect(callbacks.get).toHaveBeenCalledTimes(1);
    expect(renderer!.root.findAllByType('p')[0].children.join(' ')).toContain('cached build');

    if (renderer) await act(async () => renderer!.unmount());
    renderer = null;
    callbacks.get.mockRejectedValue(new Error('cache unavailable'));
    await mount();
    expect(renderer!.root.findAllByType('span').some((node) => node.children.includes('Missing'))).toBe(true);
  });

  it('starts downloads and shows progress including formatted byte counts', async () => {
    callbacks.download.mockResolvedValue(status({
      status: 'downloading', progress: 45, downloadedBytes: 1_572_864, totalBytes: 4_194_304,
    }));
    await mount();
    await act(async () => button('Download Audio Tools').props.onClick());
    expect(callbacks.download).toHaveBeenCalledTimes(1);
    expect(renderer!.root.findAllByType('span').map(textContent).join(' '))
      .toContain('1.5 MB / 4.0 MB (45%)');
    expect(renderer!.root.findAllByType('button').map(textContent).join(' '))
      .toContain('Pause');
    await act(async () => button('Pause').props.onClick());
    await act(async () => button('Cancel').props.onClick());
    expect(callbacks.pause).toHaveBeenCalledTimes(1);
    expect(callbacks.cancel).toHaveBeenCalledTimes(1);
  });

  it('shows paused and error states and stringifies non-Error download failures', async () => {
    callbacks.download.mockResolvedValueOnce(status({ status: 'paused', progress: 8 }));
    await mount();
    await act(async () => button('Download Audio Tools').props.onClick());
    expect(renderer!.root.findAllByType('span').map(textContent).join(' '))
      .toContain('Download paused (can resume anytime)');
    expect(renderer!.root.findAllByType('button').map(textContent).join(' '))
      .toContain('Resume Download');

    callbacks.download.mockRejectedValueOnce('checksum mismatch');
    await act(async () => button('Resume Download').props.onClick());
    expect(renderer!.root.findAllByType('div').map(textContent).join(' '))
      .toContain('checksum mismatch');
    expect(renderer!.root.findAllByType('button').map(textContent).join(' '))
      .toContain('Retry Download');
  });

  it('subscribes to Tauri progress and unregisters the event listener on unmount', async () => {
    tauri = true;
    await mount();
    expect(listenCalls).toBe(1);
    expect(listener).not.toBeNull();

    await act(async () => listener?.({ payload: status({ status: 'verifying', progress: 100 }) }));
    expect(renderer!.root.findAllByType('span').map(textContent).join(' '))
      .toContain('Downloading & verifying SHA-256...');
    await act(async () => renderer!.unmount());
    renderer = null;
    expect(unlistenCount).toBe(1);
  });
});
