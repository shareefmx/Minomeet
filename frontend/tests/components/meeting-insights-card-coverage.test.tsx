// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { describe, expect, it } from 'bun:test';
import { create, type ReactTestRenderer } from 'react-test-renderer';
import { MeetingInsightsCard } from '../../src/components/MeetingDetails/MeetingInsightsCard';
import type { Transcript } from '../../src/types';

function transcript(text: string, fields: Partial<Transcript> = {}): Transcript {
  return { id: 'segment-1', text, timestamp: '00:00:01', ...fields };
}

function renderedText(renderer: ReactTestRenderer): string {
  return renderer.root.findAllByType('span').flatMap(node => node.children).join(' ');
}

describe('MeetingInsightsCard metrics', () => {
  it('renders nothing when there are no transcript segments or no words', () => {
    expect(create(<MeetingInsightsCard meetingTitle="Empty" transcripts={[]} />).toJSON()).toBeNull();
    expect(create(<MeetingInsightsCard meetingTitle="Empty" transcripts={[transcript('... !')]} />).toJSON()).toBeNull();
  });

  it('computes spoken words, a deliberate pace, estimated duration, and ranked topics', () => {
    const renderer = create(<MeetingInsightsCard
      meetingTitle="Launch review"
      transcripts={[
        transcript('The team shipped robust audio pipelines; robust testing and robust releases.'),
        transcript('Pipelines, audio, and testing are ready.'),
      ]}
    />);
    const content = renderedText(renderer);

    expect(content).toContain('words spoken');
    expect(content).toContain('17');
    expect(content).toContain('Deliberate');
    expect(content).toContain('2');
    expect(content).toContain('1');
    expect(content).toContain('Robust');
    expect(content).toContain('Pipelines');
  });

  it('uses the supplied duration to classify fast and optimal speaking pace', () => {
    const fast = create(<MeetingInsightsCard
      meetingTitle="Fast review"
      durationSeconds={60}
      transcripts={[transcript(Array.from({ length: 170 }, () => 'content').join(' '))]}
    />);
    expect(renderedText(fast)).toContain('Fast');

    const optimal = create(<MeetingInsightsCard
      meetingTitle="Balanced review"
      durationSeconds={60}
      transcripts={[transcript(Array.from({ length: 130 }, () => 'content').join(' '))]}
    />);
    expect(renderedText(optimal)).toContain('Optimal');
  });

  it('estimates duration from audio end time, legacy chunk time, and word count', () => {
    const fromAudio = create(<MeetingInsightsCard
      meetingTitle="Audio estimate"
      transcripts={[transcript('audio estimate', { audio_end_time: 120 })]}
    />);
    expect(renderedText(fromAudio)).toContain('2');

    const fromLegacy = create(<MeetingInsightsCard
      meetingTitle="Legacy estimate"
      transcripts={[transcript('legacy estimate', { chunk_start_time: 180 })]}
    />);
    expect(renderedText(fromLegacy)).toContain('3');

    const fromWords = create(<MeetingInsightsCard
      meetingTitle="Word estimate"
      transcripts={[transcript(Array.from({ length: 260 }, () => 'content').join(' '))]}
    />);
    expect(renderedText(fromWords)).toContain('2');
  });
});
