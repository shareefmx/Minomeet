'use client';

import React, { useState, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { OnboardingProvider } from '@/contexts/OnboardingContext';
import { OnboardingFlow } from '@/components/onboarding';
import { MeetingProvider } from '../context/MeetingContext';
import App from '../App';

export default function Page() {
  const [loading, setLoading] = useState(true);
  const [onboardingCompleted, setOnboardingCompleted] = useState(false);

  useEffect(() => {
    const checkStatus = async () => {
      // 1. Check local storage
      if (typeof window !== 'undefined') {
        const local = localStorage.getItem('minomeet_first_time_setup_completed');
        if (local === 'true') {
          setOnboardingCompleted(true);
          setLoading(false);
          return;
        }
      }

      // 2. Check Tauri backend store
      try {
        const status = await invoke<{ completed: boolean } | null>('get_onboarding_status');
        if (status && status.completed) {
          if (typeof window !== 'undefined') {
            localStorage.setItem('minomeet_first_time_setup_completed', 'true');
          }
          setOnboardingCompleted(true);
        } else {
          setOnboardingCompleted(false);
        }
      } catch (e) {
        console.warn('[Page] Could not check Tauri onboarding status, using local state:', e);
        const local = typeof window !== 'undefined' ? localStorage.getItem('minomeet_first_time_setup_completed') : null;
        setOnboardingCompleted(local === 'true');
      } finally {
        setLoading(false);
      }
    };

    checkStatus();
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
      <OnboardingProvider>
        <OnboardingFlow onComplete={handleOnboardingComplete} />
      </OnboardingProvider>
    );
  }

  return (
    <MeetingProvider>
      <App />
    </MeetingProvider>
  );
}
