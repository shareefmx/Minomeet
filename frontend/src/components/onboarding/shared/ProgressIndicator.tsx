import React from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ProgressIndicatorProps {
  current: number;
  total?: number;
  onStepClick?: (step: number) => void;
}

const STEP_LABELS = [
  'Welcome',
  'Setup',
  'Download',
  'Permissions',
];

export function ProgressIndicator({ current, total = 4, onStepClick }: ProgressIndicatorProps) {
  const steps = Array.from({ length: total }, (_, i) => i + 1);

  return (
    <nav aria-label="Onboarding Progress" className="hidden sm:flex items-center justify-center py-2">
      <ol className="flex items-center gap-3">
        {steps.map((step, index) => {
          const isActive = step === current;
          const isCompleted = step < current;
          const isClickable = isCompleted && onStepClick;
          const label = STEP_LABELS[index] || `Step ${step}`;

          return (
            <li key={step} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => isClickable && onStepClick(step)}
                disabled={!isClickable}
                aria-current={isActive ? 'step' : undefined}
                className={cn(
                  'flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-all duration-200',
                  isActive && 'bg-[#181f2c] text-white shadow-xs',
                  isCompleted && 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer',
                  !isActive && !isCompleted && 'text-gray-400 bg-gray-100/80 cursor-default'
                )}
              >
                <span
                  className={cn(
                    'w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-semibold flex-shrink-0',
                    isActive && 'bg-white/20 text-white',
                    isCompleted && 'bg-emerald-600 text-white',
                    !isActive && !isCompleted && 'bg-gray-300 text-gray-600'
                  )}
                >
                  {isCompleted ? <Check className="w-2.5 h-2.5 stroke-[3]" /> : step}
                </span>
                <span>{label}</span>
              </button>

              {index < steps.length - 1 && (
                <div
                  className={cn(
                    'w-5 h-[1.5px] transition-colors duration-200',
                    isCompleted ? 'bg-emerald-300' : 'bg-gray-200'
                  )}
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
