// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AudioLevelMeter, CompactAudioLevelMeter } from '../../src/components/AudioLevelMeter';
import { ConfidenceIndicator } from '../../src/components/ConfidenceIndicator';
import { EditableTitle } from '../../src/components/EditableTitle';

describe('AudioLevelMeter', () => {
  it('renders device activity, scaled levels, peak marker, and custom class', () => {
    const html = renderToStaticMarkup(
      <AudioLevelMeter
        rmsLevel={0.3}
        peakLevel={0.35}
        isActive={true}
        deviceName="Desk microphone"
        className="test-meter"
      />
    );

    expect(html).toContain('test-meter');
    expect(html).toContain('Desk microphone - Active');
    expect(html).toContain('bg-green-400 animate-pulse');
    expect(html).toContain('width:57%');
    expect(html).toContain('left:62%');
    expect(html).toContain('bg-yellow-500');
    expect(html).toContain('62%');
  });

  it('uses inactive state, small dimensions, and low-level coloring', () => {
    const html = renderToStaticMarkup(
      <AudioLevelMeter
        rmsLevel={0.01}
        peakLevel={0.01}
        isActive={false}
        deviceName="USB input"
        size="small"
      />
    );

    expect(html).toContain('USB input - Inactive');
    expect(html).toContain('bg-gray-300');
    expect(html).toContain('h-2 relative');
    expect(html).toContain('h-1.5 bg-green-500');
    expect(html).toContain('4%');
    expect(html).not.toContain('absolute top-0 bottom-0 w-0.5');
  });

  it('uses large dimensions and high-level coloring while clamping inputs', () => {
    const html = renderToStaticMarkup(
      <AudioLevelMeter
        rmsLevel={2}
        peakLevel={-1}
        isActive={true}
        deviceName="Loopback"
        size="large"
      />
    );

    expect(html).toContain('h-4 relative');
    expect(html).toContain('h-3 bg-red-500');
    expect(html).toContain('width:100%');
    expect(html).toContain('100%');
  });

  it('shows the medium yellow range without a peak marker when levels are equal', () => {
    const html = renderToStaticMarkup(
      <AudioLevelMeter
        rmsLevel={0.3}
        peakLevel={0.3}
        isActive={false}
        deviceName="Built-in input"
      />
    );

    expect(html).toContain('h-3 relative');
    expect(html).toContain('text-sm');
    expect(html).toContain('bg-yellow-500');
    expect(html).not.toContain('absolute top-0 bottom-0 w-0.5');
  });
});

describe('CompactAudioLevelMeter', () => {
  it('renders an active green meter and honors its class name', () => {
    const html = renderToStaticMarkup(
      <CompactAudioLevelMeter rmsLevel={0.1} peakLevel={0.8} isActive className="compact-test" />
    );

    expect(html).toContain('compact-test');
    expect(html).toContain('bg-green-400');
    expect(html).toContain('width:28%');
    expect(html).not.toContain('animate-pulse');
  });

  it('selects yellow and red compact ranges and inactive state', () => {
    const yellow = renderToStaticMarkup(
      <CompactAudioLevelMeter rmsLevel={0.3} peakLevel={0} isActive={false} />
    );
    const red = renderToStaticMarkup(
      <CompactAudioLevelMeter rmsLevel={0.8} peakLevel={0} isActive={false} />
    );

    expect(yellow).toContain('bg-yellow-400');
    expect(yellow).toContain('bg-gray-300');
    expect(red).toContain('bg-red-400');
  });
});

describe('ConfidenceIndicator', () => {
  it('can be disabled without rendering status content', () => {
    expect(renderToStaticMarkup(<ConfidenceIndicator confidence={0.99} showIndicator={false} />)).toBe('');
  });

  it.each([
    [0.8, 'High confidence', 'bg-green-500'],
    [0.7, 'Good confidence', 'bg-yellow-500'],
    [0.4, 'Medium confidence', 'bg-orange-500'],
    [0.39, 'Low confidence', 'bg-red-500'],
  ])('labels confidence %s at the right threshold', (confidence, label, color) => {
    const html = renderToStaticMarkup(<ConfidenceIndicator confidence={confidence} />);

    expect(html).toContain(`${Math.round(confidence * 100)}% confidence - ${label}`);
    expect(html).toContain(`aria-label="Transcription confidence: ${Math.round(confidence * 100)}%"`);
    expect(html).toContain(color);
  });
});

describe('EditableTitle', () => {
  const callbacks = {
    onStartEditing: () => {},
    onFinishEditing: () => {},
    onChange: () => {},
  };

  it('renders the read-only title and optional delete action', () => {
    const withoutDelete = renderToStaticMarkup(
      <EditableTitle title="Weekly sync" isEditing={false} {...callbacks} />
    );
    const withDelete = renderToStaticMarkup(
      <EditableTitle title="Weekly sync" isEditing={false} {...callbacks} onDelete={() => {}} />
    );

    expect(withoutDelete).toContain('<h1');
    expect(withoutDelete).toContain('Weekly sync');
    expect(withoutDelete).toContain('title="Edit section title"');
    expect(withoutDelete).not.toContain('title="Delete section"');
    expect(withDelete).toContain('title="Delete section"');
  });

  it('renders the editable textarea with the current title', () => {
    const html = renderToStaticMarkup(
      <EditableTitle title="Planning & review" isEditing={true} {...callbacks} />
    );

    expect(html).toContain('<textarea');
    expect(html).toContain('rows="1"');
    expect(html).toContain('Planning &amp; review');
    expect(html).not.toContain('<h1');
  });
});
