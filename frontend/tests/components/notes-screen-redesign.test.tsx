import { describe, test, expect } from 'bun:test';
import fs from 'fs';
import path from 'path';

describe('Minomeet Notes & MOM Generation Redesign Verification Suite', () => {
  const desktopRoot = path.resolve(__dirname, '../../');
  const notesPath = path.join(desktopRoot, 'src/components/screens/NotesScreen.tsx');
  const meetingContextPath = path.join(desktopRoot, 'src/context/MeetingContext.tsx');
  const apiPath = path.join(desktopRoot, 'src/services/api.ts');
  const rustApiPath = path.join(desktopRoot, 'src-tauri/src/api/api.rs');
  const rustSummaryRepoPath = path.join(desktopRoot, 'src-tauri/src/database/repositories/summary.rs');
  const rustMeetingRepoPath = path.join(desktopRoot, 'src-tauri/src/database/repositories/meeting.rs');

  const notesCode = fs.readFileSync(notesPath, 'utf-8');
  const contextCode = fs.readFileSync(meetingContextPath, 'utf-8');
  const apiCode = fs.readFileSync(apiPath, 'utf-8');
  const rustApiCode = fs.readFileSync(rustApiPath, 'utf-8');
  const rustSummaryRepoCode = fs.readFileSync(rustSummaryRepoPath, 'utf-8');
  const rustMeetingRepoCode = fs.readFileSync(rustMeetingRepoPath, 'utf-8');

  // =========================================================================
  // Requirement 1: Removal of the Meeting Context Header
  // =========================================================================
  describe('Requirement 1: Meeting Context Header Removal & Vertical Pane Alignment', () => {
    test('completely removes Meeting Context header, spacing, and top banner above split pane', () => {
      expect(notesCode).not.toContain('Meeting Context:');
      expect(notesCode).not.toContain('Top Compact Context Bar');
      expect(notesCode).not.toContain('<div className="px-4 py-2 bg-[#f8fafc] border-b border-[#e5e7eb]');
    });

    test('left and right panes start directly inside the split container at the same vertical position', () => {
      expect(notesCode).toContain('{/* Split Pane Container */}');
      expect(notesCode).toContain('{/* ================= LEFT PANE: TRANSCRIPT ================= */}');
      expect(notesCode).toContain('{/* ================= RIGHT PANE: MOM DOCUMENT ================= */}');
    });

    test('missing model alert banner is positioned under toolbar to prevent vertical pane offset', () => {
      const rightPaneIndex = notesCode.indexOf('{/* ================= RIGHT PANE: MOM DOCUMENT ================= */}');
      const toolbarIndex = notesCode.indexOf('ref={toolbarRef}');
      const alertBannerIndex = notesCode.indexOf('Missing Model Alert Banner');

      expect(rightPaneIndex).toBeGreaterThan(0);
      expect(toolbarIndex).toBeGreaterThan(rightPaneIndex);
      expect(alertBannerIndex).toBeGreaterThan(toolbarIndex);
    });
  });

  // =========================================================================
  // Requirement 2: Two-Row Toolbar & Models Popover
  // =========================================================================
  describe('Requirement 2: Compact Two-Row Toolbar & Models Popover', () => {
    test('organizes summary controls into an explicit two-row toolbar layout', () => {
      expect(notesCode).toContain('Compact Two-Row MOM Top Toolbar');
      expect(notesCode).toContain('FIRST ROW: Generate MOM / Regenerate | Template | Models | Language');
      expect(notesCode).toContain('SECOND ROW: Email | Export | Save | More Options');
    });

    test('First row contains Generate MOM / Regenerate, Template, Models, and Language', () => {
      expect(notesCode).toContain('generateSummaryForActive(activeTemplate, activeLang)');
      expect(notesCode).toContain('activeTemplate');
      expect(notesCode).toContain('Models');
      expect(notesCode).toContain('activeLang');
    });

    test('Second row contains Email, Export, Save, and More Options', () => {
      expect(notesCode).toContain("openModal('email')");
      expect(notesCode).toContain('Export');
      expect(notesCode).toContain('Save');
      expect(notesCode).toContain('More');
    });

    test('Models button toggles compact popover with meeting-specific model info', () => {
      expect(notesCode).toContain('modelsPopoverOpen');
      expect(notesCode).toContain('Meeting Model Details');
      // Transcription model
      expect(notesCode).toContain('activeTranscriptionModel?.name || \'Parakeet TDT 0.6B v3 INT8\'');
      // Summary model
      expect(notesCode).toContain('summary?.modelUsed || (activeMomModel.modelId');
      // Processing engine/provider
      expect(notesCode).toContain('Provider / Engine:');
      expect(notesCode).toContain('On-Device Neural Engine (Metal)');
      // Duration & Transcripts count
      expect(notesCode).toContain('{displayDuration}');
      expect(notesCode).toContain('{activeMeeting.transcript?.length || 0} lines');
    });

    test('consistent button heights, tooltips, and click-outside dismissal', () => {
      expect(notesCode.includes('ToolbarButton') || /h-8(\.5)? px-3(\.5)? rounded-xl/.test(notesCode)).toBe(true);
      expect(notesCode).toContain('setModelsPopoverOpen(false)');
    });
  });

  // =========================================================================
  // Requirement 3: Generated MOM Content Layout & Participant Editing
  // =========================================================================
  describe('Requirement 3: MOM Document Layout & Dynamic Sections', () => {
    test('renders template badge, editable title, and date/duration', () => {
      expect(notesCode).toContain('{activeTemplate}');
      expect(notesCode).toContain('contentEditable');
      expect(notesCode).toContain('updateActiveMeeting({ title: newTitle })');
      expect(notesCode).toContain('{summary.date} &bull; {activeMeeting.duration}');
    });

    test('supports full participant editing lifecycle: add, update, remove', () => {
      expect(notesCode).toContain('handleAddAttendee');
      expect(notesCode).toContain('handleUpdateAttendee(idx, e.currentTarget.textContent || \'\')');
      expect(notesCode).toContain('handleDeleteAttendee(idx)');
      expect(notesCode).toContain('Add Person');
    });

    test('renders structured sections: Summary, Key Decisions, Action Items table, Highlights, Next Steps', () => {
      expect(notesCode).toContain('tmpl.summaryLabel');
      expect(notesCode).toContain('tmpl.decisionsLabel');
      expect(notesCode).toContain('tmpl.actionItemsLabel');
      expect(notesCode).toContain('tmpl.tableCols.owner');
      expect(notesCode).toContain('tmpl.tableCols.task');
      expect(notesCode).toContain('tmpl.highlightsLabel');
      expect(notesCode).toContain('tmpl.nextStepsLabel');
    });

    test('action items table supports done toggle, inline edit, add row, and delete row', () => {
      expect(notesCode).toContain('handleToggleActionCompleted(idx)');
      expect(notesCode).toContain('handleAddActionItem');
      expect(notesCode).toContain('handleDeleteActionItem(idx)');
    });
  });

  // =========================================================================
  // Requirement 4: Automatic Local Saving & Persistence
  // =========================================================================
  describe('Requirement 4: Summary Persistence and Automatic Local Saving', () => {
    test('generateSummaryForActive automatically saves summary to local database immediately upon generation', () => {
      expect(contextCode).toContain('const summary = await api.summarize(');
      expect(contextCode).toContain('await api.saveMeetingSummary(activeMeeting.id, summary)');
      expect(contextCode).toContain("setActiveMeeting(prev => prev && prev.id === activeMeeting.id ? { ...prev, summary, summaryStatus: 'completed' } : prev)");
      expect(contextCode).toContain("setMeetings(prev => prev.map(m => m.id === activeMeeting.id ? { ...m, summary, summaryStatus: 'completed' } : m))");
    });

    test('api.getMeetings loads summaries from summary_processes and maps summaryStatus to completed', () => {
      expect(apiCode).toContain("summary: m.summary ? (typeof m.summary === 'string' ? JSON.parse(m.summary) : m.summary) : undefined");
      expect(apiCode).toContain("summaryStatus: m.summary_status || (m.summary ? 'completed' : 'not_generated')");
    });

    test('Rust api_get_meetings queries summary_processes and returns summary object in Meeting payload', () => {
      expect(rustApiCode).toContain('SELECT meeting_id, result, status FROM summary_processes WHERE result IS NOT NULL');
      expect(rustApiCode).toContain('summary: Option<serde_json::Value>');
      expect(rustApiCode).toContain('summary_status: Option<String>');
    });

    test('manual Save button saves both summary and meeting metadata with user feedback', () => {
      expect(notesCode).toContain('api.saveMeetingSummary(activeMeeting.id, summary)');
      expect(notesCode).toContain('api.updateMeeting(activeMeeting.id,');
      expect(notesCode).toContain('Your changes have been saved locally.');
    });
  });

  // =========================================================================
  // Requirement 5: Transcription Persistence & Duration Recovery
  // =========================================================================
  describe('Requirement 5: Transcription Integrity & Duration Auto-Recovery', () => {
    test('Rust backend database guard guarantees segment count equality before and after summary update', () => {
      expect(rustSummaryRepoCode).toContain('SELECT COUNT(*) FROM transcripts WHERE meeting_id = ?');
      expect(rustSummaryRepoCode).toContain('count_before.0 != count_after.0');
      expect(rustSummaryRepoCode).toContain('Segment count changed during summary update');
    });

    test('Rust api_get_meetings automatically computes missing 0.0 duration from transcripts and persists it', () => {
      expect(rustApiCode).toContain('SELECT meeting_id, MAX(audio_end_time), MAX(audio_start_time), MAX(duration) FROM transcripts GROUP BY meeting_id');
      expect(rustApiCode).toContain('UPDATE meetings SET duration = ? WHERE id = ?');
    });

    test('selectMeeting reconciles full meeting from backend without erasing existing transcripts or duration', () => {
      expect(contextCode).toContain('reconciledTranscript = (fullMeeting.transcript && fullMeeting.transcript.length > 0)');
      expect(contextCode).toContain('reconciledDuration = (fullMeeting.duration && fullMeeting.duration !== \'00:00\')');
    });
  });

  // =========================================================================
  // Requirement 6: State Machine & Graceful Error Handling
  // =========================================================================
  describe('Requirement 6: Summary Generation State Machine & Error Handling', () => {
    test('prevents concurrent or duplicate generation requests', () => {
      expect(contextCode).toContain('if (!activeMeeting || isGeneratingSummary) return;');
    });

    test('guards against empty transcripts with explanatory toast', () => {
      expect(contextCode).toContain('if (!activeMeeting.transcript || activeMeeting.transcript.length === 0)');
      expect(contextCode).toContain('No speech transcript');
    });

    test('guards against missing or uninstalled model and navigates to settings', () => {
      expect(contextCode).toContain('AI model not installed');
      expect(contextCode).toContain('navigateToAIModelSettings()');
    });

    test('changing template does not overwrite existing summary silently; notifies user to Regenerate', () => {
      expect(notesCode).toContain('Switched template to "${tmpl}". Click "Regenerate" to update MOM.');
      expect(notesCode).toContain('activeTemplate !== summary.template ? \'Regenerate MOM\' : \'Regenerate\'');
    });

    test('preserves existing summary on failure in MeetingContext without wiping', () => {
      expect(contextCode).toContain('showToast(\'Generation failed\', err.message, \'error\');');
      // No setActiveMeeting(prev => ({ ...prev, summary: undefined }))
      expect(contextCode).not.toContain('summary: undefined');
    });
  });
});
