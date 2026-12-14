// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, mock } from 'bun:test';
import React from 'react';
import type { Summary } from '../../src/types';

interface MotionDivProps extends React.HTMLAttributes<HTMLDivElement> {
  initial?: unknown;
  animate?: unknown;
  transition?: unknown;
}

mock.module('framer-motion', () => ({
  motion: {
    div: ({ children, initial: _initial, animate: _animate, transition: _transition, ...props }: MotionDivProps) => (
      <div {...props}>{children}</div>
    ),
  },
}));

const { AISummary } = await import('../../src/components/AISummary');
const { BlockComponent } = await import('../../src/components/AISummary/Block');
const { Section } = await import('../../src/components/AISummary/Section');

const fixture: Summary = {
  Agenda: {
    title: 'Agenda',
    blocks: [
      { id: 'Agenda-a', type: 'text', content: 'First item', color: 'default' },
      { id: 'Agenda-b', type: 'bullet', content: 'Second item', color: 'default' },
    ],
  },
  Decisions: {
    title: 'Decisions',
    blocks: [{ id: 'Decisions-c', type: 'text', content: 'Final decision', color: 'default' }],
  },
};

interface Harness {
  renderer: ReactTestRenderer;
  changes: Summary[];
  copied: string[];
  listeners: Map<string, (event: Record<string, unknown>) => void>;
  restoreGlobals: () => void;
}

async function mountSummary(summary: Summary = fixture): Promise<Harness> {
  const descriptors = ['document', 'window', 'navigator'].map((name) => [
    name,
    Object.getOwnPropertyDescriptor(globalThis, name),
  ] as const);
  const listeners = new Map<string, (event: Record<string, unknown>) => void>();
  const copied: string[] = [];
  const changes: Summary[] = [];
  const documentMock = {
    addEventListener: (name: string, listener: (event: Record<string, unknown>) => void) => listeners.set(name, listener),
    removeEventListener: (name: string, listener: (event: Record<string, unknown>) => void) => {
      if (listeners.get(name) === listener) listeners.delete(name);
    },
    querySelector: () => null,
    createElement: () => ({ click: () => {}, href: '', download: '' }),
    body: { appendChild: () => {}, removeChild: () => {} },
  };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: documentMock });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { innerWidth: 800, innerHeight: 600 },
  });
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { clipboard: { writeText: async (text: string) => { copied.push(text); } } },
  });

  const restoreGlobals = () => {
    for (const [name, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  };

  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(
      <AISummary
        summary={summary}
        status="idle"
        error={null}
        onSummaryChange={(next) => changes.push(next)}
        onRegenerateSummary={() => {}}
        meeting={{ id: 'meeting-1', title: 'Planning', created_at: '2026-12-01T09:00:00Z' }}
      />,
      {
        createNodeMock: (element) => {
          if (element.type === 'textarea') {
            return {
              value: element.props.value ?? '',
              style: { height: '' },
              scrollHeight: 24,
              selectionStart: 0,
              selectionEnd: 0,
              dataset: {},
              focus: () => {},
              setSelectionRange: () => {},
              select: () => {},
            };
          }
          return {};
        },
      }
    );
  });
  return { renderer, changes, copied, listeners, restoreGlobals };
}

async function dispose(harness: Harness): Promise<void> {
  try {
    await act(async () => harness.renderer.unmount());
  } finally {
    harness.restoreGlobals();
  }
}

function section(harness: Harness, key: string): ReactTestInstance {
  return harness.renderer.root.findAllByType(Section).find((node) => node.props.sectionKey === key)!;
}

function mouseEvent(shiftKey = false, clientX = 20, clientY = 20): React.MouseEvent<HTMLDivElement> {
  return { shiftKey, clientX, clientY, preventDefault: () => {} } as React.MouseEvent<HTMLDivElement>;
}

function renderedText(node: ReactTestInstance): string {
  return node.children.map((child) =>
    typeof child === 'string' ? child : renderedText(child)
  ).join('');
}

