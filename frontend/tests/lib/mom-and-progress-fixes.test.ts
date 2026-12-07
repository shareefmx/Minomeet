// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { renderMomDocumentHtml, renderMomDocumentMarkdown } from '../../src/utils/momDocumentRenderer';
import { BUILT_IN_TEMPLATES } from '../../src/utils/momTemplates';
import { formatElapsedMs } from '../../src/components/ui/OperationProgressBar';
import {
  calculateUniformSummaryProgress,
  estimateSummaryGenerationMs,
} from '../../src/utils/summaryProgress';
import type { Meeting } from '../../src/types/meeting';

const FRONTEND_ROOT = path.resolve(__dirname, '../..');

function readFrontend(relPath: string): string {
  return fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
}

describe('Item 1: Participant grounding and empty fallback in MOM & Exports', () => {
  it('renders Participants not identified instead of sample boilerplate when attendees array is empty', () => {
    const meeting: Meeting = {
      id: 'm-no-names',
      title: 'Anonymous Sync',
      createdAt: '2026-11-27T01:00:00Z',
      updatedAt: '2026-11-27T01:00:00Z',
      duration: '06:00',
      transcript: [
        { id: '1', time: '00:05', speaker: 'Speaker 1', text: 'We approved the Q4 rollout.' },
      ],
      summary: {
        title: 'Anonymous Sync',
        date: '2026-11-27',
        attendees: [],
        participants: [],
        summary: 'The team approved the Q4 rollout schedule.',
        keyDecisions: ['D-01: Approved Q4 rollout'],
        actionItems: [{ id: 'a-1', owner: 'Unassigned', task: 'Deploy v2', due: 'Friday', notes: 'Staging' }],
        discussionHighlights: ['Approved rollout'],
        nextSteps: ['Monitor metrics'],
        template: 'Standard Meeting Notes & MOM',
        templateId: 'std-mom',
        language: 'English',
        modelUsed: 'Built-in AI',
        generatedAt: '2026-11-27T01:05:00Z',
      },
    };

    const html = renderMomDocumentHtml(BUILT_IN_TEMPLATES[0], meeting);
    const md = renderMomDocumentMarkdown(BUILT_IN_TEMPLATES[0], meeting);

    expect(html).toContain('Participants not identified');
    expect(md).toContain('Participants not identified');
    expect(html).not.toContain('Sarah Chen');
    expect(md).not.toContain('Alex Rivera');
  });

  it('uses verified participants and roles when provided', () => {
    const meeting: Meeting = {
      id: 'm-named',
      title: 'Named Sync',
      createdAt: '2026-11-27T01:00:00Z',
      updatedAt: '2026-11-27T01:00:00Z',
      duration: '12:00',
      transcript: [],
      summary: {
        title: 'Named Sync',
        date: '2026-11-27',
        attendees: ['Eric', 'Daniel'],
        participants: [
          { name: 'Eric', role: 'Engineering Lead', evidence: 'Thanks, Eric' },
          { name: 'Daniel', role: 'Security', evidence: 'Daniel will review' },
        ],
        summary: 'Eric and Daniel aligned on security sign-off.',
        keyDecisions: [],
        actionItems: [],
        discussionHighlights: [],
        template: 'Standard Meeting Notes & MOM',
        templateId: 'std-mom',
        language: 'English',
        modelUsed: 'Built-in AI',
        generatedAt: '2026-11-27T01:05:00Z',
      },
    };

    const md = renderMomDocumentMarkdown(BUILT_IN_TEMPLATES[0], meeting);
    expect(md).toContain('| Eric | Engineering Lead | Present |');
    expect(md).toContain('| Daniel | Security | Present |');
  });

  it('NotesScreen shows Participants not identified and syncs participant owner datalist', () => {
    const src = readFrontend('src/components/screens/NotesScreen.tsx');
    expect(src).toContain('Participants not identified');
    expect(src).toContain('mom-participant-owners');
    expect(src).toContain('updatedParticipants');
  });
});

describe('Item 2: Unified generateMom and Template Change Regeneration', () => {
  it('MeetingContext, NotesScreen, and FollowUpEmailModal share unified generateMom with undo snapshot', () => {
    const ctxSrc = readFrontend('src/context/MeetingContext.tsx');
    const notesSrc = readFrontend('src/components/screens/NotesScreen.tsx');
    const emailSrc = readFrontend('src/components/modals/FollowUpEmailModal.tsx');

    expect(ctxSrc).toContain('const generateMom = async');
    expect(ctxSrc).toContain('previousSummaryMapRef');
    expect(ctxSrc).toContain('restorePreviousSummary');
    expect(ctxSrc).toContain('Previous MOM preserved.');

    // NotesScreen prompts confirm & regenerates on template selection + supports restore
    expect(notesSrc).toContain('pendingTemplateConfirm');
    expect(notesSrc).toContain('Your manual edits to the current MOM will be replaced. Undo is available.');
    expect(notesSrc).toContain('Restore previous version');
    expect(notesSrc).not.toContain('Click "Regenerate" to update MOM.');

    // FollowUpEmailModal calls unified generateMom
    expect(emailSrc).toContain('generateMom(');
  });
});

