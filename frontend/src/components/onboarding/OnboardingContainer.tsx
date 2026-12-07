'use client';
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { useEffect, useCallback } from 'react';
import { ChevronLeft, Loader2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '@/lib/utils';
import { ProgressIndicator } from './shared/ProgressIndicator';
import { useOnboarding } from '@/contexts/OnboardingContext';
import { Button } from '@/components/ui/button';

export interface OnboardingContainerProps {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  step?: number;
  totalSteps?: number;
  hideProgress?: boolean;
  className?: string;
  onNext?: () => void;
  onPrevious?: () => void;
  canGoNext?: boolean;
  canGoPrevious?: boolean;
  nextLabel?: string;
  isNextLoading?: boolean;
  helperText?: React.ReactNode;
  secondaryAction?: React.ReactNode;
  showBackButton?: boolean;
  hideFooter?: boolean;
}

export function OnboardingContainer({
  title,
  description,
  children,
  step = 1,
  totalSteps = 4,
  hideProgress = false,
  className,
  onNext,
  onPrevious,
  canGoNext = true,
  canGoPrevious = true,
  nextLabel,
  isNextLoading = false,
  helperText,
  secondaryAction,
  showBackButton,
  hideFooter = false,
}: OnboardingContainerProps) {
  const { goToStep, goPrevious, goNext } = useOnboarding();

  const handlePrevious = useCallback(() => {
    if (onPrevious) {
      onPrevious();
    } else {
      goPrevious();
    }
  }, [onPrevious, goPrevious]);

  const handleNext = useCallback(() => {
    if (onNext) {
      onNext();
    } else {
      goNext();
    }
  }, [onNext, goNext]);

  const handleStepClick = useCallback((s: number) => {
    goToStep(s);
  }, [goToStep]);

  // Back button visibility: default is true on steps 2 to 4
  const shouldShowBackButton = showBackButton !== undefined ? showBackButton : step > 1;

  // Keyboard navigation: Enter to continue, Esc / Left arrow to go back
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if (e.key === 'Enter' && !e.shiftKey) {
        if (canGoNext && !isNextLoading && onNext) {
          e.preventDefault();
          handleNext();
        }
      } else if (!isInput && (e.key === 'Escape' || e.key === 'ArrowLeft')) {
        if (step > 1 && canGoPrevious && shouldShowBackButton) {
          e.preventDefault();
          handlePrevious();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canGoNext, isNextLoading, onNext, step, canGoPrevious, shouldShowBackButton, handleNext, handlePrevious]);

  return (
    <div className="fixed inset-0 bg-[#f9fafb] flex flex-col items-center justify-between z-50 overflow-hidden select-none">
      {/* Stepper at top: 4 circles joined by lines */}
      <header className="w-full max-w-[640px] pt-5 pb-1 px-6 flex-shrink-0 flex items-center justify-center">
        {!hideProgress && step && (
          <ProgressIndicator
            current={step}
            total={totalSteps}
            onStepClick={handleStepClick}
          />
        )}
      </header>

      {/* Header Title & Subtitle - Fixed at top under Stepper (as in 80c9b31) */}
      <div className="w-full max-w-[640px] px-6 pt-2 pb-3 text-center space-y-1.5 flex-shrink-0">
        <h1 className="text-3xl sm:text-4xl font-extrabold text-gray-900 tracking-tight">
          {title}
        </h1>
        {description && (
          <div className="text-sm sm:text-base text-gray-600 max-w-lg mx-auto leading-relaxed">
            {description}
          </div>
        )}
      </div>

      {/* Main Container - max 640px wide, centered, scrollable content */}
      <main className="w-full max-w-[640px] flex-1 flex flex-col px-6 py-2 min-h-0 overflow-y-auto no-scrollbar">
        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className={cn('w-full flex flex-col items-center', className)}
          >
            {/* Step Body Content */}
            <div className="w-full flex flex-col items-center">
              {children}
            </div>
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Sticky Bottom Action Bar inside max-640px container - Always fully visible at 800x560 */}
      {!hideFooter && (
        <footer className="sticky bottom-0 w-full max-w-[640px] px-6 py-4 bg-[#f9fafb]/95 backdrop-blur-xs flex-shrink-0 flex flex-col items-center z-10">
          {/* Primary button: full width of the card (max 640px), rounded-2xl, h ~56px, blue brand gradient */}
          {onNext && (
            <button
              type="button"
              onClick={handleNext}
              disabled={!canGoNext || isNextLoading}
              className={cn(
                'w-full max-w-xl h-14 rounded-2xl text-white font-bold text-base shadow-sm transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer',
                canGoNext && !isNextLoading
                  ? 'bg-gradient-to-r from-[#2563eb] to-[#1d4ed8] hover:from-[#1d4ed8] hover:to-[#1e40af] active:scale-[0.99] shadow-blue-500/15'
                  : 'bg-gray-400 cursor-not-allowed opacity-60'
              )}
            >
              {isNextLoading && (
                <Loader2 className="w-5 h-5 animate-spin text-white" />
              )}
              <span>
                {nextLabel || (step === totalSteps ? 'Finish Setup' : 'Continue')}
              </span>
            </button>
          )}

          {/* Small gray helper text under primary button */}
          {helperText && (
            <p className="text-xs text-center text-gray-500 mt-2">
              {helperText}
            </p>
          )}

          {/* Back button: ghost text button with left arrow, placed under primary button on pages 2 to 4 */}
          {shouldShowBackButton && (
            <button
              type="button"
              onClick={handlePrevious}
              disabled={!canGoPrevious}
              className="mt-2.5 flex items-center justify-center gap-1 text-sm font-medium text-gray-500 hover:text-gray-900 transition-colors cursor-pointer py-1 disabled:opacity-50"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
          )}

          {/* Secondary Action (e.g. I'll do this later on permissions page) */}
          {secondaryAction && (
            <div className="mt-1 text-center w-full">
              {secondaryAction}
            </div>
          )}
        </footer>
      )}
    </div>
  );
}
