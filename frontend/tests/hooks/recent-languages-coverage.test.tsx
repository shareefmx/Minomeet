// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useRecentLanguages } from '../../src/hooks/useRecentLanguages';

const recentKey = 'summaryLanguageRecents';
const pinnedKey = 'summaryLanguageDefault';
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const values = new Map<string, string>();
let rejectWrites = false;
class FakeWindow extends EventTarget {
  storageListeners = 0;
  constructor(public localStorage: Storage) { super(); }
  override addEventListener(type: string, callback: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) {
    if (type === 'storage' && callback) this.storageListeners += 1;
    super.addEventListener(type, callback, options);
  }
  override removeEventListener(type: string, callback: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions) {
    if (type === 'storage' && callback) this.storageListeners -= 1;
    super.removeEventListener(type, callback, options);
  }
}
let browserWindow: FakeWindow;
let state!: ReturnType<typeof useRecentLanguages>;
let renderer: ReactTestRenderer | undefined;

function installWindow() {
  const storage: Storage = {
    get length() { return values.size; },
    clear() { values.clear(); },
    getItem(key) { return values.get(key) ?? null; },
    key(index) { return [...values.keys()][index] ?? null; },
    removeItem(key) { if (rejectWrites) throw new Error('storage unavailable'); values.delete(key); },
    setItem(key, value) { if (rejectWrites) throw new Error('storage unavailable'); values.set(key, String(value)); },
  };
  browserWindow = new FakeWindow(storage);
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: browserWindow });
}

function dispatchStorage(key: string) {
  const event = new Event('storage');
  Object.defineProperty(event, 'key', { configurable: true, value: key });
  browserWindow.dispatchEvent(event);
}

function View() {
  state = useRecentLanguages();
  return <output>{state.recents.join(',')}|{state.pinned ?? ''}</output>;
}

beforeEach(() => {
  values.clear();
  rejectWrites = false;
  installWindow();
});
afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = undefined;
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
  else Reflect.deleteProperty(globalThis, 'window');
});

describe('useRecentLanguages', () => {
  it('normalizes stored locales, removes duplicates and invalid items, and caps at five', async () => {
    values.set(recentKey, JSON.stringify(['pt-BR', 'en_GB', 'pt', 3, 'invalid', 'es', 'fr', 'de', 'ja']));
    values.set(pinnedKey, 'zh-TW');
    await act(async () => { renderer = create(<View />); });
    expect(state.recents).toEqual(['pt', 'en', 'es', 'fr', 'de']);
    expect(state.pinned).toBe('zh-tw');
    expect(renderer!.root.findByType('output').children.join('')).toBe('pt,en,es,fr,de|zh-tw');
  });

  it('moves new languages to the front, deduplicates, limits the list, and ignores unsupported codes', async () => {
    await act(async () => { renderer = create(<View />); });
    act(() => state.addRecent('en-US'));
    act(() => state.addRecent('es'));
    act(() => state.addRecent('fr'));
    act(() => state.addRecent('de'));
    act(() => state.addRecent('it'));
    act(() => state.addRecent('ja'));
    act(() => state.addRecent('ES_mx'));
    expect(state.recents).toEqual(['es', 'ja', 'it', 'de', 'fr']);
    expect(JSON.parse(values.get(recentKey) || '[]')).toEqual(state.recents);
    act(() => state.addRecent('not-a-language'));
    expect(state.recents).toHaveLength(5);
  });

  it('pins, unpins, synchronizes cross-tab changes, and removes the matching pinned language', async () => {
    values.set(recentKey, JSON.stringify(['en', 'es']));
    values.set(pinnedKey, 'en-US');
    await act(async () => { renderer = create(<View />); });
    act(() => state.setPinned('fr-CA'));
    expect(state.pinned).toBe('fr');
    expect(values.get(pinnedKey)).toBe('fr');

    values.set(recentKey, JSON.stringify(['de', 'it']));
    act(() => dispatchStorage(recentKey));
    expect(state.recents).toEqual(['de', 'it']);
    values.set(pinnedKey, 'es-MX');
    act(() => dispatchStorage(pinnedKey));
    expect(state.pinned).toBe('es');
    act(() => state.removeRecent('ES'));
    expect(state.recents).toEqual(['de', 'it']);
    expect(state.pinned).toBeNull();
    expect(values.has(pinnedKey)).toBe(false);
    act(() => state.setPinned(null));
    expect(values.has(pinnedKey)).toBe(false);
  });

  it('silently tolerates malformed stored data and localStorage failures and removes its listener', async () => {
    values.set(recentKey, '{broken');
    values.set(pinnedKey, 'xx-unsupported');
    await act(async () => { renderer = create(<View />); });
    expect(state.recents).toEqual([]);
    expect(state.pinned).toBeNull();

    rejectWrites = true;
    act(() => state.addRecent('en'));
    act(() => state.setPinned('fr'));
    expect(state.recents).toEqual(['en']);
    expect(state.pinned).toBe('fr');
    expect(browserWindow.storageListeners).toBe(1);
    await act(async () => renderer!.unmount());
    renderer = undefined;
    expect(browserWindow.storageListeners).toBe(0);
  });
});
