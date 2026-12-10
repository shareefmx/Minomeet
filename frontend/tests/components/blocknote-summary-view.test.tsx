// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

let editorDocument: Array<Record<string, unknown>> = [];
let parsedBlocks: Array<Record<string, unknown>> = [];
let parseError: Error | null = null;
let markdownError: Error | null = null;
let throwMarkdownError = false;
let saveError: Error | null = null;
const tryParseMarkdownToBlocks = mock(async (_markdown: string) => {
  if (parseError) throw parseError;
  return parsedBlocks;
});
const replaceBlocks = mock((_document: unknown, blocks: Array<Record<string, unknown>>) => {
  editorDocument = blocks;
});
const blocksToMarkdownSafely = mock(async (
  _editor: unknown,
  blocks: Array<Record<string, unknown>>,
  options: { fallbackMarkdown?: string },
) => {
  if (throwMarkdownError && markdownError) throw markdownError;
  if (markdownError) return { markdown: options.fallbackMarkdown, ok: false };
  return { markdown: blocks.map(block => String(block.text ?? '')).join('\n'), ok: true };
});
const mockSave = mock(async (_data: { markdown?: string; summary_json?: Array<Record<string, unknown>> }) => {
  if (saveError) throw saveError;
});
const dirtyChanges: boolean[] = [];

const editor = {
  get document() { return editorDocument; },
  tryParseMarkdownToBlocks,
  replaceBlocks,
};

mock.module('next/dynamic', () => ({ default: () => MockBlockNoteEditor }));
mock.module('@blocknote/react', () => ({ useCreateBlockNote: () => editor }));
mock.module('@blocknote/shadcn', () => ({
  BlockNoteView: (props: { onChange: () => void }) => (
    <button title="edit-markdown-blocks" onClick={() => {
      editorDocument = [{ type: 'paragraph', text: 'updated block' }];
      props.onChange();
    }}>Edit markdown</button>
  ),
}));
mock.module('@/lib/blocknote-markdown', () => ({ blocksToMarkdownSafely }));
mock.module('../../src/components/AISummary/index', () => ({
  AISummary: (props: { summary: { MeetingName?: string } | null; status: string; error: string | null }) => (
    <section data-legacy-summary={props.summary?.MeetingName ?? 'empty'} data-status={props.status}>
      {props.error}
    </section>
  ),
}));

function MockBlockNoteEditor(props: { onChange: (blocks: Array<Record<string, unknown>>) => void; editable: boolean }) {
  return (
    <button
      title="edit-blocknote-blocks"
      data-editable={props.editable}
      onClick={() => props.onChange([{ type: 'paragraph', text: 'updated block' }])}
    >
      Edit blocks
    </button>
  );
}

const { BlockNoteSummaryView } = await import('../../src/components/AISummary/BlockNoteSummaryView');
let renderer: ReactTestRenderer | undefined;

async function allowContentLoad() {
  await act(async () => new Promise(resolve => setTimeout(resolve, 120)));
}

beforeEach(() => {
  editorDocument = [];
  parsedBlocks = [{ type: 'paragraph', text: 'parsed markdown' }];
  parseError = null;
  markdownError = null;
  throwMarkdownError = false;
  saveError = null;
  dirtyChanges.length = 0;
  tryParseMarkdownToBlocks.mockClear();
  replaceBlocks.mockClear();
  blocksToMarkdownSafely.mockClear();
  mockSave.mockClear();
});

afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = undefined;
});

