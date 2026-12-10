// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it } from 'bun:test';
import React from 'react';
import { BlockComponent } from '../../src/components/AISummary/Block';
import type { Block } from '../../src/types';

interface Harness {
  renderer: ReactTestRenderer;
  textarea: {
    value: string;
    selectionStart: number;
    selectionEnd: number;
    scrollHeight: number;
    style: { height: string };
    dataset: Record<string, string>;
    focus: () => void;
    setSelectionRange: () => void;
  };
  changes: string[];
  types: string[];
  deleted: number[];
  forwardedKeys: string[];
  created: Array<[string, string, string, string | undefined]>;
  navigated: Array<[string, number]>;
}

async function mountBlock(block: Block = {
  id: 'block-1', type: 'text', content: 'Hello world', color: 'default',
}, isSelected = false): Promise<Harness> {
  const textarea = {
    value: block.content,
    selectionStart: 0,
    selectionEnd: 0,
    scrollHeight: 24,
    style: { height: '' },
    dataset: {} as Record<string, string>,
    focus: () => {},
    setSelectionRange: () => {},
  };
  const harness: Harness = {
    renderer: undefined as unknown as ReactTestRenderer,
    textarea,
    changes: [],
    types: [],
    deleted: [],
    forwardedKeys: [],
    created: [],
    navigated: [],
  };
  await act(async () => {
    harness.renderer = create(
      <BlockComponent
        block={block}
        isSelected={isSelected}
        onTypeChange={(type) => harness.types.push(type)}
        onChange={(content) => harness.changes.push(content)}
        onMouseDown={() => {}}
        onMouseEnter={() => {}}
        onMouseUp={() => {}}
        onKeyDown={(event) => harness.forwardedKeys.push(event.key)}
        onDelete={() => harness.deleted.push(1)}
        onContextMenu={() => {}}
        onNavigate={(direction, cursor) => harness.navigated.push([direction, cursor])}
        onCreateNewBlock={(id, rest, type, current) => harness.created.push([id, rest, type, current])}
      />,
      {
        createNodeMock: (element) => {
          if (element.type === 'textarea') return textarea;
          if (element.type === 'div') {
            return { children: Array.from({ length: 8 }, () => ({ scrollIntoView: () => {} })) };
          }
          return {};
        },
      }
    );
  });
  return harness;
}

function change(harness: Harness, value: string): void {
  harness.textarea.value = value;
  harness.textarea.scrollHeight = 36;
  act(() => harness.renderer.root.findByType('textarea').props.onChange({ target: harness.textarea }));
}

function keyDown(harness: Harness, key: string, shiftKey = false): boolean {
  let prevented = false;
  const event = {
    key,
    shiftKey,
    currentTarget: harness.textarea,
    preventDefault: () => { prevented = true; },
  } as unknown as React.KeyboardEvent<HTMLTextAreaElement>;
  act(() => harness.renderer.root.findByType('textarea').props.onKeyDown(event));
  return prevented;
}

async function unmount(harness: Harness): Promise<void> {
  await act(async () => harness.renderer.unmount());
}

