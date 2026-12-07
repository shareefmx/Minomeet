// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { Check, Lock, BrainCircuit, Download, CheckCircle2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ProgressIndicatorProps {
  current: number;
  total?: number;
  onStepClick?: (step: number) => void;
}

const STEP_ICONS = [
  Lock,         // Step 1: Welcome
  BrainCircuit, // Step 2: Choose Engine / Setup
  Download,     // Step 3: Download & Connect
  CheckCircle2, // Step 4: Permissions
];

export function ProgressIndicator({ current, total = 4, onStepClick }: ProgressIndicatorProps) {
  const steps = Array.from({ length: total }, (_, i) => i + 1);

  return (
    <nav aria-label="Onboarding Stepper" className="flex items-center justify-center my-2">
      <div className="flex items-center gap-2">
        {steps.map((step, index) => {
          const isActive = step === current;
          const isCompleted = step < current;
          const isClickable = isCompleted && Boolean(onStepClick);
          const StepIcon = STEP_ICONS[index] || CheckCircle2;

          return (
            <React.Fragment key={step}>
              {/* Step Circle */}
              <button
                type="button"
                onClick={() => isClickable && onStepClick?.(step)}
                disabled={!isClickable}
                aria-current={isActive ? 'step' : undefined}
                data-testid={`stepper-step-${step}`}
                data-state={isCompleted ? 'completed' : isActive ? 'active' : 'upcoming'}
                className={cn(
                  'relative flex items-center justify-center transition-all duration-300',
                  isCompleted && 'w-8 h-8 rounded-full bg-[#004CB3] shadow-xs text-white',
                  isActive && 'w-9 h-9 rounded-full bg-gradient-to-br from-[#2563eb] to-[#1d4ed8] text-white ring-4 ring-blue-500/20 shadow-xs',
                  !isActive && !isCompleted && 'w-7 h-7 rounded-full bg-gray-200 text-gray-500',
                  isClickable ? 'cursor-pointer hover:scale-105' : 'cursor-default'
                )}
              >
                {isCompleted ? (
                  <Check className="w-4 h-4 text-white stroke-[2.5]" />
                ) : (
                  <StepIcon
                    className={cn(
                      'transition-all duration-300',
                      isActive ? 'w-4 h-4 text-white' : 'w-3.5 h-3.5 text-gray-500'
                    )}
                  />
                )}
              </button>

              {/* Connector Line */}
              {index < steps.length - 1 && (
                <div
                  data-testid={`stepper-line-${step}`}
                  className={cn(
                    'h-0.5 w-8 transition-colors duration-300',
                    isCompleted ? 'bg-[#004CB3]' : 'bg-gray-200'
                  )}
                />
              )}
            </React.Fragment>
          );
        })}
      </div>
    </nav>
  );
}
