// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { useRef } from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { BlockNoteSummaryViewRef } from '../../src/components/AISummary/BlockNoteSummaryView';
import type { MeetingSummary, Transcript } from '../../src/types';

const originalCore = { ...await import('@tauri-apps/api/core') };
const originalToast = { ...await import('sonner') };
const originalAnalytics = { ...await import('../../src/lib/analytics') };
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
afterAll(() => {
  mock.module('@tauri-apps/api/core', () => originalCore);
  mock.module('sonner', () => originalToast);
  mock.module('../../src/lib/analytics', () => originalAnalytics);
});

type Request = { command: string; args?: Record<string, unknown> };
const requests: Request[] = [];
let transcriptReply: { transcripts: Transcript[]; total_count: number; has_more: boolean } = {
  transcripts: [], total_count: 0, has_more: false,
};
let failTranscriptRequest = false;
let clipboardText: string[] = [];
let failClipboard = false;
const invoke = mock(async (command: string, args?: Record<string, unknown>) => {
  requests.push({ command, args });
  if (failTranscriptRequest) throw new Error('Database unavailable');
  return transcriptReply;
});
const toastCalls: Array<[string, string]> = [];
mock.module('@tauri-apps/api/core', () => ({ ...originalCore, invoke }));
mock.module('sonner', () => ({ toast: {
  error: (message: string) => toastCalls.push(['error', message]),
  success: (message: string) => toastCalls.push(['success', message]),
} }));
mock.module('../../src/lib/analytics', () => ({ default: {
  trackCopy: async (kind: string, data: Record<string, string>) => toastCalls.push([`analytics:${kind}`, data.word_count ?? data.has_markdown ?? '']),
} }));
const { useCopyOperations } = await import('../../src/hooks/meeting-details/useCopyOperations');

const meeting = { id: 'meeting-42', title: 'Fallback title', created_at: '2026-12-01T12:00:00Z' };
let operations: ReturnType<typeof useCopyOperations>;
let renderer: ReactTestRenderer | undefined;
let editorRef: React.MutableRefObject<BlockNoteSummaryViewRef | null>;

function Harness({ summary }: { summary: MeetingSummary | null }) {
  editorRef = useRef<BlockNoteSummaryViewRef | null>(null);
  operations = useCopyOperations({
    meeting, transcripts: [], meetingTitle: 'Product Review', aiSummary: summary,
    blockNoteSummaryRef: editorRef,
  });
  return <output />;
}

async function mount(summary: MeetingSummary | null) {
  await act(async () => { renderer = create(<Harness summary={summary} />); });
}

beforeEach(() => {
  requests.length = 0;
  transcriptReply = { transcripts: [], total_count: 0, has_more: false };
  failTranscriptRequest = false;
  clipboardText = [];
  failClipboard = false;
  toastCalls.length = 0;
  invoke.mockClear();
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: {
    writeText: async (value: string) => {
      if (failClipboard) throw new Error('Clipboard unavailable');
      clipboardText.push(value);
    },
  } } });
});

afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = undefined;
  if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
  else Reflect.deleteProperty(globalThis, 'navigator');
});

describe('meeting detail copy operations', () => {
  it('loads the first transcript page and reports empty and failed fetches', async () => {
    await mount(null);
    await act(async () => operations.handleCopyTranscript());
    expect(requests).toEqual([{ command: 'api_get_meeting_transcripts', args: { meetingId: meeting.id, limit: 1, offset: 0 } }]);
    expect(toastCalls).toContainEqual(['error', 'No transcripts available to copy']);

    requests.length = 0;
    toastCalls.length = 0;
    failTranscriptRequest = true;
    await act(async () => operations.handleCopyTranscript());
    expect(toastCalls).toContainEqual(['error', 'Failed to fetch transcripts for copying']);
    expect(toastCalls).toContainEqual(['error', 'No transcripts available to copy']);
  });

  it('fetches all transcripts, formats relative and legacy timestamps, and tracks the copy', async () => {
    transcriptReply = {
      total_count: 2, has_more: false,
      transcripts: [
        { id: 'one', text: 'First two words', timestamp: 'legacy-time', audio_start_time: 65.9 } as Transcript,
        { id: 'two', text: 'Second line', timestamp: 'old-time' } as Transcript,
      ],
    };
    await mount(null);
    await act(async () => operations.handleCopyTranscript());
    expect(requests.map(request => request.args)).toEqual([
      { meetingId: meeting.id, limit: 1, offset: 0 },
      { meetingId: meeting.id, limit: 2, offset: 0 },
    ]);
    expect(clipboardText[0]).toContain('# Transcript of the Meeting: meeting-42 - Product Review');
    expect(clipboardText[0]).toContain('[01:05] First two words');
    expect(clipboardText[0]).toContain('old-time Second line');
    expect(toastCalls).toContainEqual(['success', 'Transcript copied to clipboard']);
    expect(toastCalls).toContainEqual(['analytics:transcript', '5']);
  });

  it('prefers editor markdown and copies the summary with metadata', async () => {
    await mount({ markdown: 'Fallback markdown' } as MeetingSummary);
    editorRef.current = { getMarkdown: async () => '# Editor version' } as BlockNoteSummaryViewRef;
    await act(async () => operations.handleCopySummary());
    expect(clipboardText[0]).toContain('# Meeting Summary: Product Review');
    expect(clipboardText[0]).toContain('# Editor version');
    expect(clipboardText[0]).not.toContain('Fallback markdown');
    expect(toastCalls).toContainEqual(['success', 'Summary copied to clipboard']);
    expect(toastCalls).toContainEqual(['analytics:summary', 'true']);
  });

  it('falls back to markdown and converts legacy summary sections', async () => {
    await mount({ markdown: 'Markdown source' } as MeetingSummary);
    editorRef.current = { getMarkdown: async () => '' } as BlockNoteSummaryViewRef;
    await act(async () => operations.handleCopySummary());
    expect(clipboardText.at(-1)).toContain('Markdown source');

    await act(async () => renderer!.update(<Harness summary={{
      MeetingName: 'Legacy meeting',
      _section_order: ['decisions'],
      summary_json: 'skip this key',
      decisions: { title: 'Decisions', blocks: [{ content: 'Ship on Tuesday' }, { content: 'Keep the beta private' }] },
      action_items: { title: 'Actions', blocks: [{ content: 'Ask Jordan for review' }] },
    } as unknown as MeetingSummary} />));
    await act(async () => operations.handleCopySummary());
    expect(clipboardText.at(-1)).toContain('## Decisions');
    expect(clipboardText.at(-1)).toContain('- Ship on Tuesday');
    expect(clipboardText.at(-1)).toContain('## Actions');
    expect(clipboardText.at(-1)).toContain('- Ask Jordan for review');
  });

  it('rejects invisible summary content and reports clipboard failures', async () => {
    await mount(null);
    await act(async () => operations.handleCopySummary());
    expect(toastCalls).toContainEqual(['error', 'No summary content available to copy']);

    await act(async () => renderer!.update(<Harness summary={{ markdown: 'Visible note' } as MeetingSummary} />));
    failClipboard = true;
    await act(async () => operations.handleCopySummary());
    expect(toastCalls).toContainEqual(['error', 'Failed to copy summary']);
  });
});
