'use client';
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { useEffect, useState, useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Mic, Volume2, CheckCircle2, Loader2, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { OnboardingContainer } from '../OnboardingContainer';
import { useOnboarding } from '@/contexts/OnboardingContext';
import { toast } from 'sonner';

export function PermissionsStep({ onComplete }: { onComplete?: () => void } = {}) {
  const {
    permissions,
    totalSteps,
    setPermissionStatus,
    setPermissionsSkipped,
    completeOnboarding,
    goPrevious,
  } = useOnboarding();

  const [isMicPending, setIsMicPending] = useState(false);
  const [isAudioPending, setIsAudioPending] = useState(false);
  const [isCompleting, setIsCompleting] = useState(false);

  // Focus event auto-refresh: Re-checks permission state when returning from macOS System Settings
  const checkCurrentPermissions = useCallback(async () => {
    try {
      const micStatus = await invoke<string>('check_microphone_permission');
      if (micStatus === 'authorized' || micStatus === 'granted') {
        setPermissionStatus('microphone', 'authorized');
      } else if (micStatus === 'denied') {
        setPermissionStatus('microphone', 'denied');
      }
    } catch {
      // Keep state if command not available
    }

    try {
      const audioStatus = await invoke<string>('check_system_audio_permission');
      if (audioStatus === 'authorized' || audioStatus === 'granted') {
        setPermissionStatus('systemAudio', 'authorized');
      } else if (audioStatus === 'denied') {
        setPermissionStatus('systemAudio', 'denied');
      }
    } catch {
      // Keep state if command not available
    }
  }, [setPermissionStatus]);

  useEffect(() => {
    checkCurrentPermissions();

    const handleFocus = () => {
      checkCurrentPermissions();
    };

    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [checkCurrentPermissions]);

  // Request Microphone permission
  const handleMicrophoneAction = async () => {
    if (permissions.microphone === 'denied') {
      try {
        await invoke('open_system_settings_pane', { pane: 'Privacy_Microphone' });
      } catch {
        await invoke('open_system_settings');
      }
      return;
    }

    setIsMicPending(true);
    try {
      const granted = await invoke<boolean>('trigger_microphone_permission');
      if (granted) {
        setPermissionStatus('microphone', 'authorized');
        toast.success('Microphone permission granted');
      } else {
        setPermissionStatus('microphone', 'denied');
      }
    } catch (err) {
      console.error('[PermissionsStep] Microphone request failed:', err);
      setPermissionStatus('microphone', 'denied');
    } finally {
      setIsMicPending(false);
    }
  };

  // Request System Audio (Audio Capture / Screen Recording) permission
  const handleSystemAudioAction = async () => {
    if (permissions.systemAudio === 'denied') {
      try {
        await invoke('open_system_settings_pane', { pane: 'Privacy_ScreenCapture' });
      } catch {
        await invoke('open_system_settings');
      }
      return;
    }

    setIsAudioPending(true);
    try {
      const granted = await invoke<boolean>('trigger_system_audio_permission_command');
      if (granted) {
        setPermissionStatus('systemAudio', 'authorized');
        toast.success('System audio permission granted');
      } else {
        setPermissionStatus('systemAudio', 'denied');
      }
    } catch (err) {
      console.error('[PermissionsStep] System audio request failed:', err);
      setPermissionStatus('systemAudio', 'denied');
    } finally {
      setIsAudioPending(false);
    }
  };

  const handleFinish = async () => {
    setIsCompleting(true);
    try {
      await completeOnboarding();
      onComplete?.();
    } catch (error) {
      console.error('[PermissionsStep] Failed to complete onboarding:', error);
      toast.error('Failed to complete setup');
    } finally {
      setIsCompleting(false);
    }
  };

  const handleSkip = async () => {
    setPermissionsSkipped(true);
    await handleFinish();
  };

  const isMicGranted = permissions.microphone === 'authorized';
  const isAudioGranted = permissions.systemAudio === 'authorized';

  return (
    <OnboardingContainer
      title="Allow Minomeet to hear your meetings"
      description="Minomeet needs access to your microphone and system audio to record and transcribe calls."
      step={4}
      totalSteps={totalSteps}
      onNext={handleFinish}
      onPrevious={goPrevious}
      isNextLoading={isCompleting}
      nextLabel={isCompleting ? 'Finalizing...' : 'Finish Setup'}
      showBackButton={true}
      secondaryAction={
        <div className="flex flex-col items-center gap-1 mt-1">
          <button
            type="button"
            onClick={handleSkip}
            className="text-xs text-gray-500 hover:text-gray-800 transition font-medium cursor-pointer"
          >
            {"I'll do this later"}
          </button>
          <span className="text-[11px] text-gray-400">
            {"Permissions can be granted later in Settings > Recording."}
          </span>
        </div>
      }
    >
      <div className="w-full max-w-xl space-y-4">
        {/* Grouped card with inner divider */}
        <div className="bg-white rounded-2xl border border-[#e5e7eb] shadow-sm divide-y divide-gray-100 overflow-hidden text-left">
          {/* Row 1: Microphone */}
          <div className="p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#eff6ff] text-[#2563eb] flex items-center justify-center flex-shrink-0">
                <Mic className="w-5 h-5 stroke-[1.75]" />
              </div>
              <div className="min-w-0">
                <h3 className="font-semibold text-gray-900 text-sm sm:text-base">Microphone</h3>
                <p className="text-xs sm:text-sm text-gray-500 truncate">
                  Needed to capture your voice
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-shrink-0">
              {isMicGranted ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-3 py-1.5 rounded-xl">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  Granted
                </span>
              ) : permissions.microphone === 'denied' ? (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={handleMicrophoneAction}
                  className="h-8 text-xs font-semibold rounded-xl"
                >
                  Open System Settings
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleMicrophoneAction}
                  disabled={isMicPending}
                  className="h-8 px-4 text-xs font-semibold rounded-xl border-gray-300 hover:bg-gray-50 text-gray-800"
                >
                  {isMicPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Enable'}
                </Button>
              )}
            </div>
          </div>

          {/* Row 2: System Audio */}
          <div className="p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#eff6ff] text-[#2563eb] flex items-center justify-center flex-shrink-0">
                <Volume2 className="w-5 h-5 stroke-[1.75]" />
              </div>
              <div className="min-w-0">
                <h3 className="font-semibold text-gray-900 text-sm sm:text-base">System Audio</h3>
                <p className="text-xs sm:text-sm text-gray-500 truncate">
                  Needed to capture the other people on your calls
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-shrink-0">
              {isAudioGranted ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-3 py-1.5 rounded-xl">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  Granted
                </span>
              ) : permissions.systemAudio === 'denied' ? (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={handleSystemAudioAction}
                  className="h-8 text-xs font-semibold rounded-xl"
                >
                  Open System Settings
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleSystemAudioAction}
                  disabled={isAudioPending}
                  className="h-8 px-4 text-xs font-semibold rounded-xl border-gray-300 hover:bg-gray-50 text-gray-800"
                >
                  {isAudioPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Enable'}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </OnboardingContainer>
  );
}
