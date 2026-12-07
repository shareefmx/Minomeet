'use client';
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { useEffect, useCallback } from 'react';
import { Cpu, Key, Check, AlertTriangle } from 'lucide-react';
import { OnboardingContainer } from '../OnboardingContainer';
import { useOnboarding } from '@/contexts/OnboardingContext';
import { getSummaryModelSizeMb } from '@/lib/onboarding-summary-model';
import { cn } from '@/lib/utils';

export function SetupOverviewStep() {
  const {
    goNext,
    goPrevious,
    totalSteps,
    setupMode,
    setSetupMode,
    selectedSummaryModel,
    recommendedSummaryModel,
    availableDiskSpaceGb,
    checkDiskSpace,
  } = useOnboarding();

  useEffect(() => {
    checkDiskSpace();
  }, [checkDiskSpace]);

  // Keyboard navigation between the two options
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent, targetMode: 'local' | 'api') => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        setSetupMode(targetMode);
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        setSetupMode(setupMode === 'local' ? 'api' : 'local');
      }
    },
    [setSetupMode, setupMode]
  );

  const isLocal = setupMode === 'local';
  const activeLocalModel = selectedSummaryModel || recommendedSummaryModel || 'qwen3.5:4b';
  const isCompactSummaryModel = activeLocalModel === 'qwen3.5:2b';
  const summarySizeMb = getSummaryModelSizeMb(activeLocalModel) || 2614.0;
  const isSpaceShort =
    availableDiskSpaceGb !== null &&
    (isLocal ? availableDiskSpaceGb < 5.0 : availableDiskSpaceGb < 1.0);

  return (
    <OnboardingContainer
      title="Choose how to generate summaries"
      description="Speech-to-text always runs on your device. Pick where summaries are written."
      step={2}
      totalSteps={totalSteps}
      onNext={goNext}
      onPrevious={goPrevious}
      nextLabel="Continue"
      showBackButton={true}
    >
      <div className="w-full max-w-xl space-y-4">
        {/* Selection Card */}
        <div
          role="radiogroup"
          aria-label="Summary Generation Engine"
          className="bg-white rounded-2xl border border-[#e5e7eb] shadow-sm p-4 space-y-3"
        >
          {/* Option A: 100% Local */}
          <div
            role="radio"
            aria-checked={isLocal}
            tabIndex={0}
            onClick={() => setSetupMode('local')}
            onKeyDown={(e) => handleKeyDown(e, 'local')}
            data-testid="engine-option-local"
            className={cn(
              'group relative flex items-start gap-3.5 p-4 rounded-xl border-2 transition-all duration-200 cursor-pointer outline-hidden',
              isLocal
                ? 'border-[#2563eb] bg-[#eff6ff]/50 shadow-xs'
                : 'border-transparent hover:bg-gray-50/80'
            )}
          >
            {/* Icon tile in light blue */}
            <div className="w-10 h-10 rounded-xl bg-[#eff6ff] text-[#2563eb] flex items-center justify-center flex-shrink-0 mt-0.5">
              <Cpu className="w-5 h-5 stroke-[1.75]" />
            </div>

            {/* Details */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-gray-900 text-sm sm:text-base">
                  Run 100% locally
                </span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                  Recommended
                </span>
              </div>
              <p className="text-xs sm:text-sm text-gray-600 leading-relaxed mt-1">
                {isCompactSummaryModel
                  ? 'Downloads an on-device Qwen 3.5 2B model tailored for your system memory. Nothing leaves your computer. Works offline.'
                  : 'Downloads an on-device Qwen 3.5 4B model. Nothing leaves your computer. Works offline.'}
              </p>
              <div className="text-[11px] font-medium text-gray-500 mt-2">
                Download size:{' '}
                <span className="font-semibold text-gray-700">
                  {isCompactSummaryModel ? '~1.2 GiB' : '~2.6 GiB'}
                </span>{' '}
                ({isCompactSummaryModel ? `${summarySizeMb.toFixed(1)} MiB` : '2614.0 MiB'})
              </div>
            </div>

            {/* Radio / Check indicator */}
            <div className="flex-shrink-0 ml-1 mt-1">
              {isLocal ? (
                <div className="w-5 h-5 rounded-full bg-[#2563eb] text-white flex items-center justify-center shadow-xs">
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                </div>
              ) : (
                <div className="w-5 h-5 rounded-full border-2 border-gray-300 group-hover:border-gray-400" />
              )}
            </div>
          </div>

          {/* Option B: API Key */}
          <div
            role="radio"
            aria-checked={!isLocal}
            tabIndex={0}
            onClick={() => setSetupMode('api')}
            onKeyDown={(e) => handleKeyDown(e, 'api')}
            data-testid="engine-option-api"
            className={cn(
              'group relative flex items-start gap-3.5 p-4 rounded-xl border-2 transition-all duration-200 cursor-pointer outline-hidden',
              !isLocal
                ? 'border-[#2563eb] bg-[#eff6ff]/50 shadow-xs'
                : 'border-transparent hover:bg-gray-50/80'
            )}
          >
            {/* Icon tile in light blue */}
            <div className="w-10 h-10 rounded-xl bg-[#eff6ff] text-[#2563eb] flex items-center justify-center flex-shrink-0 mt-0.5">
              <Key className="w-5 h-5 stroke-[1.75]" />
            </div>

            {/* Details */}
            <div className="flex-1 min-w-0">
              <span className="font-bold text-gray-900 text-sm sm:text-base">
                Add your own API key
              </span>
              <p className="text-xs sm:text-sm text-gray-600 leading-relaxed mt-1">
                Skip the large download. Use OpenAI, Anthropic, Gemini, Groq or OpenRouter with your key. Summary text is sent to that provider.
              </p>
              <div className="text-[11px] font-medium text-gray-500 mt-2">
                Download size: <span className="font-semibold text-gray-700">0 MB</span> for summarization
              </div>
            </div>

            {/* Radio / Check indicator */}
            <div className="flex-shrink-0 ml-1 mt-1">
              {!isLocal ? (
                <div className="w-5 h-5 rounded-full bg-[#2563eb] text-white flex items-center justify-center shadow-xs">
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                </div>
              ) : (
                <div className="w-5 h-5 rounded-full border-2 border-gray-300 group-hover:border-gray-400" />
              )}
            </div>
          </div>
        </div>

        {/* Gray line with download summary under the card */}
        <div className="space-y-2 text-center pt-1">
          <p className="text-xs text-gray-500 font-medium">
            {isLocal ? (
              <span>
                Will download: <strong className="text-gray-700">Transcription engine 670.0 MB</strong> + <strong className="text-gray-700">Summary model {summarySizeMb.toFixed(1)} MiB</strong>
              </span>
            ) : (
              <span>
                Will download: <strong className="text-gray-700">Transcription engine 670.0 MB</strong>. Summaries use your API key.
              </span>
            )}
          </p>

          {/* Disk space warning in amber if space is short */}
          {isSpaceShort && (
            <div className="flex items-center justify-center gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-800 text-xs font-medium">
              <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" />
              <span>
                Low disk space warning: Only {availableDiskSpaceGb.toFixed(1)} GB free. {isLocal ? 'Recommended: at least 5 GB for local models.' : 'Recommended: at least 1 GB for transcription model.'}
              </span>
            </div>
          )}

          <p className="text-[11px] text-gray-400">
            {"You can change this later in Settings > AI Model."}
          </p>
        </div>
      </div>
    </OnboardingContainer>
  );
}
