'use client';

import React from 'react';
import { Mic, Sparkles, Calendar, ShieldCheck } from 'lucide-react';
import { OnboardingContainer } from '../OnboardingContainer';
import { useOnboarding } from '@/contexts/OnboardingContext';

export function WelcomeStep() {
  const { goNext } = useOnboarding();

  const features = [
    {
      icon: Mic,
      title: 'On-device Speech-to-Text',
      description: 'Fast, offline, private transcription powered by Parakeet TDT.',
      color: 'bg-blue-50 text-blue-600',
    },
    {
      icon: Sparkles,
      title: 'Intelligent Summaries',
      description: 'Agenda, decisions, and action items extracted in seconds.',
      color: 'bg-indigo-50 text-indigo-600',
    },
    {
      icon: Calendar,
      title: 'Safe Calendar Integration',
      description: 'Read-only sync with Google and Outlook, zero tracking.',
      color: 'bg-emerald-50 text-emerald-600',
    },
  ];

  return (
    <OnboardingContainer
      title="Meetings, minuted automatically"
      description="Transcribe audio in real-time, generate structured minutes, and search every word later. Everything is private by default."
      step={1}
      totalSteps={4}
      hideProgress={true}
      onNext={goNext}
      nextLabel="Get Started"
      secondaryAction={
        <div className="flex flex-col items-center gap-1">
          <p className="text-xs text-gray-500">About 3 minutes • 1-time setup</p>
          <p className="text-[11px] text-gray-400">
            Speech-to-text model download required for live transcription.
          </p>
        </div>
      }
    >
      <div className="w-full max-w-lg space-y-3.5 my-auto">
        {features.map((feature, index) => {
          const Icon = feature.icon;
          return (
            <div
              key={index}
              className="bg-white rounded-2xl border border-gray-200/90 shadow-2xs p-4 sm:p-4.5 flex items-start gap-3.5 text-left transition hover:border-gray-300"
            >
              <div
                className={`w-9 h-9 rounded-xl ${feature.color} flex items-center justify-center flex-shrink-0 mt-0.5`}
              >
                <Icon className="w-4.5 h-4.5 stroke-[2]" />
              </div>
              <div className="space-y-0.5 flex-1 min-w-0">
                <h3 className="text-sm font-semibold text-gray-900 tracking-tight">
                  {feature.title}
                </h3>
                <p className="text-xs text-gray-500 leading-relaxed">
                  {feature.description}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </OnboardingContainer>
  );
}
