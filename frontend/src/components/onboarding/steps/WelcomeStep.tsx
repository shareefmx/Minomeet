// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { Mic, Mail, Sparkles, ShieldCheck } from 'lucide-react';
import { OnboardingContainer } from '../OnboardingContainer';
import { useOnboarding } from '@/contexts/OnboardingContext';

export function WelcomeStep() {
  const { goNext, totalSteps } = useOnboarding();

  const features = [
    {
      icon: Mic,
      title: 'Record, Transcribe & Summarize',
      description: 'Capture meetings, transcribe conversations, and generate summaries automatically.',
    },
    {
      icon: Mail,
      title: 'One-Click Automated Follow-Up Emails',
      description: 'Generate professional follow-up emails from meeting discussions with one click.',
    },
    {
      icon: Sparkles,
      title: 'Intelligent MOM Summaries & Insights',
      description: 'Automatically extract meeting summaries, key decisions, action items, and useful insights.',
    },
    {
      icon: ShieldCheck,
      title: 'Privacy First — Your Data Never Leaves Your Device',
      description: 'Keep meeting data private with on-device processing.',
    },
  ];

  return (
    <OnboardingContainer
      title="Welcome to Minomeet"
      description={
        <div className="flex flex-col items-center gap-1 text-center">
          <span className="font-semibold text-gray-800 text-sm sm:text-base">
            Meetings in. Minutes out. Follow-ups automated.
          </span>
          <span className="text-xs sm:text-sm text-gray-500">
            AI-powered MOM reports, made simple and private.
          </span>
        </div>
      }
      step={1}
      totalSteps={totalSteps}
      onNext={goNext}
      nextLabel="Get Started"
      helperText="Take less than 2 minutes"
      showBackButton={false}
    >
      <div className="w-full max-w-xl flex flex-col items-center space-y-4">
        {/* Short centered divider line */}
        <div className="w-16 h-px bg-gray-300 my-1" />

        {/* Features Card: 4 features */}
        <div className="w-full bg-white rounded-2xl border border-[#e5e7eb] shadow-sm p-5 space-y-3.5 text-left">
          {features.map((feature, index) => {
            const Icon = feature.icon;
            return (
              <div key={index} className="flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-xl bg-[#eff6ff] flex items-center justify-center flex-shrink-0 text-[#2563eb] mt-0.5">
                  <Icon className="w-4 h-4 stroke-[2]" />
                </div>
                <div className="space-y-0.5 min-w-0">
                  <p className="text-sm font-bold text-gray-900 leading-snug">{feature.title}</p>
                  <p className="text-xs text-gray-500 leading-relaxed">{feature.description}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </OnboardingContainer>
  );
}
