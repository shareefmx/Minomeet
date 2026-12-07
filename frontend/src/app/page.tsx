'use client';
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { useState, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { isTauri } from '@/services/api';
import { OnboardingProvider } from '@/contexts/OnboardingContext';
import { OnboardingFlow } from '@/components/onboarding';
import { MeetingProvider } from '../context/MeetingContext';
import { I18nProvider } from '@/contexts/I18nContext';
import App from '../App';

export default function Page() {
  const [loading, setLoading] = useState(true);
  const [onboardingCompleted, setOnboardingCompleted] = useState(false);

  useEffect(() => {
    const checkStatus = async () => {
      if (isTauri()) {
        // In Tauri runtime, always trust the backend store so a clean reset or wiped app_data_dir
        // immediately returns to Setup Page 1 even if stale localStorage entries existed.
        try {
          const status = await invoke<{ completed: boolean } | null>('get_onboarding_status');
          if (status && status.completed) {
            if (typeof window !== 'undefined') {
              localStorage.setItem('minomeet_first_time_setup_completed', 'true');
            }
            setOnboardingCompleted(true);
          } else {
            if (typeof window !== 'undefined') {
              localStorage.removeItem('minomeet_first_time_setup_completed');
            }
            setOnboardingCompleted(false);
          }
        } catch (e) {
          console.warn('[Page] Could not check Tauri onboarding status, using local state:', e);
          const local = typeof window !== 'undefined' ? localStorage.getItem('minomeet_first_time_setup_completed') : null;
          setOnboardingCompleted(local === 'true');
        } finally {
          setLoading(false);
        }
        return;
      }

      const local = typeof window !== 'undefined' ? localStorage.getItem('minomeet_first_time_setup_completed') : null;
      setOnboardingCompleted(local === 'true');
      setLoading(false);
    };

    checkStatus();

    const handleAppReset = () => {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('minomeet_first_time_setup_completed');
      }
      setOnboardingCompleted(false);
    };
    window.addEventListener('minomeet-app-reset', handleAppReset);
    return () => window.removeEventListener('minomeet-app-reset', handleAppReset);
  }, []);

  const handleOnboardingComplete = () => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('minomeet_first_time_setup_completed', 'true');
    }
    setOnboardingCompleted(true);
  };

  if (loading) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-white">
        <div className="flex flex-col items-center gap-3">
          <div className="w-7 h-7 rounded-full border-2 border-gray-800 border-t-transparent animate-spin" />
          <span className="text-xs text-gray-500 font-medium tracking-tight">Initializing Minomeet...</span>
        </div>
      </div>
    );
  }

  if (!onboardingCompleted) {
    return (
      <I18nProvider>
        <OnboardingProvider>
          <OnboardingFlow onComplete={handleOnboardingComplete} />
        </OnboardingProvider>
      </I18nProvider>
    );
  }

  return (
    <I18nProvider>
      <MeetingProvider>
        <App />
      </MeetingProvider>
    </I18nProvider>
  );
}
