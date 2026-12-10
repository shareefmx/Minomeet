// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { describe, expect, it } from 'bun:test';
import { create } from 'react-test-renderer';
import { formatElapsedMs, OperationProgressBar } from '../../src/components/ui/OperationProgressBar';

describe('OperationProgressBar', () => {
  it('formats elapsed time and renders bounded running progress with wait and cancel affordances', () => {
    expect(formatElapsedMs(-1000)).toBe('00:00');
    expect(formatElapsedMs(0)).toBe('00:00');
    expect(formatElapsedMs(65_900)).toBe('01:05');

    let cancelled = 0;
    const renderer = create(<OperationProgressBar
      percent={0} phase="Uploading" phasePercent={43} elapsedMs={65_900}
      waiting stalled onCancel={() => { cancelled += 1; }} cancelLabel="Stop upload"
      isCancelling className="custom-progress"
    />);
    const root = renderer.root;
    expect(root.findByProps({ 'data-testid': 'progress-indeterminate-shimmer' })).toBeDefined();
    expect(root.findAllByType('span').map(node => node.children.join('')).join(' ')).toContain('Uploading (43%)');
    expect(root.findAllByType('span').map(node => node.children.join('')).join(' ')).toContain('01:05');
    expect(root.findByType('button').children.join('')).toBe('Cancelling...');
    root.findByType('button').props.onClick();
    expect(cancelled).toBe(1);
    expect(root.findAllByType('div').some(node => String(node.props.className).includes('Taking longer than expected'))).toBe(false);
    expect(root.findAllByType('div').map(node => String(node.props.className)).join(' ')).toContain('custom-progress');
    const bar = root.findAllByType('div').find(node => node.props.style?.width === '1%');
    expect(bar).toBeDefined();
  });

  it('renders done, failure, cancellation, idle and compact variants', () => {
    const done = create(<OperationProgressBar percent={20} status="done" />).root;
    expect(done.findAllByType('div').some(node => node.props.style?.width === '100%')).toBe(true);
    expect(done.findAllByType('div').map(node => String(node.props.className)).join(' ')).toContain('from-green-500');

    const failed = create(<OperationProgressBar percent={150} status="failed" message="Failed" />).root;
    expect(failed.findAllByType('div').map(node => String(node.props.className)).join(' ')).toContain('from-red-500');
    expect(failed.findAllByType('div').some(node => node.props.style?.width === '99%')).toBe(true);
    expect(failed.findAllByType('span').map(node => node.children.join('')).join(' ')).toContain('Failed');

    const cancelled = create(<OperationProgressBar percent={-5} status="cancelled" />).root;
    expect(cancelled.findAllByType('div').map(node => String(node.props.className)).join(' ')).toContain('from-amber-500');

    const compact = create(<OperationProgressBar percent={55} status="idle" compact phase="Working" />).root;
    expect(compact.findAllByType('span')).toHaveLength(0);
    expect(compact.findAllByType('div').some(node => node.props.style?.width === '55%')).toBe(true);
  });
});