describe('BlockNoteSummaryView', () => {
  it('routes null, legacy-shaped, and unrecognized summaries through the legacy renderer', async () => {
    await act(async () => {
      renderer = create(<BlockNoteSummaryView summaryData={null} status="error" error="Unavailable" />);
    });
    expect(renderer!.root.findByProps({ 'data-legacy-summary': 'empty' }).props['data-status']).toBe('error');
    expect(renderer!.root.findByType('section').children).toEqual(['Unavailable']);

    await act(async () => {
      renderer!.update(<BlockNoteSummaryView summaryData={{ MeetingName: 'Legacy meeting' } as never} />);
    });
    expect(renderer!.root.findByProps({ 'data-legacy-summary': 'Legacy meeting' })).toBeTruthy();

    await act(async () => {
      renderer!.update(<BlockNoteSummaryView summaryData={{ unsupported: 1 } as never} />);
    });
    expect(renderer!.root.findByProps({ 'data-legacy-summary': 'empty' })).toBeTruthy();
  });

  it('loads markdown, tracks edits, exposes markdown, and saves BlockNote content', async () => {
    const ref = React.createRef<import('../../src/components/AISummary/BlockNoteSummaryView').BlockNoteSummaryViewRef>();
    await act(async () => {
      renderer = create(
        <BlockNoteSummaryView
          ref={ref}
          summaryData={{ markdown: '# Original' } as never}
          onSave={mockSave as never}
          onDirtyChange={value => dirtyChanges.push(value)}
        />,
      );
    });
    await allowContentLoad();

    expect(tryParseMarkdownToBlocks).toHaveBeenCalledWith('# Original');
    expect(replaceBlocks).toHaveBeenCalledWith([], parsedBlocks);
    expect(await ref.current!.getMarkdown()).toBe('parsed markdown');

    await act(async () => renderer!.root.findByProps({ title: 'edit-markdown-blocks' }).props.onClick());
    expect(dirtyChanges).toContain(true);
    await act(async () => ref.current!.saveSummary());
    expect(mockSave).toHaveBeenCalledWith({
      markdown: 'updated block',
      summary_json: [{ type: 'paragraph', text: 'updated block' }],
    });
    expect(ref.current!.isDirty).toBe(false);
  });

  it('keeps BlockNote JSON when markdown conversion fails and reports save errors', async () => {
    const ref = React.createRef<import('../../src/components/AISummary/BlockNoteSummaryView').BlockNoteSummaryViewRef>();
    await act(async () => {
      renderer = create(
        <BlockNoteSummaryView
          ref={ref}
          summaryData={{ summary_json: [{ type: 'paragraph', text: 'loaded' }] } as never}
          onSave={mockSave as never}
        />,
      );
    });
    await allowContentLoad();
    await act(async () => renderer!.root.findByProps({ title: 'edit-blocknote-blocks' }).props.onClick());

    markdownError = new Error('converter unavailable');
    await act(async () => ref.current!.saveSummary());
    expect(mockSave).toHaveBeenCalledWith({
      summary_json: [{ type: 'paragraph', text: 'updated block' }],
    });

    await act(async () => renderer!.root.findByProps({ title: 'edit-blocknote-blocks' }).props.onClick());
    saveError = new Error('disk full');
    await act(async () => {
      await expect(ref.current!.saveSummary()).rejects.toThrow('disk full');
    });
  });

  it('falls back to original markdown and handles parsing errors', async () => {
    const ref = React.createRef<import('../../src/components/AISummary/BlockNoteSummaryView').BlockNoteSummaryViewRef>();
    markdownError = new Error('serialization failed');
    throwMarkdownError = true;
    await act(async () => {
      renderer = create(
        <BlockNoteSummaryView
          ref={ref}
          summaryData={{ markdown: 'original markdown' } as never}
        />,
      );
    });
    await allowContentLoad();
    expect(await ref.current!.getMarkdown()).toBe('');

    throwMarkdownError = false;
    markdownError = null;
    parseError = new Error('invalid markdown');
    await act(async () => {
      renderer!.update(<BlockNoteSummaryView summaryData={{ markdown: 'broken' } as never} />);
    });
    await act(async () => Promise.resolve());
    expect(tryParseMarkdownToBlocks).toHaveBeenCalledWith('broken');
  });
});