describe('AISummary editing interactions', () => {
  it('updates block content, type, title, and section membership', async () => {
    const harness = await mountSummary();
    try {
      await act(async () => section(harness, 'Agenda').props.onBlockChange('Agenda-a', 'Revised item'));
      expect(harness.changes.at(-1)?.Agenda.blocks[0].content).toBe('Revised item');

      await act(async () => section(harness, 'Agenda').props.onBlockTypeChange('Agenda-a', 'heading1'));
      expect(harness.changes.at(-1)?.Agenda.blocks[0].type).toBe('heading1');

      await act(async () => section(harness, 'Agenda').props.onTitleChange('Agenda', 'Updated agenda'));
      expect(harness.changes.at(-1)?.Agenda.title).toBe('Updated agenda');

      await act(async () => section(harness, 'Agenda').props.onSectionDelete('Decisions'));
      expect(harness.changes.at(-1)).not.toHaveProperty('Decisions');
    } finally {
      await dispose(harness);
    }
  });

  it('creates blocks and handles both merge-delete and plain-delete cases', async () => {
    const harness = await mountSummary();
    try {
      await act(async () => section(harness, 'Agenda').props.onCreateNewBlock('Agenda-a', 'tail', 'bullet', 'prefix'));
      const created = harness.changes.at(-1)!.Agenda.blocks;
      expect(created).toHaveLength(3);
      expect(created[0].content).toBe('prefix');
      expect(created[1]).toMatchObject({ type: 'bullet', content: 'tail', color: 'default' });

      await act(async () => section(harness, 'Agenda').props.onBlockDelete('Agenda-b', ' merged'));
      expect(harness.changes.at(-1)!.Agenda.blocks[0].content).toBe('First item merged');
      expect(harness.changes.at(-1)!.Agenda.blocks).toHaveLength(1);

      await act(async () => section(harness, 'Agenda').props.onBlockDelete('Agenda-a'));
      expect(harness.changes.at(-1)!.Agenda.blocks).toHaveLength(1);
      expect(harness.changes.at(-1)!.Agenda.blocks[0].id).toBe('Agenda-b');
      await act(async () => section(harness, 'Agenda').props.onBlockDelete('Agenda-b'));
      expect(harness.changes.at(-1)!.Agenda.blocks).toHaveLength(1);
      await act(async () => section(harness, 'Decisions').props.onBlockDelete('Decisions-c'));
      expect(harness.changes.at(-1)!.Decisions.blocks).toHaveLength(0);
    } finally {
      await dispose(harness);
    }
  });

  it('selects block ranges, copies them, supports undo/redo, and removes selected blocks', async () => {
    const harness = await mountSummary();
    try {
      await act(async () => section(harness, 'Agenda').props.onBlockMouseDown('Agenda-a', mouseEvent(false)));
      await act(async () => section(harness, 'Agenda').props.onBlockMouseEnter('Agenda-b'));
      const selected = harness.renderer.root.findAllByType(BlockComponent).filter((block) => block.props.isSelected);
      expect(selected.map((block) => block.props.block.id)).toEqual(['Agenda-a', 'Agenda-b']);
      expect(harness.renderer.root.findAllByProps({ className: 'sr-only' })).toHaveLength(1);

      act(() => harness.listeners.get('keydown')!({ key: 'c', ctrlKey: true, metaKey: false, shiftKey: false, preventDefault: () => {} }));
      expect(harness.copied).toEqual(['First item\nSecond item']);

      act(() => harness.listeners.get('keydown')!({ key: 'z', ctrlKey: true, metaKey: false, shiftKey: false, preventDefault: () => {} }));
      expect(harness.changes.at(-1)).toEqual(fixture);
      act(() => harness.listeners.get('keydown')!({ key: 'z', ctrlKey: true, metaKey: false, shiftKey: true, preventDefault: () => {} }));
      expect(harness.changes.at(-1)).toEqual(fixture);

      let prevented = false;
      act(() => harness.listeners.get('keydown')!({
          key: 'Delete', ctrlKey: false, metaKey: false, shiftKey: false,
          preventDefault: () => { prevented = true; },
        }));
      expect(prevented).toBe(true);
      expect(harness.changes.at(-1)!.Agenda.blocks).toHaveLength(0);

      await act(async () => harness.listeners.get('mouseup')!({}));
    } finally {
      await dispose(harness);
    }
  });

  it('bounds the context menu, copies one block, and closes on outside click', async () => {
    const harness = await mountSummary();
    try {
      await act(async () => section(harness, 'Agenda').props.onBlockMouseDown('Agenda-a', mouseEvent(false)));
      await act(async () => section(harness, 'Agenda').props.onContextMenu(mouseEvent(false, 790, 590)));
      const menu = harness.renderer.root.findAllByType('div').find((node) =>
        typeof node.props.className === 'string' && node.props.className.includes('fixed z-50')
      )!;
      expect(menu.props.style).toEqual({ left: 630, top: 510 });
      const copyButton = harness.renderer.root.findAllByType('button').find((button) =>
        renderedText(button).includes('Copy block')
      )!;
      await act(async () => copyButton.props.onClick());
      expect(harness.copied).toEqual(['First item']);

      await act(async () => section(harness, 'Agenda').props.onContextMenu(mouseEvent(false, 0, 0)));
      const clamped = harness.renderer.root.findAllByType('div').find((node) =>
        node.props.style?.left === 10 && node.props.style?.top === 10
      );
      expect(clamped).toBeDefined();
      await act(async () => harness.listeners.get('click')!({}));
      expect(harness.renderer.root.findAllByType('button').some((button) =>
        renderedText(button).includes('Copy block')
      )).toBe(false);
    } finally {
      await dispose(harness);
    }
  });
});
