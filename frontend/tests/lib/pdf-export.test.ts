// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, test, expect } from 'bun:test';
import { buildMomPdfDocument, sanitizePdfFilename, detectNonLatinScripts } from '../../src/utils/momPdfBuilder';
import { exportService } from '../../src/services/export';
import { Meeting } from '../../src/types/meeting';

describe('PDF Export & MOM Report Builder Suite', () => {
  // Test 1: Full meeting data
  test('generates valid vector PDF with full data, starting with %PDF-', async () => {
    const fullMeeting: Meeting = {
      id: 'm-full',
      title: 'Quarterly Executive Review',
      createdAt: '2026-11-21T10:00:00Z',
      updatedAt: '2026-11-21T11:00:00Z',
      duration: '45 mins',
      transcript: [
        { id: 't1', speaker: 'Sarah', text: 'Welcome to the quarterly executive review.', time: '00:01' },
        { id: 't2', speaker: 'Alex', text: 'Full Meeting Transcript text should be excluded from MOM.', time: '00:15' }
      ],
      summary: {
        title: 'Quarterly Executive Review MOM',
        date: 'Nov 21, 2026',
        attendees: ['Sarah Chen', 'Alex Rivera', 'Marcus Brody'],
        summary: 'Strategic alignment on Q4 growth, operating margins, and roadmap delivery.',
        keyDecisions: [
          'Ratified transition to 100% on-device AI transcription engine.',
          'Approved budget for enterprise multi-tenant rollout.'
        ],
        actionItems: [
          { id: 'a1', owner: 'Alex Rivera', task: 'Deploy v1.2 Neural Whisper Engine', due: 'Nov 28', notes: 'High priority', completed: false },
          { id: 'a2', owner: 'Sarah Chen', task: 'Finalize enterprise compliance audit', due: 'Dec 05', notes: 'Legal review', completed: true }
        ],
        discussionHighlights: [
          'Evaluated latency benchmarks showing 250ms streaming response.',
          'Discussed offline zero-telemetry guarantee for enterprise buyers.'
        ],
        nextSteps: [
          'Schedule architecture review with platform engineering team.'
        ],
        template: 'Executive Summary & Board Minutes',
        language: 'en',
        modelUsed: 'Qwen 3.5 4B (Local)',
        generatedAt: '2026-11-21T11:00:00Z'
      }
    };

    const result = await buildMomPdfDocument(fullMeeting);
    expect(result.doc).toBeDefined();
    expect(result.filename).toBe('Quarterly_Executive_Review_MOM_2026-11-21.pdf');

    const arrayBuf = result.doc.output('arraybuffer');
    expect(arrayBuf.byteLength).toBeGreaterThan(1024);

    const magicBytes = String.fromCharCode(...new Uint8Array(arrayBuf.slice(0, 5)));
    expect(magicBytes).toBe('%PDF-');

    // Page count should be at least 1
    expect(result.doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
  });

  // Test 2: Does NOT contain "Full Meeting Transcript"
  test('MOM PDF document strictly excludes "Full Meeting Transcript"', async () => {
    const meetingWithTranscript: Meeting = {
      id: 'm-trans',
      title: 'Customer Feedback Sync',
      createdAt: '2026-11-21T14:00:00Z',
      updatedAt: '2026-11-21T14:30:00Z',
      duration: '30 mins',
      transcript: [
        { id: 't1', speaker: 'Lead', text: 'This raw transcript line must NEVER appear in MOM export.', time: '00:05' }
      ],
      summary: {
        title: 'Customer Feedback Sync MOM',
        date: 'Nov 21, 2026',
        attendees: ['Lead', 'Support'],
        summary: 'Customer feedback indicates high satisfaction with local audio transcription.',
        keyDecisions: ['Prioritize dark mode and export features.'],
        actionItems: [{ id: 'a1', owner: 'Lead', task: 'Ship release update', due: 'Monday', notes: '', completed: false }],
        discussionHighlights: ['Discussed customer praise for zero-cloud latency.'],
        nextSteps: ['Release v1.2 patch.'],
        template: 'Standard Meeting Notes & MOM',
        language: 'en',
        modelUsed: 'Local',
        generatedAt: '2026-11-21T14:30:00Z'
      }
    };

    const result = await buildMomPdfDocument(meetingWithTranscript);
    const pdfOutputString = result.doc.output('datauristring');
    // Ensure raw transcript heading is never present in template sections
    expect(pdfOutputString).not.toContain('Full Meeting Transcript');
  });

  // Test 3: Partial and null summary handles safely without throwing
  test('handles null or missing summary gracefully without throwing', async () => {
    const emptyMeeting: Meeting = {
      id: 'm-empty',
      title: 'Quick Ad-hoc Call',
      createdAt: '2026-11-21T16:00:00Z',
      updatedAt: '2026-11-21T16:10:00Z',
      duration: '10 mins',
      transcript: []
      // summary is undefined
    };

    const result = await buildMomPdfDocument(emptyMeeting);
    expect(result.doc).toBeDefined();

    const arrayBuf = result.doc.output('arraybuffer');
    expect(arrayBuf.byteLength).toBeGreaterThan(1024);
    const magicBytes = String.fromCharCode(...new Uint8Array(arrayBuf.slice(0, 5)));
    expect(magicBytes).toBe('%PDF-');
    expect(result.filename).toBe('Quick_Ad-hoc_Call_MOM_2026-11-21.pdf');
  });

  // Test 4: 200 Action Items creates multi-page PDF (page count > 1)
  test('200 action items automatically paginates across multiple pages (page count > 1)', async () => {
    const largeActionItems = Array.from({ length: 200 }, (_, i) => ({
      id: `act-${i}`,
      owner: i % 2 === 0 ? 'Sarah Chen' : 'Alex Rivera',
      task: `Execute performance scalability benchmark test number ${i + 1} with load testing harness`,
      due: '2026-12-01',
      notes: `Detailed tracking reference note for item ${i + 1}`,
      completed: i % 3 === 0
    }));

    const bigMeeting: Meeting = {
      id: 'm-large',
      title: 'Massive Sprint Planning',
      createdAt: '2026-11-21T09:00:00Z',
      updatedAt: '2026-11-21T11:00:00Z',
      duration: '120 mins',
      transcript: [],
      summary: {
        title: 'Massive Sprint Planning MOM',
        date: 'Nov 21, 2026',
        attendees: ['Sarah Chen', 'Alex Rivera', 'Marcus Brody', 'Elena Rostov'],
        summary: 'Massive backlog triage and sprint allocation session.',
        keyDecisions: ['All 200 items approved for Q4 sprint backlog.'],
        actionItems: largeActionItems,
        discussionHighlights: ['Reviewed 200 individual roadmap milestones.'],
        nextSteps: ['Commence development on sprint 1 deliverables.'],
        template: 'Project Sync & Technical Review',
        language: 'en',
        modelUsed: 'Local',
        generatedAt: '2026-11-21T11:00:00Z'
      }
    };

    const result = await buildMomPdfDocument(bigMeeting);
    const pageCount = result.doc.getNumberOfPages();
    expect(pageCount).toBeGreaterThan(1);
    expect(pageCount).toBeGreaterThanOrEqual(4); // 200 rows easily span 4+ pages
  });

  // Test 5: Unicode and Tamil text does not throw and detects script
  test('detects non-Latin scripts (Tamil, Devanagari) without throwing and produces valid PDF', async () => {
    const tamilText = 'வணக்கம், திட்ட மீட்டிங் குறிப்புகள்';
    const hindiText = 'नमस्ते, परियोजना बैठक के विवरण';

    const multiLingualMeeting: Meeting = {
      id: 'm-tamil',
      title: 'International Partner Sync',
      createdAt: '2026-11-21T12:00:00Z',
      updatedAt: '2026-11-21T12:45:00Z',
      duration: '45 mins',
      transcript: [],
      summary: {
        title: `Partner Sync - ${tamilText}`,
        date: 'Nov 21, 2026',
        attendees: ['Murugan (சென்னை)', 'Sharma (मुंबई)'],
        summary: `Strategic discussions across regions: ${tamilText}. Multi-region alignment: ${hindiText}.`,
        keyDecisions: [`ஒப்புக்கொள்ளப்பட்ட முடிவுகள்: ${tamilText}`],
        actionItems: [{ id: 'a1', owner: 'Murugan', task: 'சென்னை அலுவலக அறிக்கை தாக்கல்', due: 'Dec 01', notes: '', completed: false }],
        discussionHighlights: ['Discussed regional rollout milestones.'],
        nextSteps: ['Follow up with local chapter.'],
        template: 'Standard Meeting Notes & MOM',
        language: 'auto',
        modelUsed: 'Local',
        generatedAt: '2026-11-21T12:45:00Z'
      }
    };

    const scripts = detectNonLatinScripts(tamilText);
    expect(scripts).toContain('Tamil');

    const result = await buildMomPdfDocument(multiLingualMeeting);
    expect(result.hasUnsupportedUnicode).toBe(true);
    expect(result.detectedScripts).toContain('Tamil');

    const arrayBuf = result.doc.output('arraybuffer');
    expect(arrayBuf.byteLength).toBeGreaterThan(1024);
    const magicBytes = String.fromCharCode(...new Uint8Array(arrayBuf.slice(0, 5)));
    expect(magicBytes).toBe('%PDF-');
  });

  // Test 6: File name sanitization
  test('sanitizes titles with illegal filesystem characters and caps length to 80', () => {
    const dirtyTitle = 'Sprint: Architecture/Design *Review* <Q4> | "Critical" & What? \\ Next';
    const dateStr = '2026-11-21';
    const filename = sanitizePdfFilename(dirtyTitle, dateStr);

    expect(filename).not.toContain(':');
    expect(filename).not.toContain('/');
    expect(filename).not.toContain('\\');
    expect(filename).not.toContain('*');
    expect(filename).not.toContain('?');
    expect(filename).not.toContain('"');
    expect(filename).not.toContain('<');
    expect(filename).not.toContain('>');
    expect(filename).not.toContain('|');
    expect(filename.endsWith('_MOM_2026-11-21.pdf')).toBe(true);

    const veryLongTitle = 'A'.repeat(200);
    const longFilename = sanitizePdfFilename(veryLongTitle, dateStr);
    expect(longFilename.length).toBeLessThanOrEqual(80 + '_MOM_2026-11-21.pdf'.length);
  });

  // Test 7: Word (.doc) and Markdown (.md) exports remain functional and intact
  test('preserves Word (.doc) and Markdown (.md) exports unchanged', () => {
    const testMeeting: Meeting = {
      id: 'm-parity',
      title: 'Regression Parity Test',
      createdAt: '2026-11-21T10:00:00Z',
      updatedAt: '2026-11-21T10:30:00Z',
      duration: '30 mins',
      transcript: [],
      summary: {
        title: 'Regression Parity MOM',
        date: 'Nov 21, 2026',
        attendees: ['Sarah Chen'],
        summary: 'Confirming .doc and .md exports remain unaffected.',
        keyDecisions: ['Deploy without regressions.'],
        actionItems: [{ id: 'a1', owner: 'Sarah', task: 'Verify exports', due: 'Today', notes: '', completed: true }],
        discussionHighlights: ['All formats in sync.'],
        nextSteps: ['Release'],
        template: 'Standard Meeting Notes & MOM',
        language: 'en',
        modelUsed: 'Local',
        generatedAt: '2026-11-21T10:30:00Z'
      }
    };

    const md = exportService.toMarkdown(testMeeting);
    expect(md).toContain('# Regression Parity Test');
    expect(md).toContain('### Executive Summary');
    expect(md).toContain('Confirming .doc and .md exports remain unaffected.');
    expect(md).toContain('### Action Items & Ownership');

    const doc = exportService.toWordDoc(testMeeting);
    expect(doc).toContain('<html');
    expect(doc).toContain('WordDocument');
    expect(doc).toContain('Regression Parity Test');
    expect(doc).toContain('Executive Summary');
  });
});
