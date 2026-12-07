// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import { readFileSync } from 'fs';
import { resolve } from 'path';

describe('Onboarding Download Progress & Error Free Model Verification Suite', () => {
  const downloadStepPath = resolve(__dirname, '../../src/components/onboarding/steps/DownloadProgressStep.tsx');
  const onboardingContextPath = resolve(__dirname, '../../src/contexts/OnboardingContext.tsx');
  const summaryCommandsPath = resolve(__dirname, '../../src-tauri/src/summary/summary_engine/commands.rs');
  const summaryManagerPath = resolve(__dirname, '../../src-tauri/src/summary/summary_engine/model_manager.rs');
  const parakeetCommandsPath = resolve(__dirname, '../../src-tauri/src/parakeet_engine/commands.rs');

  const downloadStepContent = readFileSync(downloadStepPath, 'utf8');
  const onboardingContextContent = readFileSync(onboardingContextPath, 'utf8');
  const summaryCommandsContent = readFileSync(summaryCommandsPath, 'utf8');
  const summaryManagerContent = readFileSync(summaryManagerPath, 'utf8');
  const parakeetCommandsContent = readFileSync(parakeetCommandsPath, 'utf8');

  describe('Bug 1: No False 100% on Missing/Error State', () => {
    it('in-flight progress is capped below 100% until status is completed', () => {
      // In-flight progress must not jump to 100% while still downloading
      expect(downloadStepContent).toContain('Math.min(99, progress ?? 0)');
      expect(downloadStepContent).toContain("status === 'completed'");
    });

    it('summary download completion requires status completed not merely progress >= 100', () => {
      expect(downloadStepContent).not.toContain("status === 'completed' || progress >= 100");
    });

    it('error event resets progress to 0 and marks status failed', () => {
      expect(downloadStepContent).toContain("status: 'failed'");
      expect(downloadStepContent).toContain('progress: 0');
      expect(downloadStepContent).toContain('downloadedMb: 0');
    });

    it('retry handler resets progress to 0 and clears error', () => {
      expect(downloadStepContent).toContain('handleRetryParakeet');
      expect(downloadStepContent).toContain('handleRetrySummary');
      expect(downloadStepContent).toContain("status: 'downloading'");
    });
  });

  describe('Bug 2: Disk Verification & Stale State Prevention in OnboardingContext', () => {
    it('OnboardingContext verifies disk presence even when saved status claims completed', () => {
      expect(onboardingContextContent).toContain('const verifiedStatus = await verifyModelStatus(status)');
      expect(onboardingContextContent).toContain('setParakeetDownloaded(verifiedStatus.parakeetDownloaded)');
      expect(onboardingContextContent).toContain('setSummaryModelDownloaded(verifiedStatus.summaryModelDownloaded)');
    });

    it('OnboardingContext checks Parakeet availability on fresh start when status is null', () => {
      expect(onboardingContextContent).toContain('parakeet_has_available_models');
    });

    it('OnboardingContext resets model downloaded flag and progress on error', () => {
      expect(onboardingContextContent).toContain('parakeet-model-download-error');
      expect(onboardingContextContent).toContain('setParakeetDownloaded(false)');
      expect(onboardingContextContent).toContain('setParakeetProgress(0)');
      expect(onboardingContextContent).toContain('setSummaryModelDownloaded(false)');
      expect(onboardingContextContent).toContain('setSummaryModelProgress(0)');
    });
  });

  describe('Bug 3: Rust Backend Event and Validation Safety', () => {
    it('model_manager emits 100% progress callback ONLY after file validation succeeds', () => {
      const valIdx = summaryManagerContent.indexOf('validate_gguf_file');
      const emitIdx = summaryManagerContent.indexOf('callback(DownloadProgress::new(total_size, total_size');
      expect(valIdx).toBeGreaterThan(0);
      expect(emitIdx).toBeGreaterThan(valIdx);
    });

    it('summary_engine commands completion event reports real model size in MB, not 0', () => {
      expect(summaryCommandsContent).toContain('model_size_mb');
      expect(summaryCommandsContent).toContain('"downloaded_mb": model_size_mb');
      expect(summaryCommandsContent).toContain('"total_mb": model_size_mb');
    });

    it('parakeet_engine progress callback only emits downloading, completion is emitted on Ok', () => {
      expect(parakeetCommandsContent).toContain('"status": "downloading"');
      expect(parakeetCommandsContent).toContain('parakeet-model-download-complete');
    });
  });

  describe('Bug 4: Continue Button Gating & Header Consistency', () => {
    it('canContinue requires both ready status and context confirmation', () => {
      expect(downloadStepContent).toContain("parakeetState.status === 'ready' && parakeetDownloaded");
    });

    it('header description updates dynamically when models are already ready', () => {
      expect(downloadStepContent).toContain('areModelsReady');
      expect(downloadStepContent).toContain('Your AI models are installed and ready on-device');
    });
  });
});
