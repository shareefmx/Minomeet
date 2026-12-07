'use client';
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { ConfigProvider } from '@/contexts/ConfigContext';
import { MeetingProvider } from '@/context/MeetingContext';
import { SettingsScreen } from '@/components/screens/SettingsScreen';
import { SettingsTab } from '@/types/meeting';

function SettingsContent() {
  const searchParams = useSearchParams();
  const rawTab = searchParams.get('tab');
  const tabParam = rawTab ? rawTab.toLowerCase().trim() : null;

  let initialTab: SettingsTab = 'recording';
  if (
    tabParam === 'model' ||
    tabParam === 'models' ||
    tabParam === 'ai-model' ||
    tabParam === 'ai-models' ||
    tabParam === 'aimodel' ||
    tabParam === 'aimodels' ||
    tabParam === 'ai'
  ) {
    initialTab = 'model';
  } else if (tabParam === 'summary' || tabParam === 'summarymodels') {
    initialTab = 'summary';
  } else if (tabParam === 'transcription' || tabParam === 'transcriptionmodels') {
    initialTab = 'transcription';
  } else if (tabParam === 'recording') {
    initialTab = 'recording';
  } else if (tabParam === 'templates') {
    initialTab = 'templates';
  } else if (tabParam === 'meetings' || tabParam === 'calendar') {
    initialTab = 'meetings';
  } else if (tabParam === 'general') {
    initialTab = 'general';
  } else if (tabParam === 'beta') {
    initialTab = 'beta';
  }

  return (
    <div className="h-screen w-screen bg-white flex flex-col no-scrollbar overflow-hidden">
      <SettingsScreen initialTab={initialTab} />
    </div>
  );
}

export default function SettingsPage() {
  return (
    <ConfigProvider>
      <MeetingProvider>
        <Suspense
          fallback={
            <div className="h-screen bg-white flex items-center justify-center text-gray-500">
              Loading settings...
            </div>
          }
        >
          <SettingsContent />
        </Suspense>
      </MeetingProvider>
    </ConfigProvider>
  );
}
