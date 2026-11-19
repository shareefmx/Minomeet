import React, { useEffect, useState } from 'react';
import { Info, Mic, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { OnboardingContainer } from '../OnboardingContainer';
import { useOnboarding } from '@/contexts/OnboardingContext';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export function SetupOverviewStep() {
  const { goNext } = useOnboarding();
  const [isMac, setIsMac] = useState(false);

  useEffect(() => {
    const checkPlatform = async () => {
      try {
        const { platform } = await import('@tauri-apps/plugin-os');
        setIsMac(platform() === 'macos');
      } catch (e) {
        setIsMac(typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac'));
      }
    };
    checkPlatform();
  }, []);

  const steps = [
    {
      number: 1,
      type: 'transcription',
      title: 'Download Transcription Engine',
      subtitle: 'Parakeet TDT Neural STT (~670 MB) for sub-50ms live speech recognition',
      icon: Mic,
    },
    {
      number: 2,
      type: 'summarization',
      title: 'Download Summarization Engine',
      subtitle: 'On-device Qwen 3.5 LLM (~2.6 GiB) for executive meeting minutes & actions',
      icon: Sparkles,
    },
  ];

  const handleContinue = () => {
    goNext();
  };

  return (
    <OnboardingContainer
      title="Setup Overview"
      description="Minomeet requires that you download the Transcription & Summarization AI models for the software to work."
      step={2}
      totalSteps={isMac ? 4 : 3}
    >
      <div className="flex flex-col items-center space-y-8">
        {/* Steps Card */}
        <div className="w-full max-w-md bg-white rounded-xl border border-gray-200/90 shadow-2xs p-6 space-y-4 text-left">
          <div className="text-sm font-semibold text-gray-900">
            Step 1 : Download Transcription Engine
          </div>
          <div className="text-sm font-semibold text-gray-900 flex items-center gap-1.5">
            <span>Step 2 : Download Summarization Engine</span>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button type="button" className="text-gray-400 hover:text-gray-600 transition cursor-pointer">
                    <Info className="w-3.5 h-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs text-xs bg-gray-900 text-white p-2.5 rounded-lg shadow-lg">
                  Downloads on-device Built-in AI (Qwen 3.5 4B) for local offline summaries. You can also connect cloud AI providers in settings anytime.
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
        </div>

        {/* CTA Section */}
        <div className="w-full max-w-xs space-y-3 pt-2">
          <Button
            onClick={handleContinue}
            className="w-full h-11 bg-[#181f2c] hover:bg-[#0f172a] text-white font-medium text-sm rounded-lg transition-colors cursor-pointer shadow-xs"
          >
            Let's Go
          </Button>
          <div className="text-center">
            <a
              href="https://github.com/shareefmx/minomeet"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-gray-400 hover:text-gray-600 hover:underline transition"
            >
              Report issues on GitHub
            </a>
          </div>
        </div>
      </div>
    </OnboardingContainer>
  );
}
