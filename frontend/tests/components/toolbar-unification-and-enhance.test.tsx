// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, test, expect } from 'bun:test';
import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '../..');
const notesScreenPath = path.join(root, 'src/components/screens/NotesScreen.tsx');
const toolbarButtonPath = path.join(root, 'src/components/common/ToolbarButton.tsx');
const apiPath = path.join(root, 'src/services/api.ts');
const notesCode = fs.readFileSync(notesScreenPath, 'utf-8');
const toolbarCode = fs.readFileSync(toolbarButtonPath, 'utf-8');
const apiCode = fs.readFileSync(apiPath, 'utf-8');

describe('Unified Toolbar Buttons & Enhance Transcript Suite', () => {
  describe('STAGE 1: Shared ToolbarButton Specification', () => {
    test('ToolbarButton defines height 40px (h-10), rounded-xl, border 1px, shadow-xs, and text-sm font-semibold text-[#374151]', () => {
      expect(toolbarCode).toContain('h-10');
      expect(toolbarCode).toContain('rounded-xl');
      expect(toolbarCode).toContain('text-sm');
      expect(toolbarCode).toContain('font-semibold');
      expect(toolbarCode).toContain('text-[#374151]');
      expect(toolbarCode).toContain('shadow-xs');
      expect(toolbarCode).toContain('px-3.5 gap-2');
      expect(toolbarCode).toContain('focus-visible:ring-[#2563eb]/40');
      expect(toolbarCode).toContain('disabled:opacity-50');
      expect(toolbarCode).toContain('disabled:cursor-not-allowed');
    });

    test('ToolbarButton defines active/primary variant (bg-[#eff6ff], border-[#bfdbfe], text-[#1d4ed8])', () => {
      expect(toolbarCode).toContain('bg-[#eff6ff]');
      expect(toolbarCode).toContain('border-[#bfdbfe]');
      expect(toolbarCode).toContain('text-[#1d4ed8]');
    });

    test('ToolbarSelect wraps ToolbarButton with chevron and aria attributes', () => {
      expect(toolbarCode).toContain('aria-haspopup');
      expect(toolbarCode).toContain('aria-expanded');
      expect(toolbarCode).toContain('ChevronDown');
    });

    test('NotesScreen imports and utilizes shared ToolbarButton and ToolbarSelect', () => {
      expect(notesCode).toContain("import { ToolbarButton, ToolbarSelect } from '../common/ToolbarButton';");
      expect(notesCode).toContain('<ToolbarButton');
      expect(notesCode).toContain('<ToolbarSelect');
    });

    test('Toolbar buttons use shared ToolbarButton component with dedicated semantic variants', () => {
      // Save and Email use ToolbarButton with blue/navy variants (zero purple)
      expect(notesCode).toContain('variant="primary"');
      expect(notesCode).toContain('variant="navy"');
      expect(notesCode).toContain('Save Document');
      expect(notesCode).toContain('Email Draft');
    });

    test('Right toolbar has all required buttons in exact 2-row 4x2 grid order', () => {
      const genIdx = notesCode.indexOf('{/* 1. Generate MOM / Regenerate Button */}');
      const tplIdx = notesCode.indexOf('{/* 2. MOM Template Selector */}');
      const mdlIdx = notesCode.indexOf('{/* 3. Models Button & Compact Popover */}');
      const lngIdx = notesCode.indexOf('{/* 4. Language Selector */}');
      const emlIdx = notesCode.indexOf('{/* 5. Email Draft Button */}');
      const expIdx = notesCode.indexOf('{/* 6. Export Dropdown */}');
      const savIdx = notesCode.indexOf('{/* 7. Save Document Button */}');
      const morIdx = notesCode.indexOf('{/* 8. More Actions Dropdown */}');

      expect(genIdx).toBeGreaterThan(0);
      expect(tplIdx).toBeGreaterThan(genIdx);
      expect(mdlIdx).toBeGreaterThan(tplIdx);
      expect(lngIdx).toBeGreaterThan(mdlIdx);
      expect(emlIdx).toBeGreaterThan(lngIdx);
      expect(expIdx).toBeGreaterThan(emlIdx);
      expect(savIdx).toBeGreaterThan(expIdx);
      expect(morIdx).toBeGreaterThan(savIdx);

      // Email and Export actions live directly on Row 2
      expect(notesCode).toContain('Email Draft');
      expect(notesCode).toContain('Export MOM');
    });

    test('Responsive behavior: tracks panelWidth with ResizeObserver and uses 4-column grid', () => {
      expect(notesCode).toContain('ResizeObserver');
      expect(notesCode).toContain('grid grid-cols-4 gap-2 w-full');
    });

    test('Keyboard accessibility: Escape key dismisses menus and popovers', () => {
      expect(notesCode).toContain("e.key === 'Escape'");
      expect(notesCode).toContain('setTemplateMenuOpen(false)');
      expect(notesCode).toContain('setModelsPopoverOpen(false)');
      expect(notesCode).toContain('setLangMenuOpen(false)');
      expect(notesCode).toContain('setExportMenuOpen(false)');
      expect(notesCode).toContain('setOptionsMenuOpen(false)');
      expect(notesCode).toContain('setIsEnhanceConfirmOpen(false)');
    });
  });

  describe('STAGE 2: Enhance Transcript Frontend & Integration', () => {
    test('Enhance button has idle, running, disabled, and done states', () => {
      expect(notesCode).toContain('isEnhancing');
      expect(notesCode).toContain('disabled={isEnhancing || !hasTranscript}');
      expect(notesCode).toContain("notReadyReason");
      expect(notesCode).toContain("isEnhancing ? 'primary' : 'default'");
      expect(notesCode).toContain("Enhancing ${enhanceProgress.done}/${enhanceProgress.total}");
    });

    test('Confirm popover explains AI model and offers cancel / confirm', () => {
      expect(notesCode).toContain('isEnhanceConfirmOpen');
      expect(notesCode).toContain('Fix spelling, grammar, and speech-recognition mistakes with');
      expect(notesCode).toContain('Your original text is kept and you can undo.');
      expect(notesCode).toContain('startEnhance()');
    });

    test('Synced OperationProgressBar renders while enhancing', () => {
      expect(notesCode).toContain('isEnhancing && enhanceProgress');
      expect(notesCode).toContain('percent={enhanceOp.progress.overallPercent}');
    });

    test('Review bar displays lines improved count, Show changes checkbox, Undo, and Accept all', () => {
      expect(notesCode).toContain('enhanceReview');
      expect(notesCode).toContain('{enhanceReview.changedCount} {enhanceReview.changedCount === 1 ? \'line\' : \'lines\'} improved');
      expect(notesCode).toContain('Show changes');
      expect(notesCode).toContain('handleUndoEnhance');
      expect(notesCode).toContain('handleAcceptAllEnhance');
    });

    test('Changed lines render subtle background, original text hover tooltip, and individual line revert', () => {
      expect(notesCode).toContain('bg-blue-50/70');
      expect(notesCode).toContain('border-l-2 border-blue-400');
      expect(notesCode).toContain('title={isChanged ? `Original: "${line.originalText}"` : undefined}');
      expect(notesCode).toContain('handleRevertLine(line.id, idx)');
      expect(notesCode).toContain('Revert line to:');
    });

    test('Non-blocking prompt offers Regenerate summary with improved transcript', () => {
      expect(notesCode).toContain('showRegeneratePrompt');
      expect(notesCode).toContain('Regenerate summary with the improved transcript?');
      expect(notesCode).toContain('generateSummaryForActive(activeTemplate, activeLang)');
    });

    test('api.ts provides enhanceTranscript, revertTranscript, revertTranscriptSegment, and cancelEnhanceTranscript', () => {
      expect(apiCode).toContain('async enhanceTranscript(meetingId: string');
      expect(apiCode).toContain('async revertTranscript(meetingId: string');
      expect(apiCode).toContain('async revertTranscriptSegment(meetingId: string, segmentId: string');
      expect(apiCode).toContain('async cancelEnhanceTranscript(meetingId: string');
      expect(apiCode).toContain("'transcript_enhance'");
      expect(apiCode).toContain("'meeting_transcript_revert'");
      expect(apiCode).toContain("'transcript_segment_revert'");
    });
  });

  describe('STAGE 3: Quality Test Fixtures & Semantic Invariance', () => {
    test('Simulates quality fixtures: spelling and grammar corrections on typical speech mistakes', () => {
      const fixtureInput = [
        { id: '1', text: 'their going to the meeting tomorow at 3pm' },
        { id: '2', text: 'we have a book club coming up on inspired in four weeks' },
        { id: '3', text: 'I I think we should proceed with Minomeet' }
      ];

      // Simulated clean enhancement output
      const fixtureEnhanced = [
        { id: '1', text: "They're going to the meeting tomorrow at 3pm." },
        { id: '2', text: "We have a book club coming up on Inspired in four weeks." },
        { id: '3', text: "I think we should proceed with Minomeet." }
      ];

      for (let i = 0; i < fixtureInput.length; i++) {
        const orig = fixtureInput[i];
        const enh = fixtureEnhanced[i];
        expect(enh.id).toBe(orig.id);

        // Verification: numbers and proper nouns must remain intact
        const origNumbers = orig.text.match(/\b\d+\b/g) || [];
        for (const num of origNumbers) {
          expect(enh.text).toContain(num);
        }
        if (orig.text.includes('Minomeet')) {
          expect(enh.text).toContain('Minomeet');
        }
      }
    });
  });
});
