'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Mic, Volume2, CheckCircle2, AlertCircle, ExternalLink, Loader2 } from 'lucide-react';
import { OnboardingContainer } from '../OnboardingContainer';
import { useOnboarding } from '@/contexts/OnboardingContext';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

type PermissionState = 'not_requested' | 'granted' | 'denied';

export function PermissionsStep({ onComplete }: { onComplete?: () => void } = {}) {
  const { completeOnboarding, setPermissionsSkipped, goPrevious } = useOnboarding();

  const [micState, setMicState] = useState<PermissionState>('not_requested');
  const [systemAudioState, setSystemAudioState] = useState<PermissionState>('not_requested');
  const [isRequestingMic, setIsRequestingMic] = useState(false);
  const [isRequestingAudio, setIsRequestingAudio] = useState(false);
  const [isFinishing, setIsFinishing] = useState(false);

  // Re-check permissions (especially ScreenCaptureKit/system audio)
  const refreshPermissions = useCallback(async () => {
    try {
      const hasScreenAudio = await invoke<boolean>('check_screen_recording_permission_command');
      if (hasScreenAudio) {
        setSystemAudioState('granted');
      }
    } catch (e) {
      console.warn('[PermissionsStep] Permission check failed:', e);
    }
  }, []);

  // Check on mount & on window focus (when returning from macOS System Settings)
  useEffect(() => {
    refreshPermissions();

    const handleFocus = () => {
      console.log('[PermissionsStep] Window focused, re-checking permissions...');
      refreshPermissions();
    };

    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [refreshPermissions]);

  // Request Microphone permission
  const handleEnableMicrophone = async () => {
    if (micState === 'denied') {
      try {
        await invoke('open_system_settings', { preferencePane: 'Privacy_Microphone' });
      } catch (e) {
        console.error('Failed to open microphone settings:', e);
      }
      return;
    }

    setIsRequestingMic(true);
    try {
      const granted = await invoke<boolean>('trigger_microphone_permission');
      if (granted) {
        setMicState('granted');
      } else {
        setMicState('denied');
      }
    } catch (e) {
      console.error('Failed to trigger microphone permission:', e);
      setMicState('denied');
    } finally {
      setIsRequestingMic(false);
    }
  };

  // Request System Audio permission
  const handleEnableSystemAudio = async () => {
    if (systemAudioState === 'denied') {
      try {
        await invoke('open_system_settings', { preferencePane: 'Privacy_ScreenCapture' });
      } catch (e) {
        console.error('Failed to open system audio settings:', e);
      }
      return;
    }

    setIsRequestingAudio(true);
    try {
      // First try screen recording permission command
      await invoke('request_screen_recording_permission_command');
      const hasAccess = await invoke<boolean>('check_screen_recording_permission_command');
      if (hasAccess) {
        setSystemAudioState('granted');
      } else {
        // Fallback check through system audio tap
        const granted = await invoke<boolean>('trigger_system_audio_permission_command');
        setSystemAudioState(granted ? 'granted' : 'denied');
      }
    } catch (e) {
      console.error('Failed to trigger system audio permission:', e);
      setSystemAudioState('denied');
    } finally {
      setIsRequestingAudio(false);
    }
  };

  // Finish Setup Handler
  const handleFinish = async () => {
    setIsFinishing(true);
    try {
      await completeOnboarding();
      if (typeof window !== 'undefined') {
        localStorage.setItem('minomeet_first_time_setup_completed', 'true');
      }

      // Small delay to ensure DB write before navigation
      await new Promise(r => setTimeout(r, 100));

      if (onComplete) {
        onComplete();
      } else {
        window.location.reload();
      }
    } catch (e) {
      console.error('Failed to finish onboarding:', e);
      toast.error('Failed to complete onboarding. Please try again.');
      setIsFinishing(false);
    }
  };

  // Skip handler ("I'll do this later")
  const handleSkip = async () => {
    setPermissionsSkipped(true);
    toast.info('Audio recording is disabled until permissions are granted.', {
      duration: 6000,
    });
    await handleFinish();
  };

  return (
    <OnboardingContainer
      title="Permissions"
      description="Minomeet needs permission to capture audio during meetings. You can change these anytime in System Settings."
      step={4}
      totalSteps={4}
      onNext={handleFinish}
      onPrevious={goPrevious}
      canGoNext={true}
      isNextLoading={isFinishing}
      nextLabel="Finish Setup"
      secondaryAction={
        <button
          type="button"
          onClick={handleSkip}
          className="text-xs text-gray-500 hover:text-gray-800 transition cursor-pointer py-1 font-medium"
        >
          I'll do this later
        </button>
      }
    >
      <div className="w-full max-w-lg space-y-4 my-auto">
        {/* Single Card with Grouped Rows */}
        <div className="bg-white rounded-2xl border border-gray-200/90 shadow-2xs divide-y divide-gray-100 overflow-hidden text-left">
          {/* Row 1: Microphone */}
          <div className="p-4 sm:p-5 flex items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div
                className={cn(
                  'w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5',
                  micState === 'granted'
                    ? 'bg-emerald-50 text-emerald-600'
                    : micState === 'denied'
                    ? 'bg-red-50 text-red-600'
                    : 'bg-gray-100 text-gray-700'
                )}
              >
                <Mic className="w-5 h-5 stroke-[2]" />
              </div>
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-gray-900 tracking-tight">
                    Microphone
                  </h3>
                  {micState === 'granted' && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Granted
                    </span>
                  )}
                  {micState === 'denied' && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600">
                      <AlertCircle className="w-3.5 h-3.5" />
                      Denied
                    </span>
                  )}
                  {micState === 'not_requested' && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-gray-400">
                      <span className="w-1.5 h-1.5 rounded-full bg-gray-300" />
                      Not requested
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-500 leading-relaxed">
                  Required to record your voice during meetings.
                </p>
              </div>
            </div>

            <div className="flex-shrink-0">
              {micState === 'granted' ? (
                <div className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5 stroke-[2.5]" />
                </div>
              ) : micState === 'denied' ? (
                <Button
                  type="button"
                  onClick={handleEnableMicrophone}
                  variant="outline"
                  className="h-8.5 px-3 text-xs font-medium rounded-lg border-red-200 text-red-700 hover:bg-red-50 cursor-pointer flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Settings
                </Button>
              ) : (
                <Button
                  type="button"
                  onClick={handleEnableMicrophone}
                  disabled={isRequestingMic}
                  className="h-8.5 px-3.5 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                >
                  {isRequestingMic ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    'Enable'
                  )}
                </Button>
              )}
            </div>
          </div>

          {/* Row 2: System Audio */}
          <div className="p-4 sm:p-5 flex items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div
                className={cn(
                  'w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5',
                  systemAudioState === 'granted'
                    ? 'bg-emerald-50 text-emerald-600'
                    : systemAudioState === 'denied'
                    ? 'bg-red-50 text-red-600'
                    : 'bg-gray-100 text-gray-700'
                )}
              >
                <Volume2 className="w-5 h-5 stroke-[2]" />
              </div>
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-gray-900 tracking-tight">
                    System Audio
                  </h3>
                  {systemAudioState === 'granted' && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Granted
                    </span>
                  )}
                  {systemAudioState === 'denied' && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600">
                      <AlertCircle className="w-3.5 h-3.5" />
                      Denied
                    </span>
                  )}
                  {systemAudioState === 'not_requested' && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-gray-400">
                      <span className="w-1.5 h-1.5 rounded-full bg-gray-300" />
                      Not requested
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-500 leading-relaxed">
                  Required to capture what other meeting participants say.
                </p>
              </div>
            </div>

            <div className="flex-shrink-0">
              {systemAudioState === 'granted' ? (
                <div className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5 stroke-[2.5]" />
                </div>
              ) : systemAudioState === 'denied' ? (
                <Button
                  type="button"
                  onClick={handleEnableSystemAudio}
                  variant="outline"
                  className="h-8.5 px-3 text-xs font-medium rounded-lg border-red-200 text-red-700 hover:bg-red-50 cursor-pointer flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Settings
                </Button>
              ) : (
                <Button
                  type="button"
                  onClick={handleEnableSystemAudio}
                  disabled={isRequestingAudio}
                  className="h-8.5 px-3.5 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                >
                  {isRequestingAudio ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    'Enable'
                  )}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </OnboardingContainer>
  );
}
