'use client';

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
  secondaryAction?: React.ReactNode;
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
  secondaryAction,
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

  // Keyboard navigation: Enter to continue, Esc / Left arrow to go back
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger if user is typing in an input or textarea
      const target = e.target as HTMLElement | null;
      const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      
      if (e.key === 'Enter' && !e.shiftKey) {
        if (isInput && target?.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'password') {
          // Allow enter in text inputs if needed, but not if testing
        }
        if (canGoNext && !isNextLoading && onNext) {
          e.preventDefault();
          handleNext();
        }
      } else if (!isInput && (e.key === 'Escape' || e.key === 'ArrowLeft')) {
        if (step > 1 && canGoPrevious) {
          e.preventDefault();
          handlePrevious();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canGoNext, isNextLoading, onNext, step, canGoPrevious, handleNext, handlePrevious]);

  return (
    <div className="fixed inset-0 bg-[#fafafa] flex flex-col items-center justify-between z-50 overflow-hidden select-none">
      {/* Slim Stepper at Top - Clean, no fake traffic lights or logo badges */}
      <header className="w-full max-w-[640px] pt-4 px-6 flex-shrink-0 flex items-center justify-center">
        {!hideProgress && step && (
          <ProgressIndicator
            current={step}
            total={totalSteps}
            onStepClick={handleStepClick}
          />
        )}
      </header>

      {/* Main Container - max 640px wide, centered, scrollable with no-scrollbar */}
      <main className="w-full max-w-[640px] flex-1 flex flex-col px-6 py-2 min-h-0 overflow-y-auto no-scrollbar">
        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className={cn('w-full flex-1 flex flex-col my-auto', className)}
          >
            {/* Header Title & Subtitle */}
            <div className="mb-5 text-center space-y-1.5 flex-shrink-0">
              <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 tracking-tight">
                {title}
              </h1>
              {description && (
                <div className="text-xs sm:text-sm text-gray-500 max-w-lg mx-auto leading-relaxed">
                  {description}
                </div>
              )}
            </div>

            {/* Step Body Content */}
            <div className="w-full flex-1 flex flex-col items-center justify-center">
              {children}
            </div>
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Sticky Bottom Action Bar inside max-640px container - Always visible in 800x560 */}
      {!hideFooter && (
        <footer className="sticky bottom-0 w-full max-w-[640px] px-6 py-3.5 bg-[#fafafa]/95 backdrop-blur-xs border-t border-gray-200/80 flex-shrink-0 flex flex-col items-center gap-2 z-10">
          <div className="flex items-center justify-between w-full gap-3">
            {step > 1 ? (
              <Button
                type="button"
                variant="ghost"
                onClick={handlePrevious}
                disabled={!canGoPrevious}
                className="h-10 px-4 text-xs font-medium text-gray-600 hover:text-gray-900 hover:bg-gray-200/60 rounded-xl transition cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4 mr-1" />
                Back
              </Button>
            ) : (
              <div className="w-16" />
            )}

            {onNext && (
              <Button
                type="button"
                onClick={handleNext}
                disabled={!canGoNext || isNextLoading}
                className={cn(
                  'h-10 px-6 text-xs font-semibold text-white rounded-xl shadow-xs transition-all flex items-center justify-center gap-1.5',
                  canGoNext && !isNextLoading
                    ? 'bg-gradient-to-r from-indigo-600 to-indigo-800 hover:from-indigo-700 hover:to-indigo-900 cursor-pointer shadow-indigo-500/20'
                    : 'bg-gray-400 cursor-not-allowed opacity-80'
                )}
              >
                {isNextLoading && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                )}
                <span>
                  {nextLabel || (step === totalSteps ? 'Finish Setup' : 'Continue')}
                </span>
              </Button>
            )}
          </div>

          {secondaryAction && (
            <div className="text-center">{secondaryAction}</div>
          )}
        </footer>
      )}
    </div>
  );
}
