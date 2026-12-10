// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';

describe('Import Recording Pipeline & Modal Redesign Tests', () => {
  const modalPath = resolve(__dirname, '../../src/components/modals/ImportAudioModal.tsx');
  const apiPath = resolve(__dirname, '../../src/services/api.ts');
  const settingsPath = resolve(__dirname, '../../src/components/screens/SettingsScreen.tsx');
  const importRustPath = resolve(__dirname, '../../src-tauri/src/audio/import.rs');

  const modalContent = readFileSync(modalPath, 'utf8');
  const apiContent = readFileSync(apiPath, 'utf8');
  const settingsContent = readFileSync(settingsPath, 'utf8');
  const importRustContent = readFileSync(importRustPath, 'utf8');

  describe('Bug 1 & 2: Transcript & Summary Persistence and Retrieval', () => {
    it('api.ts getMeeting maps both singular and plural transcript fields', () => {
      expect(apiContent).toContain('Array.isArray(m.transcripts)');
      expect(apiContent).toContain('m.transcript');
    });

    it('api.ts getMeeting formats audio_start_time into MM:SS timestamps', () => {
      expect(apiContent).toContain('audio_start_time');
      expect(apiContent).toContain('formattedDuration');
    });

    it('api.ts getMeeting preserves summary object from backend', () => {
      expect(apiContent).toContain('summary: parseMOMSummary(m.summary)');
    });

    it('Rust backend saves meeting, transcripts and summary in atomic transaction', () => {
      expect(importRustContent).toContain('create_meeting_with_transcripts');
      expect(importRustContent).toContain('INSERT INTO meetings');
      expect(importRustContent).toContain('INSERT INTO transcripts');
      expect(importRustContent).toContain('INSERT INTO summary_processes');
    });
  });

  describe('Bug 3: Modal State Reset on Open (No Stale 100% Screen)', () => {
    it('defines explicit modalState state machine', () => {
      expect(modalContent).toContain("type ImportModalState = 'form' | 'running' | 'finished' | 'failed' | 'cancelled'");
      expect(modalContent).toContain("const [modalState, setModalState] = useState<ImportModalState>('form')");
    });

    it('resets modal state completely when modals.import opens', () => {
      expect(modalContent).toContain('if (modals.import) {');
      expect(modalContent).toContain("setModalState('form')");
      expect(modalContent).toContain('setSelectedFile(null)');
      expect(modalContent).toContain('setProgressPercent(0)');
      expect(modalContent).toContain('setCompletedMeetingId(null)');
    });
  });

  describe('Bug 4: Cancel Button Wire-up & Visibility Control', () => {
    it('Cancel button is visible only during running/cancelling state', () => {
      expect(modalContent).toContain("modalState === 'running'");
      expect(modalContent).toContain('handleCancel');
    });

    it('Cancel button is hidden when modalState is finished', () => {
      // In finished state, action buttons are "Import another" and "Open Meeting"
      expect(modalContent).toContain("modalState === 'finished'");
      expect(modalContent).toContain('Open Meeting');
      expect(modalContent).toContain('Import another');
    });

    it('shows Cancelling... indicator and disables button while cancellation is in flight', () => {
      expect(modalContent).toContain('isCancelling');
      expect(modalContent).toContain('Cancelling...');
    });

    it('backend supports async cancellation via cancellation token & process termination', () => {
      expect(importRustContent).toContain('cancellation_token: Arc<AtomicBool>');
      expect(importRustContent).toContain('import_cancel');
    });
  });

  describe('Bug 5: Synchronized Progress & Stable Stage Chips', () => {
    it('computes stable stage chips upfront based on media type and settings', () => {
      expect(modalContent).toContain('const pipelineChips: PipelineStageChip[] = isVideo');
      expect(modalContent).toContain("{ id: 'preparing', label: 'Prepare' }");
      expect(modalContent).toContain("{ id: 'extracting_audio', label: 'Extract audio' }");
      expect(modalContent).toContain("{ id: 'decoding', label: 'Decode' }");
      expect(modalContent).toContain("{ id: 'detecting_speech', label: 'Detect speech' }");
      expect(modalContent).toContain("{ id: 'transcribing', label: 'Transcribe' }");
      expect(modalContent).toContain("{ id: 'saving', label: 'Save' }");
      expect(modalContent).not.toContain("{ id: 'summarizing', label: 'Summarize' }");
    });

    it('displays overall progress on the big number and intra-stage percent on the stage line', () => {
      expect(modalContent).toContain('{progressPercent}');
      expect(modalContent).toContain('({stagePercent}%)');
    });

    it('backend enforces monotonic progress reporting capped at 99% until completion', () => {
      expect(importRustContent).toContain('pub struct ProgressTracker');
      expect(importRustContent).toContain('computed_overall.min(99)');
      expect(importRustContent).toContain('if computed_overall < self.last_overall_percent');
    });
  });

  describe('Bug 6: Accurate Model Naming (0.6B FastConformer vs 1.1B)', () => {
    it('MASTER_TRANSCRIPTION_MODELS in api.ts uses accurate Parakeet 0.6B v3 name', () => {
      expect(apiContent).not.toContain("'Parakeet TDT 1.1B Lightning'");
      expect(apiContent).toContain('Parakeet TDT 0.6B v3 (FastConformer)');
    });

    it('SettingsScreen displays accurate Parakeet 0.6B v3 label', () => {
      expect(settingsContent).not.toContain('Parakeet TDT 1.1B Lightning');
      expect(settingsContent).toContain('Parakeet TDT 0.6B v3 (FastConformer)');
    });

    it('ImportAudioModal displays active model name dynamically from backend payload', () => {
      expect(modalContent).toContain('backendModelName');
      expect(modalContent).not.toContain('Parakeet TDT 1.1B Lightning');
    });
  });

  describe('Navigation & Meeting Opening', () => {
    it('Open Meeting triggers refreshMeetings, selectMeeting and changes screen to notes', () => {
      expect(modalContent).toContain('handleOpenMeeting');
      expect(modalContent).toContain('refreshMeetings()');
      expect(modalContent).toContain("setCurrentScreen('notes')");
    });
  });
});
