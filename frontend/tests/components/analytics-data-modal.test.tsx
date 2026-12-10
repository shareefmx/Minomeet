// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { describe, expect, it } from 'bun:test';
import { act, create } from 'react-test-renderer';

const { default: AnalyticsDataModal } = await import('../../src/components/AnalyticsDataModal');

describe('AnalyticsDataModal disclosure', () => {
  it('stays hidden until opened and explains collected and excluded data', () => {
    let closed = 0;
    let confirmed = 0;
    const renderer = create(<AnalyticsDataModal isOpen={false} onClose={() => closed++} onConfirmDisable={() => confirmed++} />);
    expect(renderer.toJSON()).toBeNull();
    act(() => renderer.update(<AnalyticsDataModal isOpen onClose={() => closed++} onConfirmDisable={() => confirmed++} />));

    const content = JSON.stringify(renderer.toJSON());
    expect(content).toContain('What Analytics Collects');
    expect(content).toContain('Your Privacy is Protected');
    expect(content).toContain('Model Preferences');
    expect(content).toContain('Anonymous Meeting Metrics');
    expect(content).toContain('Device Types (Not Names)');
    expect(content).toContain('App Usage Patterns');
    expect(content).toContain('Platform Information');
    expect(content).toContain('What We DON\'T Collect');
    expect(content).toContain('Example Event');

    const buttons = renderer.root.findAllByType('button');
    expect(buttons).toHaveLength(3);
    act(() => buttons[0].props.onClick());
    act(() => buttons[1].props.onClick());
    act(() => buttons[2].props.onClick());
    expect(closed).toBe(2);
    expect(confirmed).toBe(1);
    act(() => renderer.unmount());
  });
});
