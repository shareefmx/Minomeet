// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, expect, it, mock } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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

const callbacks = {
  onSummaryChange: () => {},
  onRegenerateSummary: () => {},
};

describe('AISummary rendering states', () => {
  it('shows an actionable error message', () => {
    const html = renderToStaticMarkup(
      <AISummary
        summary={null}
        status="error"
        error="The configured model is unavailable."
        {...callbacks}
      />
    );

    expect(html).toContain('Error Generating Summary');
    expect(html).toContain('The configured model is unavailable.');
    expect(html).toContain('try again');
  });

  it('distinguishes transcript processing from summary generation', () => {
    const processing = renderToStaticMarkup(
      <AISummary summary={null} status="processing" error={null} {...callbacks} />
    );
    const summarizing = renderToStaticMarkup(
      <AISummary summary={null} status="summarizing" error={null} {...callbacks} />
    );
    const regenerating = renderToStaticMarkup(
      <AISummary summary={null} status="regenerating" error={null} {...callbacks} />
    );

    expect(processing).toContain('Processing Transcript');
    expect(processing).toContain('Analyzing your transcript');
    expect(summarizing).toContain('Generating Summary');
    expect(summarizing).toContain('Creating a detailed summary');
    expect(regenerating).toContain('Generating Summary');
  });

  it('reports an empty completed summary and renders populated legacy blocks', () => {
    const empty = renderToStaticMarkup(
      <AISummary summary={null} status="completed" error={null} {...callbacks} />
    );
    expect(empty).toContain('No summary content available.');
    expect(empty).toContain('Try generating a new summary.');

    const summary = {
      Agenda: {
        title: 'Planning',
        blocks: [
          { id: 'Agenda-preserved', type: 'text', content: 'Review milestones', color: 'default' },
          { id: 'legacy-block-id', type: 'bullet', content: 'Confirm owners', color: 'gray' },
        ],
      },
      Decisions: { title: 'Decisions', blocks: [] },
      Broken: { title: 'Recovered section', blocks: null },
      Missing: null,
    } as unknown as Summary;
    const populated = renderToStaticMarkup(
      <AISummary
        summary={summary}
        status="completed"
        error={null}
        meeting={{ id: 'meeting-1', title: 'Sprint planning', created_at: '2026-12-01T09:00:00Z' }}
        {...callbacks}
      />
    );

    expect(populated).toContain('Planning');
    expect(populated).toContain('Review milestones');
    expect(populated).toContain('Confirm owners');
    expect(populated).toContain('text-gray-500');
    expect(populated).toContain('Delete');
    expect(populated).not.toContain('Decisions');
    expect(populated).not.toContain('Recovered section');
  });
});
