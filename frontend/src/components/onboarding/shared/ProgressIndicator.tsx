import React from 'react';
import { Check, Lock, Download, CheckCircle2, BrainCircuit } from 'lucide-react';

interface ProgressIndicatorProps {
  current: number;
  total: number;
  onStepClick?: (step: number) => void;
}

const stepIcons = [
  Lock,         // 1. Welcome
  BrainCircuit, // 2. Setup Overview
  Download,     // 3. Download Progress
  CheckCircle2, // 4. Permissions
];

export function ProgressIndicator({ current, total, onStepClick }: ProgressIndicatorProps) {
  const visibleSteps = Array.from({ length: total }, (_, i) => i + 1);

  return (
    <div className="mb-6">
      <div className="flex items-center justify-center gap-2">
        {visibleSteps.map((step, index) => {
          const isActive = step === current;
          const isCompleted = step < current;
          const isClickable = isCompleted && onStepClick;
          const StepIcon = stepIcons[step - 1] || CheckCircle2;

          return (
            <React.Fragment key={step}>
              {/* Step Circle */}
              <button
                type="button"
                onClick={() => isClickable && onStepClick(step)}
                disabled={!isClickable}
                className={`relative flex items-center justify-center transition-all duration-200 ${
                  isCompleted
                    ? 'w-7 h-7 bg-[#10b981] text-white rounded-full'
                    : isActive
                      ? 'w-7 h-7 bg-[#181f2c] text-white rounded-full'
                      : 'w-7 h-7 bg-[#e2e8f0] text-gray-400 rounded-full'
                } ${isClickable ? 'cursor-pointer hover:opacity-90' : 'cursor-default'}`}
              >
                {isCompleted ? (
                  <Check className="w-3.5 h-3.5 text-white stroke-[2.5]" />
                ) : (
                  <StepIcon
                    className={`transition-all duration-200 ${
                      isActive ? 'w-3.5 h-3.5 text-white' : 'w-3.5 h-3.5 text-gray-400'
                    }`}
                  />
                )}
              </button>

              {/* Connector Line */}
              {index < visibleSteps.length - 1 && (
                <div
                  className={`h-[2px] w-7 transition-all duration-200 ${
                    isCompleted ? 'bg-[#10b981]' : 'bg-[#e2e8f0]'
                  }`}
                />
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
}
