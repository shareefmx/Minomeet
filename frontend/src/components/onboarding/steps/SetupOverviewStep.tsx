'use client';

import React, { useEffect, useState } from 'react';
import { ShieldCheck, Cloud, Cpu, Check, AlertCircle, HardDrive } from 'lucide-react';
import { OnboardingContainer } from '../OnboardingContainer';
import { useOnboarding } from '@/contexts/OnboardingContext';
import { cn } from '@/lib/utils';

export function SetupOverviewStep() {
  const {
    goNext,
    goPrevious,
    setupMode,
    setSetupMode,
    availableDiskSpaceGb,
    checkDiskSpace,
  } = useOnboarding();

  const [checkingDisk, setCheckingDisk] = useState(false);

  useEffect(() => {
    let mounted = true;
    setCheckingDisk(true);
    checkDiskSpace().finally(() => {
      if (mounted) setCheckingDisk(false);
    });
    return () => {
      mounted = false;
    };
  }, [checkDiskSpace]);

  // Keyboard navigation for card selection (ArrowUp / ArrowDown)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSetupMode('local');
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSetupMode('api');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [setSetupMode]);

  // Disk space requirements
  const requiredDiskSpaceGb = setupMode === 'local' ? 5.0 : 1.5;
  const hasInsufficientSpace =
    availableDiskSpaceGb !== null && availableDiskSpaceGb < requiredDiskSpaceGb;

  return (
    <OnboardingContainer
      title="Choose how to generate summaries"
      description="Transcription always runs locally on your Mac. Choose where summary generation happens."
      step={2}
      totalSteps={4}
      onNext={goNext}
      onPrevious={goPrevious}
      canGoNext={!hasInsufficientSpace}
      nextLabel="Continue"
    >
      <div className="w-full max-w-xl space-y-4 my-auto">
        {/* Choice Cards (stacked or responsive grid) */}
        <div className="grid grid-cols-1 gap-3.5">
          {/* Card A: Run 100% locally */}
          <button
            type="button"
            onClick={() => setSetupMode('local')}
            className={cn(
              'w-full text-left p-4.5 rounded-2xl border-2 transition-all relative cursor-pointer shadow-2xs',
              setupMode === 'local'
                ? 'border-indigo-600 bg-indigo-50/20 ring-1 ring-indigo-600/30'
                : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50/50'
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3.5">
                <div
                  className={cn(
                    'w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5',
                    setupMode === 'local'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-gray-100 text-gray-700'
                  )}
                >
                  <ShieldCheck className="w-5 h-5 stroke-[2]" />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-gray-900 tracking-tight">
                      Run 100% locally
                    </h3>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-700">
                      Recommended
                    </span>
                  </div>
                  <ul className="text-xs text-gray-600 space-y-1 pt-0.5">
                    <li className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                      Complete privacy — audio and text never leave your computer
                    </li>
                    <li className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                      Works completely offline
                    </li>
                    <li className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                      Uses Apple Silicon GPU (Metal hardware acceleration)
                    </li>
                  </ul>
                  <p className="text-[11px] font-medium text-gray-500 pt-1">
                    Model: Qwen 3.5 4B (2.6 GB download, runs on 8 GB+ RAM Macs)
                  </p>
                </div>
              </div>

              {/* Radio Indicator */}
              <div
                className={cn(
                  'w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 mt-1',
                  setupMode === 'local'
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-gray-300 bg-white'
                )}
              >
                {setupMode === 'local' && <Check className="w-3 h-3 stroke-[3]" />}
              </div>
            </div>
          </button>

          {/* Card B: Use your own API key */}
          <button
            type="button"
            onClick={() => setSetupMode('api')}
            className={cn(
              'w-full text-left p-4.5 rounded-2xl border-2 transition-all relative cursor-pointer shadow-2xs',
              setupMode === 'api'
                ? 'border-indigo-600 bg-indigo-50/20 ring-1 ring-indigo-600/30'
                : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50/50'
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3.5">
                <div
                  className={cn(
                    'w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5',
                    setupMode === 'api'
                      ? 'bg-blue-600 text-white'
                      : 'bg-gray-100 text-gray-700'
                  )}
                >
                  <Cloud className="w-5 h-5 stroke-[2]" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-gray-900 tracking-tight">
                    Use your own API key
                  </h3>
                  <ul className="text-xs text-gray-600 space-y-1 pt-0.5">
                    <li className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                      Faster on older Macs or Intel systems
                    </li>
                    <li className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                      No large download for summaries (saves 2.6 GB)
                    </li>
                    <li className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                      Supports OpenAI, Anthropic, Gemini, Groq, OpenRouter
                    </li>
                  </ul>
                  <p className="text-[11px] font-medium text-gray-500 pt-1">
                    Transcription is still 100% local (640 MB). Only summary prompts use the API.
                  </p>
                </div>
              </div>

              {/* Radio Indicator */}
              <div
                className={cn(
                  'w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 mt-1',
                  setupMode === 'api'
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-gray-300 bg-white'
                )}
              >
                {setupMode === 'api' && <Check className="w-3 h-3 stroke-[3]" />}
              </div>
            </div>
          </button>
        </div>

        {/* Download & Disk Space Summary Card */}
        <div className="p-3.5 bg-gray-50/80 rounded-xl border border-gray-200/80 flex items-center justify-between text-xs text-gray-600">
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-gray-500 flex-shrink-0" />
            <span>
              {setupMode === 'local' ? (
                <>
                  Total download: <strong>~3.2 GB</strong> (Transcription 640 MB + Summary 2.6 GB)
                </>
              ) : (
                <>
                  Total download: <strong>~640 MB</strong> (Transcription engine only)
                </>
              )}
            </span>
          </div>
          {availableDiskSpaceGb !== null && (
            <span className="text-[11px] text-gray-500 font-mono">
              {availableDiskSpaceGb.toFixed(1)} GB free
            </span>
          )}
        </div>

        {/* Insufficient Disk Space Warning Banner */}
        {hasInsufficientSpace && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
            <div className="text-xs text-red-700">
              <strong>Insufficient disk space:</strong>{' '}
              {availableDiskSpaceGb?.toFixed(1)} GB available, {requiredDiskSpaceGb} GB required.
              Please free up disk space to continue.
            </div>
          </div>
        )}
      </div>
    </OnboardingContainer>
  );
}
