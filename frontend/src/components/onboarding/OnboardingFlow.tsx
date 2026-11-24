import React, { useEffect } from 'react';
import { useOnboarding } from '@/contexts/OnboardingContext';
import {
  WelcomeStep,
  PermissionsStep,
  DownloadProgressStep,
  SetupOverviewStep,
} from './steps';
import { SummaryModelFloatingPill } from './shared/SummaryModelFloatingPill';

interface OnboardingFlowProps {
  onComplete: () => void;
}

export function OnboardingFlow({ onComplete }: OnboardingFlowProps) {
  const { currentStep } = useOnboarding();

  // 4-Step Onboarding Flow:
  // Step 1: Welcome - Exact old content & layout
  // Step 2: Choose Engine - Local vs API key with old card style
  // Step 3: Download & Connect - Local dual download or API provider connect
  // Step 4: Permissions - Microphone & System audio grouped card (macOS only)

  return (
    <div className="onboarding-flow fixed inset-0 z-50 bg-[#f9fafb] overflow-hidden select-none">
      {/* Floating top-right summary model progress pill */}
      <SummaryModelFloatingPill />

      {currentStep === 1 && <WelcomeStep />}
      {currentStep === 2 && <SetupOverviewStep />}
      {currentStep === 3 && <DownloadProgressStep onComplete={onComplete} />}
      {currentStep === 4 && <PermissionsStep onComplete={onComplete} />}
    </div>
  );
}
