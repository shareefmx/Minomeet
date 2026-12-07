// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { AudioToolsWizardRow } from '../../src/components/settings/AudioToolsCard';
import type { FfmpegRuntimeStatus } from '../../src/services/api';

const makeStatus = (overrides: Partial<FfmpegRuntimeStatus> = {}): FfmpegRuntimeStatus => ({
  ffmpegOk: false,
  resolvedPath: null,
  source: null,
  version: null,
  isLgpl: null,
  status: 'idle',
  progress: 0,
  downloadedBytes: 0,
  totalBytes: 0,
  error: null,
  ...overrides,
});

describe('Audio Tools Wizard Row & FFmpeg Wiring', () => {
  it('renders nothing on wizard page 3 when ffmpegOk is true', () => {
    const html = renderToStaticMarkup(
      <AudioToolsWizardRow
        status={makeStatus({ ffmpegOk: true, status: 'ready', source: 'sidecar', progress: 100 })}
        loaded={true}
        skipped={false}
        onDownload={() => {}}
        onPause={() => {}}
        onCancel={() => {}}
        onSkip={() => {}}
      />
    );
    expect(html).toBe('');
  });

  it('renders compact Audio tools row when ffmpegOk is false', () => {
    const html = renderToStaticMarkup(
      <AudioToolsWizardRow
        status={makeStatus({ ffmpegOk: false, status: 'idle' })}
        loaded={true}
        skipped={false}
        onDownload={() => {}}
        onPause={() => {}}
        onCancel={() => {}}
        onSkip={() => {}}
      />
    );
    expect(html).toContain('Audio tools');
    expect(html).toContain('Audio converter missing. Needed to import video and some audio formats.');
    expect(html).toContain('Download');
    expect(html).toContain('Skip');
  });

  it('renders nothing once skipped so Continue stays unblocked', () => {
    const html = renderToStaticMarkup(
      <AudioToolsWizardRow
        status={makeStatus({ ffmpegOk: false, status: 'idle' })}
        loaded={true}
        skipped={true}
        onDownload={() => {}}
        onPause={() => {}}
        onCancel={() => {}}
        onSkip={() => {}}
      />
    );
    expect(html).toBe('');

    const wizardSource = readFileSync(
      resolve(__dirname, '../../src/components/onboarding/steps/DownloadProgressStep.tsx'),
      'utf8'
    );
    expect(wizardSource).toContain('<AudioToolsWizardRow');
    expect(wizardSource).not.toContain('canContinue && audioTools');
    expect(wizardSource).not.toContain('audioTools.status.ffmpegOk &&');
  });

  it('shows Pause and Cancel during download and Retry on error', () => {
    const downloadingHtml = renderToStaticMarkup(
      <AudioToolsWizardRow
        status={makeStatus({
          ffmpegOk: false,
          status: 'downloading',
          progress: 42,
          downloadedBytes: 4_200_000,
          totalBytes: 10_000_000,
        })}
        loaded={true}
        skipped={false}
        onDownload={() => {}}
        onPause={() => {}}
        onCancel={() => {}}
        onSkip={() => {}}
      />
    );
    expect(downloadingHtml).toContain('Pause');
    expect(downloadingHtml).toContain('Cancel');
    expect(downloadingHtml).toContain('42%');

    const errorHtml = renderToStaticMarkup(
      <AudioToolsWizardRow
        status={makeStatus({
          ffmpegOk: false,
          status: 'error',
          error: 'Checksum verification failed',
        })}
        loaded={true}
        skipped={false}
        onDownload={() => {}}
        onPause={() => {}}
        onCancel={() => {}}
        onSkip={() => {}}
      />
    );
    expect(errorHtml).toContain('Retry');
    expect(errorHtml).toContain('Checksum verification failed');
  });

  it('wires Audio converter needed error to Settings > General in ImportAudioModal and SettingsScreen', () => {
    const importSource = readFileSync(
      resolve(__dirname, '../../src/components/modals/ImportAudioModal.tsx'),
      'utf8'
    );
    expect(importSource).toContain("inlineError.includes('Audio converter needed')");
    expect(importSource).toContain("setSettingsTab('general')");
    expect(importSource).toContain('Open Settings to download Audio tools');

    const settingsSource = readFileSync(
      resolve(__dirname, '../../src/components/screens/SettingsScreen.tsx'),
      'utf8'
    );
    expect(settingsSource).toContain('<AudioToolsSettingsCard />');
  });
});
