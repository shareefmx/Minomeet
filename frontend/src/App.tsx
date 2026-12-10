// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { useMeeting } from './context/MeetingContext';
import { useI18n } from './contexts/I18nContext';
import { Sidebar } from './components/layout/Sidebar';
import { ToastHost } from './components/layout/ToastHost';
import { HomeScreen } from './components/screens/HomeScreen';
import { MeetingsScreen } from './components/screens/MeetingsScreen';
import { RecordingScreen } from './components/screens/RecordingScreen';
import { NotesScreen } from './components/screens/NotesScreen';
import { SettingsScreen } from './components/screens/SettingsScreen';
import { ImportAudioModal } from './components/modals/ImportAudioModal';
import { ModelSettingsModal } from './components/modals/ModelSettingsModal';
import { AskMeetingsModal } from './components/modals/AskMeetingsModal';
import { FollowUpEmailModal } from './components/modals/FollowUpEmailModal';
import { AboutModal } from './components/modals/AboutModal';
import { DeleteConfirmModal } from './components/modals/DeleteConfirmModal';
import { RenameMeetingModal } from './components/modals/RenameMeetingModal';
import { NameMeetingModal } from './components/modals/NameMeetingModal';
import { ConnectCalendarModal } from './components/modals/ConnectCalendarModal';
import { CalendarSignOutModal } from './components/modals/CalendarSignOutModal';
import { InterpreterConfigModal } from './components/modals/InterpreterConfigModal';
import { UpdateNoticeToast } from './components/UpdateNoticeToast';
import { AiErrorToastHost } from './components/AiErrorToastHost';
import { X, AlertCircle, RotateCw } from 'lucide-react';

export const App: React.FC = () => {
  const { currentScreen, settingsTab, hasDraftRecovery, recoverDraft, dismissDraft, isInterpreterModalOpen, closeInterpreterModal, startInterpreter } = useMeeting();
  const { t } = useI18n();

  return (
    <div className="h-dvh w-full overflow-hidden flex flex-col bg-white font-sans select-none text-[#111827]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[200] focus:px-3 focus:py-2 focus:rounded-lg focus:bg-[#1d4ed8] focus:text-white focus:text-xs focus:font-semibold"
      >
        {t('a11y.skipToMain')}
      </a>

      {/* Draft Recovery Banner */}
      {hasDraftRecovery && (
        <div className="bg-[#fef3c7] border-b border-[#fde68a] px-6 py-2.5 text-xs flex items-center justify-between z-30 flex-none">
          <div className="flex items-center gap-2.5 font-medium text-[#92400e]">
            <AlertCircle className="w-4 h-4 text-[#d97706]" />
            <span className="font-bold">Unsaved recording draft found</span>
            <span className="opacity-80">— Your last recording session wasn&apos;t saved properly.</span>
          </div>
          <div className="flex items-center gap-2 flex-none">
            <button
              onClick={recoverDraft}
              className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#d97706] text-white text-xs font-bold hover:bg-[#b45309] transition cursor-pointer"
            >
              <RotateCw className="w-3 h-3" />
              <span>Recover</span>
            </button>
            <button
              onClick={dismissDraft}
              className="text-[#92400e] hover:text-[#78350f] p-1 rounded-lg hover:bg-[#fde68a] transition cursor-pointer"
              title="Dismiss draft"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Full-Screen Web Application Body */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden bg-white">
        {/* Left Web Sidebar */}
        <Sidebar />

        {/* Central Screen Viewport */}
        <main id="main-content" tabIndex={-1} className="flex-1 flex flex-col min-w-0 bg-white relative overflow-hidden outline-none">
          {currentScreen === 'home' && <HomeScreen />}
          {currentScreen === 'meetings' && <MeetingsScreen />}
          {currentScreen === 'recording' && <RecordingScreen />}
          {currentScreen === 'notes' && <NotesScreen />}
          {currentScreen === 'settings' && <SettingsScreen initialTab={settingsTab} />}
        </main>
      </div>

      {/* Modals & Overlays */}
      <ImportAudioModal />
      <ModelSettingsModal />
      <AskMeetingsModal />
      <FollowUpEmailModal />
      <AboutModal />
      <DeleteConfirmModal />
      <RenameMeetingModal />
      <NameMeetingModal />
      <ConnectCalendarModal />
      <CalendarSignOutModal />
      <InterpreterConfigModal
        isOpen={isInterpreterModalOpen}
        onClose={closeInterpreterModal}
        onStart={startInterpreter}
      />

      {/* Update Notice Toast */}
      <UpdateNoticeToast />

      {/* AI Error Notification Cards */}
      <AiErrorToastHost />

      {/* Toast Notification Container */}
      <ToastHost />
    </div>
  );
};

export default App;
