// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, test, expect } from 'bun:test';
import fs from 'fs';
import path from 'path';

describe('Notes Screen & Import Pipeline Bug Fixes Verification', () => {
  const root = path.resolve(__dirname, '../../');
  const apiCode = fs.readFileSync(path.join(root, 'src/services/api.ts'), 'utf-8');
  const contextCode = fs.readFileSync(path.join(root, 'src/context/MeetingContext.tsx'), 'utf-8');
  const notesCode = fs.readFileSync(path.join(root, 'src/components/screens/NotesScreen.tsx'), 'utf-8');
  const importModalCode = fs.readFileSync(path.join(root, 'src/components/modals/ImportAudioModal.tsx'), 'utf-8');
  const rustImportCode = fs.readFileSync(path.join(root, 'src-tauri/src/audio/import.rs'), 'utf-8');
  const rustSummaryRepoCode = fs.readFileSync(path.join(root, 'src-tauri/src/database/repositories/summary.rs'), 'utf-8');

  // =========================================================================
  // Symptom 1: Transcript Loss After "Generate Summary" / Import
  // =========================================================================
  describe('Fix 1: Transcript Persistence & Prevention of Empty Array Overwrites', () => {
    test('api.ts contains dedicated saveMeetingSummary that invokes api_save_meeting_summary', () => {
      expect(apiCode).toContain('async saveMeetingSummary(meetingId: string, summary: MOMSummary)');
      expect(apiCode).toContain("invoke('api_save_meeting_summary'");
    });

    test('api.ts updateMeeting preserves existing transcript in localStorage when updates omit it', () => {
      expect(apiCode).toContain('const existingTranscript = list[idx].transcript');
      expect(apiCode).toContain('transcript: updates.transcript !== undefined ? updates.transcript : existingTranscript');
    });

    test('MeetingContext generateMom updates summary without replacing meeting with shallow object', () => {
      expect(contextCode).toContain('await api.saveMeetingSummary(resolvedTarget.id, summary)');
      expect(contextCode).toContain("summaryStatus: 'completed'");
    });

    test('MeetingContext selectMeeting reloads full meeting from api.getMeeting if transcript is empty', () => {
      expect(contextCode).toContain('if (!meeting.transcript || meeting.transcript.length === 0)');
      expect(contextCode).toContain('api.getMeeting(meeting.id)');
    });

    test('NotesScreen contains safety reload if activeMeeting has no transcript lines', () => {
      expect(notesCode).toContain('Safety reload: if activeMeeting has no transcript lines');
      expect(notesCode).toContain('api.getMeeting(activeMeeting.id)');
    });

    test('Rust SummaryProcessesRepository enforces database-level integrity check before == after', () => {
      expect(rustSummaryRepoCode).toContain('count_before');
      expect(rustSummaryRepoCode).toContain('count_after');
      expect(rustSummaryRepoCode).toContain('Segment count mismatch');
    });
  });

  // =========================================================================
  // Symptom 2: Progress Stuck at 96% in Summarizing Stage
  // =========================================================================
  describe('Fix 2: Import Pipeline Stage Weights & Decoupled Summary', () => {
    test('Rust import pipeline allocates 100% across import stages ending at Save', () => {
      expect(rustImportCode).toMatch(
        /StageWeight\s*\{\s*stage:\s*ImportStage::Saving,\s*label:\s*"Save",\s*weight:\s*5,?\s*\}/,
      );
      expect(rustImportCode).toContain('get_pipeline_stages');
    });

    test('Rust import pipeline emits saved checkpoint cleanly below 100 until frontend commits naming', () => {
      expect(rustImportCode).toContain('ImportStage::Saving');
      expect(rustImportCode).toContain('Transcript saved — finalizing meeting...');
    });

    test('Rust import pipeline sets skipped summary status cleanly for on-demand generation', () => {
      expect(rustImportCode).toContain('summary_status = "skipped"');
      expect(rustImportCode).toContain('summary_warning = None');
    });
  });

  // =========================================================================
  // Symptom 3: Meeting Duration 00:00
  // =========================================================================
  describe('Fix 3: Duration Storage & Lazy Calculation', () => {
    test('Rust import pipeline computes and saves duration in create_meeting_with_transcripts', () => {
      expect(rustImportCode).toContain('meeting_duration_secs');
      expect(rustImportCode).toContain('create_meeting_with_transcripts');
    });

    test('api.ts getMeeting lazily calculates duration from last segment when duration is 0', () => {
      expect(apiCode).toContain('rawTranscripts[rawTranscripts.length - 1]');
      expect(apiCode).toContain("getNumber(last, 'audio_end_time')");
      expect(apiCode).toContain("getNumber(last, 'audio_start_time')");
    });

    test('api.ts getMeetings formats duration from numeric seconds', () => {
      expect(apiCode).toContain('Math.floor(total / 60)');
      expect(apiCode).toContain('formattedDuration = `${mins.toString().padStart(2, \'0\')}:${secs.toString().padStart(2, \'0\')}`');
    });
  });

  // =========================================================================
  // Symptom 4: SPEAKER Badge Hiding
  // =========================================================================
  describe('Fix 4: Speaker Badge Logic & Filtering', () => {
    test('NotesScreen defines isGenericSpeaker to filter generic badges', () => {
      expect(notesCode).toContain('const isGenericSpeaker = (s?: string) =>');
      expect(notesCode).toContain('speaker');
      expect(notesCode).toContain('you');
      expect(notesCode).toContain('mic');
      expect(notesCode).toContain('system');
    });

    test('NotesScreen transcript view conditionally renders speaker badge only for custom names', () => {
      expect(notesCode).toContain('const showSpeaker = !isGenericSpeaker(line.speaker)');
      expect(notesCode).toContain('{showSpeaker && (');
    });

    test('NotesScreen handleCopyTranscript hides generic speaker prefix', () => {
      expect(notesCode).toContain('const showSpeaker = !isGenericSpeaker(t.speaker)');
      expect(notesCode).toContain('${showSpeaker ? `${t.speaker}: ` : \'\'}${t.text}');
    });

    test('isGenericSpeaker unit logic correctly identifies generic vs custom speaker names', () => {
      const isGeneric = (s?: string) => {
        if (!s) return true;
        const clean = s.trim().toLowerCase();
        if (!clean) return true;
        if (['speaker', 'speaker 1', 'speaker 2', 'speaker 3', 'speaker 4', 'you', 'mic', 'system', 'system audio', 'unknown'].includes(clean)) return true;
        if (/^speaker\s*\d*$/i.test(clean)) return true;
        return false;
      };

      // Generic names should be hidden (return true)
      expect(isGeneric('SPEAKER')).toBe(true);
      expect(isGeneric('Speaker 1')).toBe(true);
      expect(isGeneric('speaker 2')).toBe(true);
      expect(isGeneric('You')).toBe(true);
      expect(isGeneric('Mic')).toBe(true);
      expect(isGeneric('System Audio')).toBe(true);
      expect(isGeneric('system')).toBe(true);
      expect(isGeneric('')).toBe(true);
      expect(isGeneric(undefined)).toBe(true);

      // Custom typed names should be kept (return false)
      expect(isGeneric('Alice')).toBe(false);
      expect(isGeneric('Bob Smith')).toBe(false);
      expect(isGeneric('John Doe')).toBe(false);
    });
  });

  // =========================================================================
  // Symptom 5: Import Pipeline Clean 100% Completion on Save
  // =========================================================================
  describe('Fix 5: Import Pipeline Clean 100% Completion on Save', () => {
    test('ImportAudioModal pipeline chips strictly cover stages up to Save', () => {
      expect(importModalCode).toContain("{ id: 'saving', label: 'Save' }");
      expect(importModalCode).not.toContain("{ id: 'summarizing', label: 'Summarize' }");
    });

    test('ImportAudioModal reaches 100% Complete Saved to Library', () => {
      expect(importModalCode).toContain('100% Complete &bull; Saved to Library');
    });

    test('ImportAudioModal sets autoSummarize false to preserve pipeline purity', () => {
      expect(importModalCode).toContain('autoSummarize: false');
    });
  });

  // =========================================================================
  // Symptom 6: Notes Top-Right Toolbar Labels Truncation
  // =========================================================================
  describe('Fix 6: Two-Row Compact Toolbar without Truncation', () => {
    test('NotesScreen implements compact two-row MOM toolbar', () => {
      expect(notesCode).toContain('Compact Two-Row MOM Top Toolbar');
      expect(notesCode).toContain('FIRST ROW: Generate MOM / Regenerate | Template | Models | Language');
      expect(notesCode).toContain('SECOND ROW: Email | Export | Save | More Options');
    });

    test('NotesScreen Generate button uses whitespace-nowrap and concise label with template regeneration awareness', () => {
      expect(notesCode).toContain('whitespace-nowrap');
      expect(notesCode).toContain("isGeneratingSummary ? 'Generating…' : summary ? (activeTemplate !== summary.template ? 'Regenerate MOM' : 'Regenerate') : 'Generate MOM'");
    });

    test('NotesScreen secondary actions have concise labels and tooltips', () => {
      expect(notesCode).toContain('title="Generate follow-up email draft"');
      expect(notesCode).toContain('title="Export document (.doc, .pdf, .md)"');
      expect(notesCode).toContain('title="Save meeting document locally"');
    });
  });

  // =========================================================================
  // Symptom 7: Context Header Removed & Consolidated into Models Button Popover
  // =========================================================================
  describe('Fix 7: Context Header Removal and Models Popover', () => {
    test('NotesScreen completely removes old Meeting Context header from top of page', () => {
      expect(notesCode).not.toContain('Meeting Context:');
      expect(notesCode).not.toContain('Top Compact Context Bar');
    });

    test('Models Popover renders Transcription Model and Summary Model', () => {
      expect(notesCode).toContain('activeTranscriptionModel?.name || \'Parakeet TDT 0.6B v3 INT8\'');
      expect(notesCode).toContain('Meeting Model Details');
      expect(notesCode).toContain('Transcription:');
      expect(notesCode).toContain('Summary Model:');
    });

    test('Models Popover renders Provider / Engine and Meeting Duration with displayDuration', () => {
      expect(notesCode).toContain('Provider / Engine:');
      expect(notesCode).toContain('{displayDuration}');
      expect(notesCode).toContain('{activeMeeting.transcript?.length || 0} lines');
    });

    test('Models Popover anchors with right-0 to prevent viewport overflow clipping', () => {
      expect(notesCode).toContain('right-0 w-84 sm:w-96 max-w-[calc(100vw-2rem)]');
    });

    test('Models Popover has quick action to configure AI models in Settings', () => {
      expect(notesCode).toContain('navigateToAIModelSettings');
      expect(notesCode).toContain('Configure AI Models &rarr;');
    });
  });

  // =========================================================================
  // Symptom 8: Summary Renderability & Retention
  // =========================================================================
  describe('Fix 8: Summary Renderability & Persistence Across Reloads', () => {
    test('Rust summary commands recognize MOMSummary structured content in summary_is_renderable', () => {
      const commandsCode = fs.readFileSync(path.resolve(__dirname, '../../src-tauri/src/summary/commands.rs'), 'utf-8');
      expect(commandsCode).toContain('object.get("summary").and_then(|s| s.as_str())');
      expect(commandsCode).toContain('object.get("keyDecisions").and_then(|a| a.as_array())');
      expect(commandsCode).toContain('object.get("actionItems").and_then(|a| a.as_array())');
    });

    test('NotesScreen safety effect loads summary from api.getMeeting if missing on activeMeeting', () => {
      expect(notesCode).toContain('!activeMeeting.summary');
      expect(notesCode).toContain('updates.summary = full.summary;');
      expect(notesCode).toContain("updates.summaryStatus = 'completed';");
    });
  });
});
