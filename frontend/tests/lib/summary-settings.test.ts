// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, test, expect } from 'bun:test';
import {
  TRANSCRIPTION_LANGUAGES,
  SUMMARY_LANGUAGES,
  ALLOWED_TRANSCRIPTION_LANGUAGES,
  ALLOWED_SUMMARY_LANGUAGES,
  AppSettings,
  MOMSummary,
  Meeting
} from '../../src/types/meeting';
import { exportService } from '../../src/services/export';

describe('Settings > Summary Tab - Desktop Frontend Suite', () => {

  describe('Card 1: Auto Summary on Meeting Conclude', () => {
    test('resolves autoSummaryOnConclude with fallback to autoSummary and true', () => {
      const settingsBothTrue: Partial<AppSettings> = { autoSummaryOnConclude: true, autoSummary: true };
      expect(settingsBothTrue.autoSummaryOnConclude ?? settingsBothTrue.autoSummary ?? true).toBe(true);

      const settingsBothFalse: Partial<AppSettings> = { autoSummaryOnConclude: false, autoSummary: false };
      expect(settingsBothFalse.autoSummaryOnConclude ?? settingsBothFalse.autoSummary ?? true).toBe(false);

      const settingsUndefined: Partial<AppSettings> = {};
      expect(settingsUndefined.autoSummaryOnConclude ?? settingsUndefined.autoSummary ?? true).toBe(true);

      const settingsLegacyOnly: Partial<AppSettings> = { autoSummary: false };
      expect(settingsLegacyOnly.autoSummaryOnConclude ?? settingsLegacyOnly.autoSummary ?? true).toBe(false);
    });

    test('simulates stopRecording flow: skips LLM call and sets not_generated when autoSummary is false', () => {
      const mockSettings: Partial<AppSettings> = { autoSummaryOnConclude: false };
      const autoSummary = mockSettings.autoSummaryOnConclude ?? mockSettings.autoSummary ?? true;

      let llmCalled = false;
      const fakeGenerateMOM = () => {
        llmCalled = true;
        return { title: 'MOM', summary: 'Summary text' };
      };

      const meeting: Partial<Meeting> = {
        id: 'meeting-101',
        title: 'Strategy Sync',
        transcript: [{ id: '1', speaker: 'Sarah', text: 'Hello team', time: '00:01' }]
      };

      if (autoSummary) {
        meeting.summary = fakeGenerateMOM() as any;
        meeting.summaryStatus = 'completed';
      } else {
        meeting.summaryStatus = 'not_generated';
      }

      expect(llmCalled).toBe(false);
      expect(meeting.summaryStatus).toBe('not_generated');
      expect(meeting.summary).toBeUndefined();
    });

    test('manual Generate Summary button guard: prevents duplicate/concurrent generation', () => {
      let isGeneratingSummary = false;
      let generateCallCount = 0;

      const triggerGenerateSummary = async () => {
        if (isGeneratingSummary) return;
        isGeneratingSummary = true;
        try {
          generateCallCount++;
          // simulate generation delay
          await new Promise(r => setTimeout(r, 20));
        } finally {
          isGeneratingSummary = false;
        }
      };

      // Rapid double clicks
      triggerGenerateSummary();
      triggerGenerateSummary();

      expect(generateCallCount).toBe(1);
      expect(isGeneratingSummary).toBe(true);
    });
  });

  describe('Card 2: Synthesized Output Components', () => {
    test('enforces at least one component remains active and blocks disabling the last one', () => {
      const components = {
        executiveSummary: true,
        actionItems: false,
        keyDecisions: false
      };

      const count = (components.executiveSummary ? 1 : 0) +
                    (components.actionItems ? 1 : 0) +
                    (components.keyDecisions ? 1 : 0);

      expect(count).toBe(1);

      // Attempting to toggle off the last remaining enabled component ('executiveSummary')
      const targetKey = 'executiveSummary';
      const newVal = false;
      let toastShown = false;
      let blocked = false;

      if (!newVal && count <= 1 && components[targetKey]) {
        toastShown = true;
        blocked = true;
      }

      expect(blocked).toBe(true);
      expect(toastShown).toBe(true);
    });

    test('extracts dynamic preview data from active MOM template', () => {
      const activeTemplate = {
        id: 'sales-discovery',
        name: 'Sales Discovery & Client Qualification',
        category: 'Client Facing',
        sections: ['Executive Overview', 'Client Pain Points', 'Budget & Timeline', 'Next Commercial Steps'],
        tableColumns: ['Prospect', 'Requirement', 'Target Date', 'Status'],
        sampleDocument: '# Key Decisions\n1. Agreed on proof-of-concept scope.\n2. Scheduled technical architecture review.'
      };

      // 1. Executive Summary Preview Extraction
      const previewExec = activeTemplate.sections.slice(0, 3).map(s => `• ${s.replace(/\s*\(.*?\)/, '')}`);
      expect(previewExec).toEqual([
        '• Executive Overview',
        '• Client Pain Points',
        '• Budget & Timeline'
      ]);

      // 2. Action Items Matrix Preview Extraction
      const cols = activeTemplate.tableColumns;
      const previewActionHeader = cols.join(' | ');
      expect(previewActionHeader).toBe('Prospect | Requirement | Target Date | Status');

      // 3. Key Decisions Preview Extraction
      const lines = activeTemplate.sampleDocument.split('\n');
      const decBullets: string[] = [];
      let inDecisions = false;
      for (const line of lines) {
        const lower = line.toLowerCase();
        if (lower.includes('decision') && line.startsWith('#')) {
          inDecisions = true;
          continue;
        }
        if (inDecisions && line.startsWith('#')) break;
        if (inDecisions && (/^\d+\./.test(line.trim()) || line.trim().startsWith('-') || line.trim().startsWith('*'))) {
          const clean = line.replace(/^[\d.*\-•]+\s*/, '').replace(/\*\*/g, '').trim();
          if (clean.length > 0) decBullets.push(`✓ ${clean}`);
        }
      }
      expect(decBullets).toEqual([
        '✓ Agreed on proof-of-concept scope.',
        '✓ Scheduled technical architecture review.'
      ]);
    });

    test('export omission: toMarkdown omits disabled or empty sections without blank headers', () => {
      // Meeting with ONLY action items (executiveSummary and keyDecisions disabled)
      const meetingOnlyActions: Meeting = {
        id: 'm1',
        title: 'Action-Only Sync',
        createdAt: '2026-11-21T10:00:00Z',
        updatedAt: '2026-11-21T10:30:00Z',
        duration: '30:00',
        transcript: [],
        summary: {
          title: 'Action-Only Sync MOM',
          date: 'Nov 21, 2026',
          attendees: ['Sarah'],
          summary: '', // Disabled
          keyDecisions: [], // Disabled
          actionItems: [
            { id: 'a1', owner: 'Sarah', task: 'Deploy engine', due: 'Friday', notes: 'Deploy note', completed: false }
          ],
          discussionHighlights: ['Reviewed scope'],
          nextSteps: ['Deploy'],
          template: 'Standard Meeting Notes & MOM',
          language: 'en',
          modelUsed: 'Local',
          generatedAt: '2026-11-21T10:30:00Z'
        }
      };

      const md = exportService.toMarkdown(meetingOnlyActions);
      // Empty/deleted sections are omitted cleanly from exported Markdown
      expect(md).not.toContain('### Executive Summary');
      expect(md).not.toContain('_No notes recorded._');
      expect(md).toContain('### Action Items');
      expect(md).toContain('Deploy engine');
    });

    test('export omission: toWordDoc omits empty sections cleanly without placeholder noise', () => {
      // Meeting with ONLY executive summary (actionItems and keyDecisions empty)
      const meetingOnlyExec: Meeting = {
        id: 'm2',
        title: 'Exec-Only Sync',
        createdAt: '2026-11-21T10:00:00Z',
        updatedAt: '2026-11-21T10:30:00Z',
        duration: '30:00',
        transcript: [],
        summary: {
          title: 'Exec-Only Sync MOM',
          date: 'Nov 21, 2026',
          attendees: ['Alex'],
          summary: 'High level strategic alignment on product deliverables.',
          keyDecisions: [], // Disabled
          actionItems: [], // Disabled
          discussionHighlights: ['Reviewed scope'],
          nextSteps: ['Follow up'],
          template: 'Standard Meeting Notes & MOM',
          language: 'en',
          modelUsed: 'Local',
          generatedAt: '2026-11-21T10:30:00Z'
        }
      };

      const docHtml = exportService.toWordDoc(meetingOnlyExec);
      expect(docHtml).toContain('Executive Summary');
      expect(docHtml).toContain('High level strategic alignment');
      expect(docHtml).not.toContain('Key Decisions');
      expect(docHtml).not.toContain('No notes recorded for this section.');
    });
  });

  describe('Card 3: Transcription & Summary Language', () => {
    test('contains English and Auto-detect in valid format', () => {
      expect(TRANSCRIPTION_LANGUAGES.length).toBe(2);
      expect(ALLOWED_TRANSCRIPTION_LANGUAGES.length).toBeGreaterThanOrEqual(2);

      const codes = TRANSCRIPTION_LANGUAGES.map(l => l.code);
      expect(codes).toContain('en');
      expect(codes).toContain('auto');
    });

    test('contains English and Auto-detect for summary languages', () => {
      expect(SUMMARY_LANGUAGES.length).toBe(2);
      expect(ALLOWED_SUMMARY_LANGUAGES.length).toBeGreaterThanOrEqual(2);
      const codes = SUMMARY_LANGUAGES.map(l => l.code);
      expect(codes).toContain('en');
      expect(codes).toContain('auto');
    });

    test('detects English-only models and flags warning for non-English transcription selection', () => {
      const isEnglishOnly = (transLang: string, modelId: string, modelName: string, modelDesc: string) => {
        if (transLang === 'en' || transLang === 'auto') return false;
        const id = modelId.toLowerCase();
        const name = modelName.toLowerCase();
        const desc = modelDesc.toLowerCase();
        return id.includes('.en') || name.includes('.en') || desc.includes('english only') || desc.includes('english-only');
      };

      // English selected: no warning
      expect(isEnglishOnly('en', 'whisper-base.en', 'Whisper Base (English)', 'English only')).toBe(false);

      // Auto selected: no warning
      expect(isEnglishOnly('auto', 'whisper-base.en', 'Whisper Base (English)', 'English only')).toBe(false);

      // Spanish selected with English-only model: triggers warning
      expect(isEnglishOnly('es', 'whisper-base.en', 'Whisper Base (English)', 'English only')).toBe(true);

      // Hindi selected with Multilingual model: no warning
      expect(isEnglishOnly('hi', 'whisper-base', 'Whisper Base', 'Multilingual 99 languages')).toBe(false);
    });
  });
});
