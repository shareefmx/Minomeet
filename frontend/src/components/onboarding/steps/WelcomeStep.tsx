import React from 'react';
import { Lock, Sparkles, Cpu } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { OnboardingContainer } from '../OnboardingContainer';
import { useOnboarding } from '@/contexts/OnboardingContext';

export function WelcomeStep() {
  const { goNext } = useOnboarding();

  const features = [
    {
      icon: Lock,
      title: 'Your data never leaves your device',
    },
    {
      icon: Sparkles,
      title: 'Intelligent summaries & insights',
    },
    {
      icon: Cpu,
      title: 'Works offline, no cloud required',
    },
  ];

  return (
    <OnboardingContainer
      title="Welcome to Minomeet"
      description="Record. Transcribe. Summarize. All on your device."
      step={1}
      hideProgress={true}
    >
      <div className="flex flex-col items-center space-y-8">
        {/* Decorative Divider */}
        <div className="w-16 h-px bg-gray-200" />

        {/* Features Card */}
        <div className="w-full max-w-md bg-white rounded-xl border border-gray-200/90 shadow-2xs p-6 space-y-4">
          {features.map((feature, index) => {
            const Icon = feature.icon;
            return (
              <div key={index} className="flex items-center gap-3.5">
                <div className="flex-shrink-0">
                  <div className="w-6 h-6 flex items-center justify-center text-gray-600">
                    <Icon className="w-4 h-4 text-gray-600 stroke-[1.75]" />
                  </div>
                </div>
                <p className="text-sm font-medium text-gray-700">{feature.title}</p>
              </div>
            );
          })}
        </div>

        {/* CTA Section */}
        <div className="w-full max-w-xs space-y-3 pt-2">
          <Button
            onClick={goNext}
            className="w-full h-11 bg-[#181f2c] hover:bg-[#0f172a] text-white font-medium text-sm rounded-lg transition-colors cursor-pointer shadow-xs"
          >
            Get Started
          </Button>
          <p className="text-xs text-center text-gray-400">Takes less than 3 minutes</p>
        </div>
      </div>
    </OnboardingContainer>
  );
}
