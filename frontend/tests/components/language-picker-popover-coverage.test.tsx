// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestInstance } from 'react-test-renderer';

const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const listeners = new Map<string, EventListener>();
const removeCalls: string[] = [];

mock.module('@/hooks/useRecentLanguages', () => ({
  useRecentLanguages: () => ({ recents: ['es', 'fr', 'unknown-language'] }),
}));

const { LanguagePickerPopover } = await import('../../src/components/LanguagePickerPopover');

function text(node: ReactTestInstance): string {
  return node.children.map(child => typeof child === 'string' ? child : text(child)).join('');
}

function mount(overrides: Partial<React.ComponentProps<typeof LanguagePickerPopover>> = {}) {
  const changed: Array<string | null> = [];
  const closed: string[] = [];
  let renderer!: ReturnType<typeof create>;
  act(() => {
    renderer = create(<LanguagePickerPopover
      value="es"
      onChange={code => changed.push(code)}
      onClose={() => closed.push('closed')}
      {...overrides}
    />);
  });
  return { renderer, changed, closed };
}

beforeEach(() => {
  listeners.clear();
  removeCalls.length = 0;
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      addEventListener: (type: string, listener: EventListener) => listeners.set(type, listener),
      removeEventListener: (type: string) => { removeCalls.push(type); listeners.delete(type); },
    } as unknown as Document,
  });
});

afterEach(() => {
  if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
  else Reflect.deleteProperty(globalThis, 'document');
});

describe('LanguagePickerPopover filtering and dismissal', () => {
  it('shows recent languages, Auto and other options, and reports selections', () => {
    const { renderer, changed } = mount({ autoSubtitle: 'Use detected language' });
    const buttons = renderer.root.findAllByType('button');
    const labels = buttons.map(text);

    expect(renderer.root.findByProps({ 'aria-label': 'Pick summary language' })).toBeDefined();
    expect(labels).toContain('AutoUse detected language');
    expect(labels.some(label => label.includes('Spanish (es)'))).toBe(true);
    expect(labels.some(label => label.includes('French (fr)'))).toBe(true);
    expect(labels.some(label => label.includes('English (en)'))).toBe(true);
    expect(renderer.root.findAllByType('div').some(node => node.children.includes('Recently Used'))).toBe(true);

    const spanish = buttons.find(button => text(button).includes('Spanish'))!;
    expect(spanish.props['aria-pressed']).toBe(true);
    spanish.props.onClick();
    buttons.find(button => text(button).includes('Auto'))!.props.onClick();
    expect(changed).toEqual(['es', null]);

    act(() => renderer.unmount());
  });

  it('filters code and label, shows the empty state, and still offers Auto for matching search', () => {
    const { renderer } = mount();
    const input = renderer.root.findByType('input');
    act(() => input.props.onChange({ target: { value: 'french' } }));
    expect(renderer.root.findAllByType('button').map(text)).toEqual(['French (fr)']);

    act(() => input.props.onChange({ target: { value: 'auto' } }));
    expect(renderer.root.findAllByType('button').map(text)).toEqual(['Auto']);

    act(() => input.props.onChange({ target: { value: 'zz-no-language' } }));
    expect(renderer.root.findAllByType('button')).toHaveLength(0);
    expect(renderer.root.findAllByType('div').some(node => node.children.includes('No matches'))).toBe(true);
    act(() => renderer.unmount());
  });

  it('shows all options in settings mode and closes on Escape or outside click', () => {
    const first = mount({ mode: 'settings', value: null });
    const labels = first.renderer.root.findAllByType('button').map(text);
    expect(labels).toContain('French (fr)');
    expect(labels).toContain('Spanish (es)');
    expect(labels).not.toContain('Auto');
    expect(first.renderer.root.findAllByType('div').some(node => node.children.includes('All Languages'))).toBe(true);
    expect(first.renderer.root.findAllByType('div').some(node => node.children.includes('Recently Used'))).toBe(false);

    listeners.get('keydown')!({ key: 'Escape' } as KeyboardEvent);
    listeners.get('mousedown')!({ target: {} } as MouseEvent);
    expect(first.closed).toHaveLength(2);
    act(() => first.renderer.unmount());
    expect(removeCalls).toEqual(['mousedown', 'keydown']);
    expect(listeners.size).toBe(0);
  });
});
