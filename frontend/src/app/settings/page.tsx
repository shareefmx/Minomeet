'use client';

import React, { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { ConfigProvider } from '@/contexts/ConfigContext';
import { MeetingProvider } from '@/context/MeetingContext';
import { SettingsScreen } from '@/components/screens/SettingsScreen';
import { SettingsTab } from '@/types/meeting';

function SettingsContent() {
  const searchParams = useSearchParams();
  const tabParam = searchParams.get('tab');

  let initialTab: SettingsTab = 'recording';
  if (tabParam === 'summary' || tabParam === 'summaryModels') initialTab = 'summary';
  else if (tabParam === 'transcription' || tabParam === 'Transcriptionmodels') initialTab = 'transcription';
  else if (tabParam === 'recording') initialTab = 'recording';
  else if (tabParam === 'model') initialTab = 'model';
  else if (tabParam === 'templates') initialTab = 'templates';
  else if (tabParam === 'general') initialTab = 'general';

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
