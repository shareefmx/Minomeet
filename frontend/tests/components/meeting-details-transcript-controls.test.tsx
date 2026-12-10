// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterAll, afterEach, expect, mock, test } from 'bun:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { Transcript } from '@/types';

const originalButton = await import('@/components/ui/button');
const originalButtonGroup = await import('@/components/ui/button-group');
const originalAnalytics = await import('@/lib/analytics');
const originalConfig = await import('@/contexts/ConfigContext');
const originalRetranscribe = await import('@/components/MeetingDetails/RetranscribeDialog');

type MockButtonProps = {
  children?: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  title?: string;
  className?: string;
};
const Button = ({ children, onClick, disabled, title, className }: MockButtonProps) => (
  <button onClick={onClick} disabled={disabled} title={title} className={className}>{children}</button>
);
const ButtonGroup = ({ children }: React.PropsWithChildren) => <div>{children}</div>;
const trackButtonClick = mock(() => {});
let betaEnabled = false;
let virtualizedProps: Record<string, unknown> | undefined;
const onCompleteRetranscribe = mock(async () => {});

mock.module('@/components/ui/button', () => ({ Button }));
mock.module('@/components/ui/button-group', () => ({ ButtonGroup }));
mock.module('@/lib/analytics', () => ({ default: { trackButtonClick } }));
mock.module('@/contexts/ConfigContext', () => ({
  useConfig: () => ({ betaFeatures: { importAndRetranscribe: betaEnabled } }),
}));
mock.module('@/components/MeetingDetails/RetranscribeDialog', () => ({
  RetranscribeDialog: ({ open, onComplete }: { open: boolean; onComplete: () => Promise<void> }) => (
    open ? <button data-testid="retranscribe-dialog" onClick={onComplete}>Done</button> : null
  ),
}));
mock.module('@/components/VirtualizedTranscriptView', () => ({
  VirtualizedTranscriptView: (props: Record<string, unknown>) => {
    virtualizedProps = props;
    return <div data-testid="virtualized-transcript" />;
  },
}));

const { TranscriptPanel } = await import('@/components/MeetingDetails/TranscriptPanel');
const { TranscriptButtonGroup } = await import('@/components/MeetingDetails/TranscriptButtonGroup');
const { SummaryUpdaterButtonGroup } = await import('@/components/MeetingDetails/SummaryUpdaterButtonGroup');

let renderer: ReactTestRenderer | undefined;

afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = undefined;
  betaEnabled = false;
  virtualizedProps = undefined;
  trackButtonClick.mockClear();
  onCompleteRetranscribe.mockClear();
});

afterAll(() => {
  mock.module('@/components/ui/button', () => originalButton);
  mock.module('@/components/ui/button-group', () => originalButtonGroup);
  mock.module('@/lib/analytics', () => originalAnalytics);
  mock.module('@/contexts/ConfigContext', () => originalConfig);
  mock.module('@/components/MeetingDetails/RetranscribeDialog', () => originalRetranscribe);
});

const transcript = (id: string, text: string, start: number): Transcript => ({
  id,
  text,
  confidence: 0.9,
  audio_start_time: start,
  audio_end_time: start + 1.25,
  timestamp: `[00:${String(Math.floor(start)).padStart(2, '0')}]`,
  sequence_id: 1,
});

function mountPanel(overrides: Partial<React.ComponentProps<typeof TranscriptPanel>> = {}) {
  const props: React.ComponentProps<typeof TranscriptPanel> = {
    transcripts: [transcript('one', 'First sentence.', 12)],
    customPrompt: 'Project context',
    onPromptChange: () => {},
    onCopyTranscript: () => {},
    onOpenMeetingFolder: async () => {},
    isRecording: false,
    ...overrides,
  };
  renderer = create(<TranscriptPanel {...props} />);
}

test('transcript panel maps transcript rows and exposes editable summary context', async () => {
  const onPromptChange = mock(() => {});
  mountPanel({ onPromptChange, disableAutoScroll: true });
  const props = virtualizedProps;
  expect(props?.segments).toEqual([{
    id: 'one', timestamp: 12, endTime: 13.25, text: 'First sentence.', confidence: 0.9,
  }]);
  expect(props?.disableAutoScroll).toBe(true);
  const textarea = renderer!.root.findByType('textarea');
  expect(textarea.props.value).toBe('Project context');
  await act(async () => textarea.props.onChange({ target: { value: 'Added context' } }));
  expect(onPromptChange).toHaveBeenCalledWith('Added context');
});