describe('AISummary block editor', () => {
  it('renders block types, selected state, and visual styles', async () => {
    const selected = await mountBlock(undefined, true);
    expect(selected.renderer.root.findByType('div').props.className).toContain('bg-blue-50');
    await unmount(selected);

    const text = await mountBlock({ id: 't', type: 'heading1', content: 'Title', color: 'gray' });
    expect(text.renderer.root.findByType('textarea').props.className).toContain('text-xl font-bold');
    expect(text.renderer.root.findByType('textarea').props.className).toContain('text-gray-500');
    expect(text.renderer.root.findByType('textarea').props.placeholder).toContain("Type '/' for commands");
    await unmount(text);

    const bullet = await mountBlock({ id: 'b', type: 'bullet', content: 'Item', color: 'default' });
    expect(bullet.renderer.root.findAllByType('div').some((node) => node.children.includes('•'))).toBe(true);
    await unmount(bullet);

    const heading2 = await mountBlock({ id: 'h', type: 'heading2', content: 'Subhead', color: 'default' });
    expect(heading2.renderer.root.findByType('textarea').props.className).toContain('text-lg font-semibold');
    await unmount(heading2);
  });

  it('updates plain text and resizes while slash commands filter and select a block type', async () => {
    const harness = await mountBlock();
    change(harness, 'Updated text');
    expect(harness.changes).toEqual(['Updated text']);
    expect(harness.textarea.style.height).toBe('36px');

    change(harness, 'Updated text/');
    expect(harness.renderer.root.findAllByType('button')).toHaveLength(4);
    change(harness, 'Updated text/bu');
    expect(harness.changes.at(-1)).toBe('Updated text');
    expect(harness.renderer.root.findAllByType('button')).toHaveLength(1);
    expect(harness.renderer.root.findAllByType('button')[0].props.children).toBeDefined();
    act(() => harness.renderer.root.findAllByType('button')[0].props.onClick());
    expect(harness.types).toEqual(['bullet']);
    expect(harness.changes.at(-1)).toBe('');
    expect(harness.renderer.root.findAllByType('button')).toHaveLength(0);
    await unmount(harness);
  });

  it('moves through filtered commands, selects on Enter, and clears slash text on Escape', async () => {
    const harness = await mountBlock();
    change(harness, '/');
    change(harness, '/h');
    expect(harness.renderer.root.findAllByType('button')).toHaveLength(2);
    expect(keyDown(harness, 'ArrowDown')).toBe(true);
    expect(keyDown(harness, 'ArrowDown')).toBe(true);
    expect(keyDown(harness, 'ArrowUp')).toBe(true);
    expect(keyDown(harness, 'ArrowUp')).toBe(true);
    expect(keyDown(harness, 'Enter')).toBe(true);
    expect(harness.types).toEqual(['heading1']);

    change(harness, 'A title /');
    harness.textarea.value = 'A title /section';
    expect(keyDown(harness, 'Escape')).toBe(false);
    expect(harness.changes.at(-1)).toBe('A title');
    expect(harness.renderer.root.findAllByType('button')).toHaveLength(0);

    change(harness, '/');
    change(harness, '/unmatched');
    expect(harness.renderer.root.findAllByType('button')).toHaveLength(0);
    expect(keyDown(harness, 'Enter')).toBe(false);
    await unmount(harness);
  });

  it('splits at the selected range on Enter and preserves a line break with Shift+Enter', async () => {
    const harness = await mountBlock({ id: 'b1', type: 'text', content: 'Hello world', color: 'default' });
    harness.textarea.selectionStart = 5;
    harness.textarea.selectionEnd = 6;
    expect(keyDown(harness, 'Enter')).toBe(true);
    expect(harness.created).toEqual([['b1', 'world', 'text', 'Hello']]);
    expect(keyDown(harness, 'Enter', true)).toBe(false);
    expect(harness.created).toHaveLength(1);
    await unmount(harness);
  });

  it('merges or deletes blocks only when Backspace is at the start without a selection', async () => {
    const populated = await mountBlock({ id: 'b2', type: 'bullet', content: 'Merge me', color: 'default' });
    populated.textarea.selectionStart = 0;
    populated.textarea.selectionEnd = 0;
    expect(keyDown(populated, 'Backspace')).toBe(true);
    expect(populated.deleted).toHaveLength(1);
    expect(populated.textarea.dataset.mergeContent).toBe('Merge me');
    populated.textarea.selectionStart = 1;
    populated.textarea.selectionEnd = 1;
    expect(keyDown(populated, 'Backspace')).toBe(false);
    expect(populated.deleted).toHaveLength(1);
    await unmount(populated);

    const empty = await mountBlock({ id: 'b3', type: 'text', content: '', color: 'default' });
    expect(keyDown(empty, 'Backspace')).toBe(true);
    expect(empty.deleted).toHaveLength(1);
    expect(empty.textarea.dataset.mergeContent).toBeUndefined();
    await unmount(empty);
  });

  it('navigates at block boundaries and forwards ordinary keys to the parent', async () => {
    const harness = await mountBlock();
    harness.textarea.value = 'Hello world';
    harness.textarea.selectionStart = 0;
    harness.textarea.selectionEnd = 0;
    expect(keyDown(harness, 'ArrowUp')).toBe(true);
    expect(harness.navigated).toEqual([['up', 0]]);

    harness.textarea.selectionStart = harness.textarea.value.length;
    harness.textarea.selectionEnd = harness.textarea.value.length;
    expect(keyDown(harness, 'ArrowDown')).toBe(true);
    expect(harness.navigated.at(-1)).toEqual(['down', 11]);

    harness.textarea.selectionStart = 3;
    harness.textarea.selectionEnd = 3;
    expect(keyDown(harness, 'ArrowUp')).toBe(false);
    expect(keyDown(harness, 'x')).toBe(false);
    expect(harness.forwardedKeys).toEqual(['x']);
    await unmount(harness);
  });
});