describe('Item 3: Enhance Button Error Visibility, Stale Closure Fix & Gated Toasts', () => {
  it('renders enhanceError visibly inline, fixes async closure ref, and keeps button clickable', () => {
    const src = readFrontend('src/components/screens/NotesScreen.tsx');
    expect(src).toContain('enhanceError && (');
    expect(src).toContain('role="alert"');
    expect(src).toContain('activeMeetingRef.current');
    expect(src).toContain("settings?.notifications !== false");
    expect(src).toContain("code: 'not_configured'");
  });
});

describe('Item 4: First-Setup Wizard Truthful Interpreter Model Coverage', () => {
  it('does not duplicate Parakeet card or invent fake interpreter downloads', () => {
    const src = readFrontend('src/components/onboarding/steps/DownloadProgressStep.tsx');
    expect(src).toContain('Used by Meetings &amp; AI Interpreter (no extra interpreter model download needed)');
    const matches = src.match(/renderDownloadCard\(/g) || [];
    expect(matches.length).toBe(2); // Transcription Engine + Summary Engine only
  });
});

describe('Item 5 & 7: Shared Progress Sync, Naming Hold & Cancellable Import', () => {
  it('OperationProgressBar helper formats elapsed clock cleanly', () => {
    expect(formatElapsedMs(0)).toBe('00:00');
    expect(formatElapsedMs(65_000)).toBe('01:05');
  });

  it('ImportAudioModal removes disabled lock on Cancel, holds below 100 before naming, and tracks stall/jobId', () => {
    const importSrc = readFrontend('src/components/modals/ImportAudioModal.tsx');
    const notesSrc = readFrontend('src/components/screens/NotesScreen.tsx');
    const opBarSrc = readFrontend('src/components/ui/OperationProgressBar.tsx');

    expect(importSrc).toContain('Waiting for your meeting name...');
    expect(importSrc).toContain('useOperationProgress(30_000)');
    expect(importSrc).toContain('OperationProgressBar');
    expect(importSrc).toContain('activeJobIdRef.current = jobId');
    expect(importSrc).not.toContain('disabled={isCancelling}');

    // NotesScreen uses uniform generation-time 1..99 animation without sudden stage percentage jumps
    expect(notesSrc).toContain('calculateUniformSummaryProgress');
    expect(notesSrc).toContain('animate-shimmer');
    expect(notesSrc).not.toContain('setSummaryProgress((prev) => Math.max(prev, 72))');
    expect(opBarSrc).toContain('progress-indeterminate-shimmer');
    expect(opBarSrc).toContain('Taking longer than expected (30s+)');
  });

  it('advances summary progress uniformly from 1 to 99 at constant speed based on generation time', () => {
    const estMs = 20_000;
    const p0 = calculateUniformSummaryProgress(0, estMs);
    const p25 = calculateUniformSummaryProgress(5_000, estMs);
    const p50 = calculateUniformSummaryProgress(10_000, estMs);
    const p75 = calculateUniformSummaryProgress(15_000, estMs);
    const p100 = calculateUniformSummaryProgress(20_000, estMs);
    const pOver = calculateUniformSummaryProgress(26_000, estMs);

    expect(p0).toBe(1);
    expect(p25).toBe(25);
    expect(p50).toBe(49);
    expect(p75).toBe(73);
    // Step increments across equal 5s intervals remain uniform (24% per quarter)
    expect(p50 - p25).toBe(p25 - p0);
    expect(p75 - p50).toBe(p50 - p25);
    expect(p100).toBe(98);
    expect(pOver).toBe(99);

    // Estimated duration uses previous generation time or local/cloud history scaling
    expect(
      estimateSummaryGenerationMs({
        provider: 'builtin-ai',
        modelId: 'qwen3.5:4b',
        transcriptChars: 3_000,
        previousMeetingGenMs: 18_500,
      })
    ).toBe(18_500);
    expect(
      estimateSummaryGenerationMs({
        provider: 'builtin-ai',
        modelId: 'qwen3.5:4b',
        transcriptChars: 2_000,
        history: {
          'builtin-ai:qwen3.5:4b': { durationMs: 24_000, transcriptChars: 1_000, updatedAt: Date.now() },
        },
      })
    ).toBe(48_000);
  });
});