test('transcript panel uses paged segments and hides context while recording or empty', () => {
  const page = [{ id: 'page-1', timestamp: 22, text: 'Paged transcript' }];
  mountPanel({ usePagination: true, segments: page, hasMore: true, isLoadingMore: true, isRecording: true });
  expect(virtualizedProps?.segments).toBe(page);
  expect(virtualizedProps?.hasMore).toBe(true);
  expect(virtualizedProps?.isLoadingMore).toBe(true);
  expect(renderer!.root.findAllByType('textarea')).toHaveLength(0);

  renderer!.unmount();
  renderer = undefined;
  mountPanel({ transcripts: [], customPrompt: '' });
  expect(virtualizedProps?.segments).toEqual([]);
  expect(renderer!.root.findAllByType('textarea')).toHaveLength(0);
});

test('transcript buttons gate copying, open the folder, and run beta retranscription', async () => {
  const copy = mock(() => {});
  const open = mock(async () => {});
  const refetch = mock(async () => {});
  betaEnabled = true;
  await act(async () => {
    renderer = create(
      <TranscriptButtonGroup
        transcriptCount={2}
        onCopyTranscript={copy}
        onOpenMeetingFolder={open}
        meetingId="meeting-1"
        meetingFolderPath="/tmp/meeting-1"
        onRefetchTranscripts={refetch}
      />,
    );
  });
  const buttons = renderer!.root.findAllByType('button');
  expect(buttons.find(button => button.props.title === 'Copy Transcript')?.props.disabled).toBe(false);
  await act(async () => buttons.find(button => button.props.title === 'Copy Transcript')!.props.onClick());
  await act(async () => buttons.find(button => button.props.title === 'Open Recording Folder')!.props.onClick());
  expect(copy).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledTimes(1);
  expect(trackButtonClick).toHaveBeenCalledWith('copy_transcript', 'meeting_details');
  expect(trackButtonClick).toHaveBeenCalledWith('open_recording_folder', 'meeting_details');

  await act(async () => buttons.find(button => button.props.title?.startsWith('Retranscribe'))!.props.onClick());
  const dialog = renderer!.root.findByProps({ 'data-testid': 'retranscribe-dialog' });
  await act(async () => dialog.props.onClick());
  expect(refetch).toHaveBeenCalledTimes(1);
  expect(trackButtonClick).toHaveBeenCalledWith('enhance_transcript', 'meeting_details');
});

test('summary action buttons report save, copy, and sync actions and disable save while busy', async () => {
  const save = mock(async () => {});
  const copy = mock(async () => {});
  const sync = mock(() => {});
  await act(async () => {
    renderer = create(
      <SummaryUpdaterButtonGroup
        isSaving={false}
        isDirty
        onSave={save}
        onCopy={copy}
        onOpenSyncActions={sync}
      />,
    );
  });
  const buttons = renderer!.root.findAllByType('button');
  expect(buttons.find(button => button.props.title === 'Save Changes')?.props.className).toContain('bg-green-200');
  await act(async () => buttons.find(button => button.props.title === 'Save Changes')!.props.onClick());
  await act(async () => buttons.find(button => button.props.title === 'Copy Summary')!.props.onClick());
  await act(async () => buttons.find(button => button.props.title === 'Action Items & Webhooks')!.props.onClick());
  expect(save).toHaveBeenCalledTimes(1);
  expect(copy).toHaveBeenCalledTimes(1);
  expect(sync).toHaveBeenCalledTimes(1);
  expect(trackButtonClick).toHaveBeenCalledWith('save_changes', 'meeting_details');
  expect(trackButtonClick).toHaveBeenCalledWith('copy_summary', 'meeting_details');
  expect(trackButtonClick).toHaveBeenCalledWith('sync_actions', 'meeting_details');

  renderer!.unmount();
  renderer = undefined;
  await act(async () => {
    renderer = create(
      <SummaryUpdaterButtonGroup isSaving isDirty onSave={save} onCopy={copy} />,
    );
  });
  expect(renderer!.root.findByProps({ title: 'Saving' }).props.disabled).toBe(true);
  expect(renderer!.root.findAllByProps({ title: 'Action Items & Webhooks' })).toHaveLength(0);
});
