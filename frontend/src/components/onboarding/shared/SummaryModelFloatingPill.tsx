'use client';
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { Download } from 'lucide-react';
import { useOnboarding } from '@/contexts/OnboardingContext';

export function SummaryModelFloatingPill() {
  const {
    currentStep,
    setupMode,
    summaryModelProgress,
    summaryModelProgressInfo,
    selectedSummaryModel,
    summaryModelDownloaded,
    isBackgroundDownloading,
  } = useOnboarding();

  // Show only in local mode when summary model is downloading and user is NOT on Step 3
  // (on Step 3, the user is looking at its card, so do not show it twice)
  const isDownloading =
    setupMode === 'local' &&
    (isBackgroundDownloading || (summaryModelProgress > 0 && summaryModelProgress < 100)) &&
    !summaryModelDownloaded;

  if (!isDownloading || currentStep === 3) {
    return null;
  }

  const modelName = selectedSummaryModel || 'qwen3.5:4b';
  const downloadedMb = summaryModelProgressInfo.downloadedMb;
  const totalMb = summaryModelProgressInfo.totalMb || 2614.0;
  const speedMbps = summaryModelProgressInfo.speedMbps;

  return (
    <div
      data-testid="summary-floating-pill"
      className="fixed top-4 right-4 z-50 bg-white rounded-xl shadow-lg border border-gray-200 p-3 w-80 flex items-center gap-3 animate-fade-in select-none"
    >
      <div className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center text-gray-700 flex-shrink-0">
        <Download className="w-4 h-4" />
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-1">
          <p className="text-xs font-semibold text-gray-900 truncate">
            Summary Model ({modelName})
          </p>
        </div>

        {/* Thin progress bar */}
        <div className="w-full h-1.5 bg-gray-200 rounded-full overflow-hidden my-1">
          <div
            className="h-full bg-[linear-gradient(135deg,#3b82f6,#1d4ed8)] rounded-full transition-all duration-300"
            style={{ width: `${Math.min(100, Math.max(0, summaryModelProgress))}%` }}
          />
        </div>

        {/* Bytes, speed, and percent */}
        <div className="flex items-center justify-between text-[11px] text-gray-500">
          <span>
            {downloadedMb.toFixed(1)} / {totalMb.toFixed(1)} MiB
          </span>
          <span className="flex items-center gap-1 font-medium">
            {speedMbps > 0 && <span>{speedMbps.toFixed(1)} MiB/s</span>}
            <span className="text-gray-900 font-bold">
              {Math.round(summaryModelProgress)}%
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}
