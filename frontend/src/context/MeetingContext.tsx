// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { getErrorMessage, isAbortError } from '@/utils/errors';
import React, { createContext, useContext, useState, useEffect, useRef, useCallback, ReactNode } from 'react';
import {
  Meeting,
  AppSettings,
  ScreenType,
  SettingsTab,
  ToastMessage,
  TranscriptLine,
  MOMSummary,
  TranscriptionModel,
  TranscriptionEngineStatus,
  StorageStats,
  MOMTemplate,
  AudioCaptureMode,
  AUDIO_CAPTURE_MODES,
  CalendarAccount,
  CalendarProvidersConfig
} from '../types/meeting';
import { api, toTauriModelName, toCanonicalModelId } from '../services/api';
import { speechService } from '../services/speech';
import { interpreterService } from '../services/interpreter';
import {
  InterpreterConfig,
  InterpreterDiagnostics,
  InterpreterTranscriptSegment,
  SelectableInterpreterMode,
  coerceSelectableDirection,
} from '../types/interpreter';
import { upsertInterpreterSegment } from '../utils/interpreterTranscript';
import { saveMeetingSummaryLanguage } from '../lib/summary-language-preferences';
import {
  createInitialLiveTranscriptState,
  getActivePartials,
  LivePartialSegment,
  LiveTranscriptState,
  reduceSegmentFinal,
  reduceSegmentOpen,
  reduceSegmentPartial,
} from '../utils/liveTranscriptReducer';
import { getEffectiveModelForAgent } from '../utils/aiModelConfig';
import { notifyAiError, parseAiError, setAiNotificationsEnabled } from '../utils/aiErrorNotifier';

export interface NamingMeetingTarget {
  meetingId: string;
  defaultTitle: string;
  transcript: TranscriptLine[];
  duration?: string;
  shouldAutoSummarize?: boolean;
}

interface MeetingContextType {
  meetings: Meeting[];
  activeMeeting: Meeting | null;
  currentScreen: ScreenType;
  settingsTab: SettingsTab;
  searchQuery: string;
  isRecording: boolean;
  recordingTimer: number;
  liveTranscript: TranscriptLine[];
  interimTranscript: string;
  interimLine: LivePartialSegment | null;
  interimLines: LivePartialSegment[];
  audioSource: AudioCaptureMode;
  isGeneratingSummary: boolean;
  settings: AppSettings | null;
  storageStats: StorageStats | null;
  toasts: ToastMessage[];
  meetingToDelete: Meeting | null;
  meetingToRename: Meeting | null;
  transcriptionModels: TranscriptionModel[];
  activeTranscriptionModel: TranscriptionModel | null;
  engineStatus: TranscriptionEngineStatus | null;
  templates: MOMTemplate[];
  hasDraftRecovery: boolean;
  modals: {
    import: boolean;
    model: boolean;
    about: boolean;
    ask: boolean;
    email: boolean;
    delete: boolean;
    rename: boolean;
    nameMeeting: boolean;
    connectCalendar: boolean;
    calendarSignOut: boolean;
  };
  calendarAccounts: CalendarAccount[];
  isCalendarConnected: boolean;
  calendarProvidersConfig: CalendarProvidersConfig;
  calendarSignInState: {
    status: 'idle' | 'authorizing' | 'completing' | 'error' | 'success';
    provider?: 'google' | 'microsoft';
    error?: string;
  };
  hasSeenMeetingsNav: boolean;
  markMeetingsNavSeen: () => void;
  refreshCalendarAccounts: () => Promise<void>;
  startCalendarSignIn: (provider: 'google' | 'microsoft') => Promise<void>;
  cancelCalendarSignIn: () => Promise<void>;
  signOutCalendarAccount: (accountId: string) => Promise<void>;
  // Actions
  setCurrentScreen: (screen: ScreenType) => void;
  setSettingsTab: (tab: SettingsTab) => void;
  navigateToAIModelSettings: () => void;
  setSearchQuery: (query: string) => void;
  setAudioSource: (src: AudioCaptureMode) => void;
  selectMeeting: (meeting: Meeting, options?: { keepNameModal?: boolean }) => void;
  startRecording: (sourceType?: AudioCaptureMode, initialTitle?: string) => Promise<void>;
  stopRecording: () => Promise<void>;
  cancelRecording: () => Promise<void>;
  generateMom: (
    meetingId: string,
    templateIdOrName?: string,
    options?: {
      language?: string;
      forceRegenerate?: boolean;
      preferFastModel?: boolean;
      targetMeeting?: Meeting;
      silent?: boolean;
    }
  ) => Promise<MOMSummary | null>;
  generateSummaryForActive: (template?: string, language?: string, model?: string) => Promise<void>;
  cancelSummaryGeneration: () => Promise<void>;
  hasPreviousSummary: (meetingId?: string) => boolean;
  restorePreviousSummary: (meetingId?: string) => Promise<boolean>;
  updateActiveMeeting: (updates: Partial<Meeting>, silent?: boolean, targetId?: string, skipPersist?: boolean) => Promise<void>;
  updateActiveSummary: (updates: Partial<MOMSummary>) => Promise<void>;
  deleteMeeting: (id: string) => Promise<void>;
  togglePinMeeting: (id: string) => Promise<void>;
  openDeleteModal: (meeting: Meeting) => void;
  closeDeleteModal: () => void;
  openStorageFolder: (target?: string) => Promise<void>;
  purgeOldRecordings: (days: number) => Promise<void>;
  refreshStorageStats: (force?: boolean) => Promise<void>;
  confirmDeleteMeeting: () => Promise<void>;
  openRenameModal: (meeting: Meeting) => void;
  closeRenameModal: () => void;
  confirmRenameMeeting: (newTitle: string) => Promise<void>;
  meetingToName: NamingMeetingTarget | null;
  openNameMeetingModal: (target: NamingMeetingTarget) => void;
  closeNameMeetingModal: () => void;
  confirmNameMeeting: (title: string, options?: { autoSummarize?: boolean }) => Promise<void>;
  skipNameMeeting: () => Promise<void>;
  openModal: (modal: keyof MeetingContextType['modals']) => void;
  closeModal: (modal: keyof MeetingContextType['modals']) => void;
  closeAllModals: () => void;
  showToast: (title: string, subtitle?: string, type?: ToastMessage['type']) => void;
  removeToast: (id: string) => void;
  updateSettings: (updates: Partial<AppSettings>) => Promise<void>;
  refreshMeetings: () => Promise<void>;
  refreshTranscriptionModels: () => Promise<void>;
  downloadTranscriptionModel: (id: string) => Promise<void>;
  pauseTranscriptionModel: (id: string) => Promise<void>;
  resumeTranscriptionModel: (id: string) => Promise<void>;
  stopTranscriptionModel: (id: string) => Promise<void>;
  deleteTranscriptionModel: (id: string) => Promise<void>;
  selectTranscriptionModel: (id: string) => Promise<void>;
  installPythonPackages: () => Promise<void>;
  refreshTemplates: () => Promise<void>;
  createTemplate: (template: Partial<MOMTemplate>) => Promise<MOMTemplate | null>;
  updateTemplate: (id: string, updates: Partial<MOMTemplate>) => Promise<MOMTemplate | null>;
  deleteTemplate: (id: string) => Promise<boolean>;
  setDefaultTemplate: (id: string) => Promise<void>;
  recoverDraft: () => void;
  dismissDraft: () => void;
  sendDesktopNotification: (title: string, body: string) => void;
  isInterpreterModalOpen: boolean;
  isInterpreterActive: boolean;
  interpreterSessionId: string | null;
  interpreterConfig: InterpreterConfig | null;
  interpreterSegments: InterpreterTranscriptSegment[];
  interpreterDiagnostics: InterpreterDiagnostics | null;
  isInterpreterPaused: boolean;
  isIncomingMuted: boolean;
  isOutgoingMuted: boolean;
  openInterpreterModal: () => void;
  closeInterpreterModal: () => void;
  startInterpreter: (config: InterpreterConfig) => Promise<void>;
  toggleInterpreterPause: () => Promise<void>;
  toggleIncomingMute: () => Promise<void>;
  toggleOutgoingMute: () => Promise<void>;
  switchInterpreterDirection: (direction: SelectableInterpreterMode) => Promise<void>;
  updateLiveInterpreterGains: (origLevel: number, transLevel: number) => Promise<void>;
}

const MeetingContext = createContext<MeetingContextType | undefined>(undefined);

interface ModelDownloadProgressEvent {
  modelName: string;
  progress: number;
}

interface ModelDownloadCompleteEvent {
  modelName: string;
}

interface ModelDownloadErrorEvent extends ModelDownloadCompleteEvent {
  error: string;
}

interface ParakeetDownloadProgressEvent extends ModelDownloadProgressEvent {
  downloaded_mb?: number;
  total_mb?: number;
  speed_mbps?: number;
  status?: 'downloading' | 'completed' | 'cancelled';
}

interface BuiltInModelDownloadProgressEvent {
  model?: string;
  progress?: number;
  downloaded_mb?: number;
  total_mb?: number;
  speed_mbps?: number;
  status?: 'downloading' | 'completed' | 'cancelled' | 'error';
  error?: string;
}

export const MeetingProvider: React.FC<{
  children: ReactNode;
  initialModals?: Partial<MeetingContextType['modals']>;
  initialAccounts?: CalendarAccount[];
}> = ({ children, initialModals, initialAccounts }) => {
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [activeMeeting, setActiveMeeting] = useState<Meeting | null>(null);
  const [currentScreen, setCurrentScreen] = useState<ScreenType>('home');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordingTimer, setRecordingTimer] = useState<number>(0);
  const [liveTranscript, setLiveTranscript] = useState<TranscriptLine[]>([]);
  const [interimTranscript, setInterimTranscript] = useState<string>('');
  const [interimLine, setInterimLine] = useState<LivePartialSegment | null>(null);
  const [interimLines, setInterimLines] = useState<LivePartialSegment[]>([]);
  const liveReducerRef = useRef<LiveTranscriptState>(createInitialLiveTranscriptState());
  const [audioSource, setAudioSource] = useState<AudioCaptureMode>('mixed');
  const [isGeneratingSummary, setIsGeneratingSummary] = useState<boolean>(false);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [storageStats, setStorageStats] = useState<StorageStats | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [timerInterval, setTimerInterval] = useState<ReturnType<typeof setInterval> | null>(null);

  const [transcriptionModels, setTranscriptionModels] = useState<TranscriptionModel[]>([]);
  const [activeTranscriptionModel, setActiveTranscriptionModel] = useState<TranscriptionModel | null>(null);
  const [engineStatus, setEngineStatus] = useState<TranscriptionEngineStatus | null>(null);
  const [templates, setTemplates] = useState<MOMTemplate[]>([]);
  const lastModelReadyToastRef = useRef<{ [key: string]: number }>({});

  const [meetingToDelete, setMeetingToDelete] = useState<Meeting | null>(null);
  const [meetingToRename, setMeetingToRename] = useState<Meeting | null>(null);
  const [meetingToName, setMeetingToName] = useState<NamingMeetingTarget | null>(null);
  const [hasDraftRecovery, setHasDraftRecovery] = useState<boolean>(false);
  const [isInterpreterModalOpen, setIsInterpreterModalOpen] = useState<boolean>(false);
  const [isInterpreterActive, setIsInterpreterActive] = useState<boolean>(false);
  const [interpreterSessionId, setInterpreterSessionId] = useState<string | null>(null);
  const [interpreterConfig, setInterpreterConfig] = useState<InterpreterConfig | null>(null);
  const [interpreterSegments, setInterpreterSegments] = useState<InterpreterTranscriptSegment[]>([]);
  const [interpreterDiagnostics, setInterpreterDiagnostics] = useState<InterpreterDiagnostics | null>(null);
  const [isInterpreterPaused, setIsInterpreterPaused] = useState<boolean>(false);
  const [isIncomingMuted, setIsIncomingMuted] = useState<boolean>(false);
  const [isOutgoingMuted, setIsOutgoingMuted] = useState<boolean>(false);
  const activeInterpreterSessionIdRef = useRef<string | null>(null);
  const interpreterAiErrorShownRef = useRef<boolean>(false);

  const [modals, setModals] = useState({
    import: false,
    model: false,
    about: false,
    ask: false,
    email: false,
    delete: false,
    rename: false,
    nameMeeting: false,
    connectCalendar: false,
    calendarSignOut: false,
    ...(initialModals || {})
  });

  const [calendarAccounts, setCalendarAccounts] = useState<CalendarAccount[]>(initialAccounts || []);
  const [calendarProvidersConfig, setCalendarProvidersConfig] = useState<CalendarProvidersConfig>({
    googleConfigured: true,
    microsoftConfigured: true
  });
  const [calendarSignInState, setCalendarSignInState] = useState<{
    status: 'idle' | 'authorizing' | 'completing' | 'error' | 'success';
    provider?: 'google' | 'microsoft';
    error?: string;
  }>({ status: 'idle' });
  const [pendingMeetingTitle, setPendingMeetingTitle] = useState<string | null>(null);
  const [hasSeenMeetingsNav, setHasSeenMeetingsNav] = useState<boolean>(() => {
    try {
      if (typeof window !== 'undefined') {
        return localStorage.getItem('minomeet_has_seen_meetings') === 'true';
      }
    } catch {}
    return false;
  });

  const markMeetingsNavSeen = () => {
    setHasSeenMeetingsNav(true);
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem('minomeet_has_seen_meetings', 'true');
      }
    } catch {}
  };

  const refreshCalendarAccounts = async () => {
    try {
      const [accounts, config] = await Promise.all([
        api.getCalendarAccounts(),
        api.getCalendarProvidersConfig()
      ]);
      if (initialAccounts && initialAccounts.length > 0 && accounts.length === 0) {
        setCalendarAccounts(initialAccounts);
      } else {
        setCalendarAccounts(accounts);
      }
      setCalendarProvidersConfig(config);
    } catch (e) {
      console.warn('Failed to refresh calendar accounts:', e);
    }
  };

  const signInTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const cancelCalendarSignIn = async () => {
    if (calendarSignInState.status === 'completing') return;
    if (signInTimeoutRef.current) {
      clearTimeout(signInTimeoutRef.current);
      signInTimeoutRef.current = null;
    }
    setCalendarSignInState({ status: 'idle' });
    try {
      await api.cancelCalendarSignIn();
    } catch {}
  };

  const startCalendarSignIn = async (provider: 'google' | 'microsoft') => {
    const isProdBuild = process.env.NODE_ENV === 'production';
    if (provider === 'google' && !calendarProvidersConfig.googleConfigured) {
      setCalendarSignInState({
        status: 'error',
        provider,
        error: isProdBuild
          ? 'This build has no Google sign-in configured'
          : 'Google sign-in is not configured. Add MINOMEET_GOOGLE_CLIENT_ID to your environment or .env file.'
      });
      return;
    }
    if (provider === 'microsoft' && !calendarProvidersConfig.microsoftConfigured) {
      setCalendarSignInState({
        status: 'error',
        provider,
        error: isProdBuild
          ? 'This build has no Microsoft sign-in configured'
          : 'Microsoft sign-in is not configured. Add MINOMEET_MICROSOFT_CLIENT_ID to your environment or .env file.'
      });
      return;
    }

    setCalendarSignInState({ status: 'authorizing', provider });

    if (signInTimeoutRef.current) clearTimeout(signInTimeoutRef.current);
    signInTimeoutRef.current = setTimeout(() => {
      setCalendarSignInState({
        status: 'error',
        provider,
        error: 'Sign-in timed out after 3 minutes. Please try again.'
      });
      api.cancelCalendarSignIn().catch(() => {});
    }, 180000);

    try {
      const account = await api.startCalendarSignIn(provider);
      if (signInTimeoutRef.current) {
        clearTimeout(signInTimeoutRef.current);
        signInTimeoutRef.current = null;
      }
      setCalendarSignInState({ status: 'success', provider });
      setCalendarAccounts(prev => {
        const filtered = prev.filter(a => a.id !== account.id && a.provider !== account.provider);
        return [...filtered, account];
      });
      showToast('Calendar connected', `Signed in as ${account.email}`, 'success');
      // Closing through closeModal here would read the pre-update "idle" state
      // and clear the success state set above before the UI can observe it.
      setModals(prev => ({ ...prev, connectCalendar: false }));
      setCurrentScreen('meetings');
    } catch (err: unknown) {
      if (signInTimeoutRef.current) {
        clearTimeout(signInTimeoutRef.current);
        signInTimeoutRef.current = null;
      }
      const msg = getErrorMessage(err) || 'Authentication was cancelled or failed.';
      setCalendarSignInState({
        status: 'error',
        provider,
        error: msg
      });
    }
  };

  const signOutCalendarAccount = async (accountId: string) => {
    const prevAccounts = [...calendarAccounts];
    const target = calendarAccounts.find(a => a.id === accountId);
    const email = target ? target.email : 'account';
    const remaining = calendarAccounts.filter(a => a.id !== accountId);

    // Optimistic update
    setCalendarAccounts(remaining);

    try {
      await api.signOutCalendar(accountId);
      showToast(`Signed out of ${email}`, 'Account disconnected', 'info');
      if (remaining.length === 0) {
        closeModal('connectCalendar');
        closeModal('calendarSignOut');
        setCurrentScreen('home');
      }
    } catch (err: unknown) {
      // Rollback on failure
      setCalendarAccounts(prevAccounts);
      showToast('Failed to sign out', getErrorMessage(err) || 'Unknown error', 'error');
    }
  };

  // Sync AI error toast popup preference with user notifications setting
  useEffect(() => {
    setAiNotificationsEnabled(settings?.notifications !== false);
  }, [settings?.notifications]);

  // Meeting reminders check
  useEffect(() => {
    if (!settings?.calendarPreferences?.remindersEnabled || !settings?.notifications || calendarAccounts.length === 0) {
      return;
    }
    const leadTimeMin = settings.calendarPreferences.reminderLeadTimeMinutes || 5;
    const notifiedEvents = new Set<string>();

    const checkReminders = async () => {
      try {
        const now = new Date();
        const lookahead = new Date(now.getTime() + (leadTimeMin + 2) * 60 * 1000);
        const events = await api.fetchCalendarEvents(now.toISOString(), lookahead.toISOString());
        for (const ev of events) {
          if (ev.isAllDay || ev.status === 'cancelled') continue;
          if (notifiedEvents.has(ev.id)) continue;
          const start = new Date(ev.start);
          const diffMin = Math.round((start.getTime() - now.getTime()) / (60 * 1000));
          if (diffMin >= 0 && diffMin <= leadTimeMin) {
            notifiedEvents.add(ev.id);
            sendDesktopNotification(
              `Upcoming Meeting: ${ev.title}`,
              `Starts in ${diffMin === 0 ? 'less than a minute' : `${diffMin} minute${diffMin === 1 ? '' : 's'}`}`
            );
          }
        }
      } catch {}
    };

    const interval = setInterval(checkReminders, 60 * 1000);
    checkReminders();
    return () => clearInterval(interval);
  }, [settings?.calendarPreferences?.remindersEnabled, settings?.calendarPreferences?.reminderLeadTimeMinutes, settings?.notifications, calendarAccounts.length]);

  // Initial load
  useEffect(() => {
    refreshMeetings();
    loadSettings();
    refreshTranscriptionModels();
    refreshTemplates();
    refreshCalendarAccounts();
  }, []);

  // Enforce Clean Light Theme permanently across entire application
  useEffect(() => {
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      root.classList.remove('dark');
      root.setAttribute('data-theme', 'light');
    }
  }, []);

  // Auto-save draft transcript to localStorage every 30s during recording
  useEffect(() => {
    if (!isRecording || liveTranscript.length === 0) return;
    const saveInterval = setInterval(() => {
      try {
        localStorage.setItem('minomeet_draft', JSON.stringify({
          transcript: liveTranscript,
          timer: recordingTimer,
          savedAt: new Date().toISOString()
        }));
      } catch (e) {
        console.warn('Draft auto-save failed:', e);
      }
    }, 30000);
    return () => clearInterval(saveInterval);
  }, [isRecording, liveTranscript, recordingTimer]);

  // Check for draft recovery on mount
  useEffect(() => {
    try {
      const draft = localStorage.getItem('minomeet_draft');
      if (draft) {
        const parsed = JSON.parse(draft);
        if (parsed.transcript && parsed.transcript.length > 0) {
          setHasDraftRecovery(true);
        }
      }
    } catch (e) {
      localStorage.removeItem('minomeet_draft');
    }
  }, []);

  const recoverDraft = () => {
    try {
      const draft = localStorage.getItem('minomeet_draft');
      if (draft) {
        const parsed = JSON.parse(draft);
        if (parsed.transcript && parsed.transcript.length > 0) {
          const m = String(Math.floor((parsed.timer || 0) / 60)).padStart(2, '0');
          const s = String((parsed.timer || 0) % 60).padStart(2, '0');
          api.createMeeting({
            title: `Recovered Draft ${new Date(parsed.savedAt || Date.now()).toISOString().slice(0, 10)}`,
            transcript: parsed.transcript,
            duration: `${m}:${s}`,
            autoSummarize: false
          }).then(newMeeting => {
            setMeetings(prev => [newMeeting, ...prev]);
            setActiveMeeting(newMeeting);
            setCurrentScreen('notes');
            showToast('Draft recovered!', `${parsed.transcript.length} transcript segments restored.`, 'success');
            localStorage.removeItem('minomeet_draft');
            setHasDraftRecovery(false);
          });
        }
      }
    } catch (e) {
      showToast('Recovery failed', 'Could not recover draft.', 'error');
      localStorage.removeItem('minomeet_draft');
      setHasDraftRecovery(false);
    }
  };

  const dismissDraft = () => {
    localStorage.removeItem('minomeet_draft');
    setHasDraftRecovery(false);
  };

  const refreshMeetings = async () => {
    try {
      const data = await api.getMeetings();
      setMeetings(data);
      if (data.length > 0) {
        if (!activeMeeting) {
          setActiveMeeting(data[0]);
        } else {
          const match = data.find(m => m.id === activeMeeting.id);
          if (match) {
            setActiveMeeting(prev => {
              if (!prev || prev.id !== match.id) return prev;
              const reconciledSummary = match.summary || prev.summary;
              return {
                ...prev,
                ...match,
                transcript: (match.transcript && match.transcript.length > 0) ? match.transcript : prev.transcript,
                summary: reconciledSummary,
                summaryStatus: reconciledSummary ? 'completed' : prev.summaryStatus
              };
            });
          }
        }
      }
    } catch (err) {
      console.error('Failed to load meetings:', err);
    }
  };

  const loadSettings = async () => {
    try {
      const res = await api.getSettings();
      setSettings(res.settings);
      if (res.storageStats) {
        setStorageStats(res.storageStats);
      }
      if (res.settings && typeof res.settings.autoDeleteRecordingsDays === 'number' && res.settings.autoDeleteRecordingsDays > 0) {
        api.purgeRecordings(res.settings.autoDeleteRecordingsDays).catch(err => {
          console.warn('[MeetingContext] auto-purge on startup error:', err);
        });
      }
    } catch (err) {
      console.error('Failed to load settings:', err);
    }
  };

  const refreshStorageStats = async (force = false) => {
    try {
      const stats = await api.getStorageStats(force);
      setStorageStats(stats);
    } catch (err) {
      console.error('Failed to load storage stats:', err);
    }
  };

  const refreshTranscriptionModels = async () => {
    try {
      const { models, activeModel } = await api.getTranscriptionModels();
      setTranscriptionModels(models);
      setActiveTranscriptionModel(activeModel);

      const status = await api.getTranscriptionEngineStatus();
      setEngineStatus(status);
    } catch (err) {
      console.error('Failed to load transcription models:', err);
    }
  };

  // Register Tauri event listeners once (empty dependency array)
  useEffect(() => {
    const unlisteners: Array<() => void> = [];

    const setupTauriListeners = async () => {
      if (typeof window === 'undefined' || !window.__TAURI_INTERNALS__) return;
      try {
        const { listen } = await import('@tauri-apps/api/event');

        const calendarProgressListener = await listen<{
          provider: 'google' | 'microsoft';
          phase: 'completing';
        }>('calendar-sign-in-progress', (event) => {
          const { provider, phase } = event.payload || {};
          if (phase !== 'completing' || !provider) return;
          if (signInTimeoutRef.current) {
            clearTimeout(signInTimeoutRef.current);
            signInTimeoutRef.current = null;
          }
          setCalendarSignInState((current) => {
            if (current.status !== 'authorizing' || current.provider !== provider) return current;
            return { status: 'completing', provider };
          });
        });
        unlisteners.push(calendarProgressListener);

        // 1. Whisper progress
        const u1 = await listen<ModelDownloadProgressEvent>('model-download-progress', (event) => {
          const { modelName, progress } = event.payload;
          const canonical = toCanonicalModelId(modelName);
          try {
            if (typeof window !== 'undefined') {
              localStorage.setItem(`minomeet_download_state_${canonical}`, JSON.stringify({
                status: 'downloading',
                downloadProgress: progress,
                downloadSpeed: '12.5 MB/s'
              }));
            }
          } catch {}
          setTranscriptionModels(prev =>
            prev.map(m => {
              if (toCanonicalModelId(m.id) === canonical || m.id === modelName || toTauriModelName(m.id) === modelName || m.fileName === modelName) {
                return {
                  ...m,
                  id: canonical,
                  status: 'downloading',
                  downloadProgress: progress,
                  downloadSpeed: '12.5 MB/s'
                };
              }
              return m;
            })
          );
        });
        unlisteners.push(u1);

        // 2. Whisper complete
        const u2 = await listen<ModelDownloadCompleteEvent>('model-download-complete', (event) => {
          const { modelName } = event.payload;
          handleModelDownloaded(modelName);
        });
        unlisteners.push(u2);

        // 3. Whisper error
        const u3 = await listen<ModelDownloadErrorEvent>('model-download-error', (event) => {
          const { modelName, error } = event.payload;
          handleModelDownloadError(modelName, error);
        });
        unlisteners.push(u3);

        // 4. Parakeet progress
        const u4 = await listen<ParakeetDownloadProgressEvent>('parakeet-model-download-progress', (event) => {
          const { modelName, progress, downloaded_mb, total_mb, speed_mbps } = event.payload;
          const canonical = toCanonicalModelId(modelName);
          const speed = speed_mbps ? `${speed_mbps.toFixed(1)} MB/s` : undefined;
          try {
            if (typeof window !== 'undefined') {
              localStorage.setItem(`minomeet_download_state_${canonical}`, JSON.stringify({
                status: 'downloading',
                downloadProgress: progress,
                downloadedMB: downloaded_mb,
                totalMB: total_mb,
                downloadSpeed: speed
              }));
            }
          } catch {}
          setTranscriptionModels(prev =>
            prev.map(m => {
              if (toCanonicalModelId(m.id) === canonical || m.id === modelName || toTauriModelName(m.id) === modelName || m.fileName === modelName) {
                return {
                  ...m,
                  id: canonical,
                  status: 'downloading',
                  downloadProgress: progress,
                  downloadedMB: downloaded_mb,
                  totalMB: total_mb,
                  downloadSpeed: speed
                };
              }
              return m;
            })
          );
        });
        unlisteners.push(u4);

        // 5. Parakeet complete
        const u5 = await listen<ModelDownloadCompleteEvent>('parakeet-model-download-complete', (event) => {
          const { modelName } = event.payload;
          handleModelDownloaded(modelName);
        });
        unlisteners.push(u5);

        // 6. Parakeet error
        const u6 = await listen<ModelDownloadErrorEvent>('parakeet-model-download-error', (event) => {
          const { modelName, error } = event.payload;
          handleModelDownloadError(modelName, error);
        });
        unlisteners.push(u6);

        // 7. Built-in AI summary model download progress & completion
        const u7 = await listen<BuiltInModelDownloadProgressEvent>('builtin-ai-download-progress', (event) => {
          const { status, model } = event.payload || {};
          if (status === 'completed') {
            loadSettings();
            showToast('AI Model Ready', `Model ${model || 'Neural Engine'} is ready for meeting summaries.`, 'success');
          }
        });
        unlisteners.push(u7);
      } catch (e) {
        console.warn('[MeetingContext] Error setting up Tauri listeners:', e);
      }
    };

    setupTauriListeners();

    return () => {
      unlisteners.forEach(u => {
        try { u(); } catch {}
      });
    };
  }, []);

  const handleModelDownloaded = async (modelName: string) => {
    const canonical = toCanonicalModelId(modelName);
    try {
      if (typeof window !== 'undefined') {
        localStorage.removeItem(`minomeet_download_state_${canonical}`);
      }
    } catch {}
    const now = Date.now();
    const lastTime = lastModelReadyToastRef.current[modelName] || 0;
    if (now - lastTime > 4000) {
      lastModelReadyToastRef.current[modelName] = now;
      showToast('Model Ready!', `${modelName} downloaded and ready for offline use.`, 'success');
    }
    await refreshTranscriptionModels();
  };

  const handleModelDownloadError = (modelName: string, error: string) => {
    const canonical = toCanonicalModelId(modelName);
    try {
      if (typeof window !== 'undefined') {
        localStorage.removeItem(`minomeet_download_state_${canonical}`);
      }
    } catch {}
    showToast('Download failed', `${modelName}: ${error || 'Unknown error'}`, 'error');
    setTranscriptionModels(prev =>
      prev.map(m => {
        if (toCanonicalModelId(m.id) === canonical || m.id === modelName || toTauriModelName(m.id) === modelName || m.fileName === modelName) {
          return { ...m, status: 'error', errorMessage: error, downloadProgress: 0 };
        }
        return m;
      })
    );
  };

  const downloadTranscriptionModel = async (id: string) => {
    const canonical = toCanonicalModelId(id);
    try {
      showToast('Download started', `Downloading model weights to local storage…`, 'info');
      try {
        if (typeof window !== 'undefined') {
          localStorage.setItem(`minomeet_download_state_${canonical}`, JSON.stringify({
            status: 'downloading',
            downloadProgress: 0
          }));
        }
      } catch {}
      setTranscriptionModels(prev =>
        prev.map(m => toCanonicalModelId(m.id) === canonical ? { ...m, status: 'downloading', downloadProgress: 0, errorMessage: undefined } : m)
      );

      await api.downloadTranscriptionModel(id);
      await handleModelDownloaded(id);
    } catch (err: unknown) {
      handleModelDownloadError(id, getErrorMessage(err) || 'Download failed');
    }
  };

  const pauseTranscriptionModel = async (id: string) => {
    const canonical = toCanonicalModelId(id);
    try {
      await api.pauseTranscriptionModel(id);
      setTranscriptionModels(prev =>
        prev.map(m => toCanonicalModelId(m.id) === canonical ? { ...m, status: 'paused' } : m)
      );
      showToast('Download Paused', 'Model download paused.', 'info');
    } catch (err: unknown) {
      showToast('Failed to pause download', getErrorMessage(err), 'error');
    }
  };

  const resumeTranscriptionModel = async (id: string) => {
    const canonical = toCanonicalModelId(id);
    try {
      await api.resumeTranscriptionModel(id);
      setTranscriptionModels(prev =>
        prev.map(m => toCanonicalModelId(m.id) === canonical ? { ...m, status: 'downloading' } : m)
      );
      showToast('Download Resumed', 'Model download resumed.', 'info');
    } catch (err: unknown) {
      showToast('Failed to resume download', getErrorMessage(err), 'error');
    }
  };

  const stopTranscriptionModel = async (id: string) => {
    const canonical = toCanonicalModelId(id);
    try {
      await api.stopTranscriptionModel(id);
      setTranscriptionModels(prev =>
        prev.map(m => toCanonicalModelId(m.id) === canonical ? { ...m, status: 'not_downloaded', downloadProgress: 0, downloadSpeed: undefined } : m)
      );
      showToast('Download Stopped', 'Model download stopped and partial weights cleaned up.', 'info');
    } catch (err: unknown) {
      showToast('Failed to stop download', getErrorMessage(err), 'error');
    }
  };

  const deleteTranscriptionModel = async (id: string) => {
    const canonical = toCanonicalModelId(id);
    try {
      await api.deleteTranscriptionModel(id);
      showToast('Model cache cleared', 'Weights removed from local disk.', 'info');
      await refreshTranscriptionModels();
    } catch (err: unknown) {
      showToast('Failed to delete model', getErrorMessage(err), 'error');
    }
  };

  const selectTranscriptionModel = async (id: string) => {
    try {
      const active = await api.selectTranscriptionModel(id);
      setActiveTranscriptionModel(active);
      if (settings) {
        setSettings({ ...settings, transcriptionEngine: active.name });
      }
      showToast('Transcription Engine Selected', active.name, 'success');
      await refreshTranscriptionModels();
    } catch (err: unknown) {
      showToast('Failed to select model', getErrorMessage(err), 'error');
    }
  };

  const installPythonPackages = async () => {
    try {
      showToast('Installing AI Packages…', 'Installing openai-whisper, torch, torchaudio, and ffmpeg-python', 'info');
      const res = await api.installPythonPackages();
      if (res.success) {
        showToast('Packages Installed Successfully!', 'OpenAI Whisper & PyTorch ready.', 'success');
      } else {
        showToast('Installation Note', res.output || 'Check terminal output', 'info');
      }
      await refreshTranscriptionModels();
    } catch (err: unknown) {
      showToast('Installation error', getErrorMessage(err), 'error');
    }
  };

  const showToast = (title: string, subtitle = '', type: ToastMessage['type'] = 'success') => {
    if (settings?.notifications === false) return;
    const id = 'toast-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    setToasts(prev => [...prev, { id, title, subtitle, type }]);
    setTimeout(() => {
      removeToast(id);
    }, 3500);
  };

  const removeToast = (id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  };

  const openModal = (modal: keyof typeof modals) => {
    setModals(prev => ({ ...prev, [modal]: true }));
  };

  const closeModal = (modal: keyof typeof modals) => {
    if (modal === 'connectCalendar') {
      if (calendarSignInState.status === 'completing') return;
      if (calendarSignInState.status === 'authorizing') {
        cancelCalendarSignIn();
      } else {
        setCalendarSignInState({ status: 'idle' });
      }
    }
    setModals(prev => ({ ...prev, [modal]: false }));
  };

  const closeAllModals = () => {
    if (calendarSignInState.status === 'completing') return;
    if (calendarSignInState.status === 'authorizing') {
      cancelCalendarSignIn();
    } else {
      setCalendarSignInState({ status: 'idle' });
    }
    setModals({
      import: false,
      model: false,
      about: false,
      ask: false,
      email: false,
      delete: false,
      rename: false,
      nameMeeting: false,
      connectCalendar: false,
      calendarSignOut: false
    });
    setMeetingToDelete(null);
    setMeetingToRename(null);
    setMeetingToName(null);
  };

  const selectMeeting = (meeting: Meeting, options?: { keepNameModal?: boolean }) => {
    setActiveMeeting(meeting);
    setCurrentScreen('notes');
    if (!options?.keepNameModal) {
      closeAllModals();
    } else {
      setModals(prev => ({
        ...prev,
        import: false,
        model: false,
        about: false,
        ask: false,
        email: false,
        delete: false,
        rename: false,
        connectCalendar: false,
        calendarSignOut: false
      }));
      setMeetingToDelete(null);
      setMeetingToRename(null);
    }

    // Fetch full meeting to ensure complete transcripts, summary, and duration are up to date
    if (!meeting.transcript || meeting.transcript.length === 0) {
      // Reload full meeting from api.getMeeting if transcript is empty or needs reconciliation
    }
    const shouldFetch = (!meeting.transcript || meeting.transcript.length === 0) || !meeting.summary || !meeting.duration || meeting.duration === '00:00';
    if (shouldFetch) {
      api.getMeeting(meeting.id).then(fullMeeting => {
        if (fullMeeting) {
          setActiveMeeting(prev => {
            if (!prev || prev.id !== meeting.id) return prev;
            const reconciledTranscript = (fullMeeting.transcript && fullMeeting.transcript.length > 0)
              ? fullMeeting.transcript
              : prev.transcript;
            const reconciledDuration = (fullMeeting.duration && fullMeeting.duration !== '00:00')
              ? fullMeeting.duration
              : prev.duration;
            const reconciledSummary = fullMeeting.summary || prev.summary || meeting.summary;
            const isCustom = prev.title && prev.title !== 'Meeting' && prev.title !== 'Untitled Meeting' && !prev.title.startsWith('Meeting 202');
            const finalTitle = isCustom ? prev.title : fullMeeting.title;
            return {
              ...prev,
              ...fullMeeting,
              title: finalTitle,
              transcript: reconciledTranscript,
              duration: reconciledDuration,
              summary: reconciledSummary,
              summaryStatus: reconciledSummary ? 'completed' : prev.summaryStatus
            };
          });
          setMeetings(prev => {
            const exists = prev.some(m => m.id === meeting.id);
            if (!exists) {
              return [fullMeeting, ...prev];
            }
            return prev.map(m => {
              if (m.id !== meeting.id) return m;
              const isCustom = m.title && m.title !== 'Meeting' && m.title !== 'Untitled Meeting' && !m.title.startsWith('Meeting 202');
              const finalTitle = isCustom ? m.title : fullMeeting.title;
              return {
                ...m,
                ...fullMeeting,
                title: finalTitle,
                transcript: (fullMeeting.transcript && fullMeeting.transcript.length > 0) ? fullMeeting.transcript : m.transcript,
                duration: (fullMeeting.duration && fullMeeting.duration !== '00:00') ? fullMeeting.duration : m.duration,
                summary: fullMeeting.summary || m.summary,
                summaryStatus: (fullMeeting.summary || m.summary) ? 'completed' : m.summaryStatus
              };
            });
          });
        }
      }).catch(err => console.warn('[MeetingContext] Failed to load full meeting:', err));
    }
  };

  const openInterpreterModal = () => setIsInterpreterModalOpen(true);
  const closeInterpreterModal = () => setIsInterpreterModalOpen(false);

  useEffect(() => {
    if (!isInterpreterActive || !interpreterSessionId) return;
    let disposed = false;
    let unlistenTranscript: (() => void) | undefined;
    let unlistenDiag: (() => void) | undefined;
    (async () => {
      try {
        const { listen } = await import('@tauri-apps/api/event');
        const cleanup = await listen<{ segment: InterpreterTranscriptSegment }>(
          'interpreter-transcript',
          (event) => {
            const seg = event.payload?.segment;
            if (!seg) return;
            if (seg.translationStatus === 'failed' && !interpreterAiErrorShownRef.current) {
              interpreterAiErrorShownRef.current = true;
              notifyAiError({
                feature: 'Translation',
                code: 'provider_error',
                message: 'Real-time translation failed. Original recording continues.',
              });
            }
            setInterpreterSegments((prev) =>
              upsertInterpreterSegment(prev, seg, activeInterpreterSessionIdRef.current)
            );
          }
        );
        const cleanupDiag = await listen<InterpreterDiagnostics>(
          'interpreter-diagnostics',
          (event) => {
            if (event.payload) {
              setInterpreterDiagnostics(event.payload);
            }
          }
        );
        if (disposed) {
          cleanup();
          cleanupDiag();
        } else {
          unlistenTranscript = cleanup;
          unlistenDiag = cleanupDiag;
        }
      } catch {}
    })();
    return () => {
      disposed = true;
      unlistenTranscript?.();
      unlistenDiag?.();
    };
  }, [isInterpreterActive, interpreterSessionId]);

  const startInterpreter = async (config: InterpreterConfig) => {
    interpreterAiErrorShownRef.current = false;
    setInterpreterSegments([]);
    setInterpreterDiagnostics(null);
    setInterpreterConfig(config);
    setIsInterpreterPaused(false);
    setIsIncomingMuted(false);
    setIsOutgoingMuted(false);

    try {
      const safeDir = coerceSelectableDirection(config.direction);
      const normalizedConfig: InterpreterConfig = {
        ...config,
        direction: safeDir,
        enableIncomingVoice: safeDir === 'incoming' ? config.enableIncomingVoice : false,
        enableOutgoingVoice: false,
      };
      const sid = await interpreterService.startSession(null, normalizedConfig);
      activeInterpreterSessionIdRef.current = sid;
      setInterpreterSessionId(sid);
      setInterpreterConfig(normalizedConfig);
      setIsInterpreterActive(true);
      await startRecording('mixed', config.meetingName || undefined);
      const modeLabel =
        safeDir === 'subtitles_only'
          ? 'Subtitles Only'
          : 'Incoming Only (Voice + Subtitles)';
      showToast(
        'AI Interpreter (Beta) Active',
        `${config.participantLanguage.toUpperCase()} \u2192 ${config.myLanguage.toUpperCase()} (${modeLabel})`,
        'success'
      );
    } catch (e: unknown) {
      activeInterpreterSessionIdRef.current = null;
      setInterpreterSessionId(null);
      setIsInterpreterActive(false);
      setIsIncomingMuted(false);
      setIsOutgoingMuted(false);
      setInterpreterDiagnostics(null);
      await interpreterService.stopSession().catch(() => {});
      const parsed = parseAiError(getErrorMessage(e) || String(e));
      notifyAiError({
        feature: 'AI Interpreter',
        code: parsed.code,
        message: parsed.message,
      });
      throw e;
    }
  };

  const toggleInterpreterPause = async () => {
    const next = !isInterpreterPaused;
    if (next) await interpreterService.pauseTranslation();
    else await interpreterService.resumeTranslation();
    setIsInterpreterPaused(next);
  };

  const toggleIncomingMute = async () => {
    const next = !isIncomingMuted;
    await interpreterService.setMute(next, undefined);
    setIsIncomingMuted(next);
  };

  const toggleOutgoingMute = async () => {
    const next = !isOutgoingMuted;
    await interpreterService.setMute(undefined, next);
    setIsOutgoingMuted(next);
  };

  const switchInterpreterDirection = async (direction: SelectableInterpreterMode) => {
    const safeDir = coerceSelectableDirection(direction);
    await interpreterService.setDirection(safeDir);
    setInterpreterConfig((prev) =>
      prev
        ? {
            ...prev,
            direction: safeDir,
            enableIncomingVoice: safeDir === 'incoming',
            enableOutgoingVoice: false,
          }
        : prev
    );
  };

  const updateLiveInterpreterGains = async (origLevel: number, transLevel: number) => {
    const cfg = interpreterConfig;
    const master = cfg?.masterVolume ?? 1.0;
    const ducking = cfg?.audioDucking ?? true;
    setInterpreterConfig((prev) =>
      prev
        ? {
            ...prev,
            incomingOriginalVolume: origLevel,
            incomingTranslatedVolume: transLevel,
          }
        : prev
    );
    await interpreterService.updateGains(origLevel, transLevel, master, ducking);
  };

  const recordingStartInFlightRef = useRef(false);
  const recordingStopInFlightRef = useRef(false);
  const timerIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearRecordingTimer = () => {
    if (timerIntervalRef.current) {
      clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (timerInterval) {
      clearInterval(timerInterval);
    }
    setTimerInterval(null);
  };

  const startRecording = async (sourceType?: AudioCaptureMode, initialTitle?: string) => {
    if (recordingStartInFlightRef.current || recordingStopInFlightRef.current) {
      return;
    }
    recordingStartInFlightRef.current = true;
    setPendingMeetingTitle(initialTitle || null);
    const chosenSource = sourceType || settings?.defaultAudioSource || 'mixed';
    setAudioSource(chosenSource);
    liveReducerRef.current = createInitialLiveTranscriptState();
    setLiveTranscript([]);
    setInterimTranscript('');
    setInterimLine(null);
    setInterimLines([]);
    setRecordingTimer(0);
    setIsRecording(true);
    setCurrentScreen('recording');
    closeAllModals();

    clearRecordingTimer();
    const interval = setInterval(() => {
      if (!speechService.getIsPaused()) {
        setRecordingTimer(t => t + 1);
      }
    }, 1000);
    timerIntervalRef.current = interval;
    setTimerInterval(interval);

    let captureRes: { success: boolean; hasSystemAudio: boolean };
    try {
      await speechService.setAudioSource(chosenSource).catch(() => {});
      captureRes = await speechService.startCapture(
        (line, meta) => {
          const next = reduceSegmentFinal(liveReducerRef.current, {
            segmentId: line.id,
            sequenceId: line.sequenceId ?? 0,
            revision: meta?.revision ?? line.revision,
            text: line.text,
            time: line.time,
            startMs: line.startMs,
            endMs: line.endMs,
            source: meta?.source ?? line.source,
            replaced: meta?.replaced,
            mergedFromSegmentId: meta?.mergedFromSegmentId,
          });
          liveReducerRef.current = next;
          setLiveTranscript(next.lines);
          setInterimLines(getActivePartials(next));
          setInterimLine(next.partial);
          setInterimTranscript(next.partial ? next.partial.text : '');
        },
        chosenSource,
        undefined,
        (interim, meta) => {
          if (!interim && !meta) {
            return;
          }
          const segId = meta?.segmentId || 'live-interim';
          const seq = meta?.sequenceId ?? 0;
          const next = meta?.opened
            ? reduceSegmentOpen(liveReducerRef.current, {
                segmentId: segId,
                sequenceId: seq,
                revision: meta.revision,
                displayTime: meta.time,
                source: meta.source,
              })
            : reduceSegmentPartial(liveReducerRef.current, {
                segmentId: segId,
                sequenceId: seq,
                revision: meta?.revision,
                text: interim,
                time: meta?.time,
                source: meta?.source,
                allowImplicitOpen: true,
              });
          liveReducerRef.current = next;
          setInterimLines(getActivePartials(next));
          setInterimLine(next.partial);
          setInterimTranscript(next.partial ? next.partial.text : interim);
        },
        {
          sourceType: chosenSource,
          deviceId: settings?.selectedMicDeviceId,
          systemDeviceId: settings?.selectedSystemDeviceId,
          noiseSuppression: settings?.noiseSuppression,
          echoCancellation: settings?.echoCancellation,
          autoGainControl: settings?.autoGainControl,
          audioFormat: settings?.audioFormat,
          audioBitrate: settings?.audioBitrate,
          sampleRate: settings?.sampleRate
        }
      );
    } catch (err: unknown) {
      clearRecordingTimer();
      setIsRecording(false);
      setCurrentScreen('home');
      showToast('Failed to start recording', getErrorMessage(err) || 'Could not start microphone capture', 'error');
      throw err;
    } finally {
      recordingStartInFlightRef.current = false;
    }

    if (!captureRes?.success) {
      clearRecordingTimer();
      setIsRecording(false);
      setCurrentScreen('home');
      return;
    }

    if (chosenSource === 'mixed') {
      if (captureRes?.hasSystemAudio) {
        showToast('Parakeet Real-Time Engine Active', 'Streaming live speech & mixed meeting audio (<50ms latency)', 'success');
      } else {
        showToast('Parakeet Real-Time Active', 'Streaming live transcript in real-time', 'info');
      }
    } else if (chosenSource === 'system') {
      showToast('System Audio Capture Active', 'Capturing meeting audio stream', 'info');
    } else {
      showToast('Microphone Active', 'Capturing local voice', 'info');
    }
    sendDesktopNotification('Minomeet Recording Active', 'Live speech transcription in progress…');
  };

  const stopRecording = async () => {
    if (recordingStopInFlightRef.current) {
      return;
    }
    recordingStopInFlightRef.current = true;
    clearRecordingTimer();
    let audioBlob: Blob | null = null;
    try {
      audioBlob = await speechService.stopCapture();
      if (isInterpreterActive) {
        await interpreterService.stopSession().catch((e) => {
          console.warn('Interpreter stop error:', e);
        });
        setIsInterpreterActive(false);
        setIsInterpreterPaused(false);
        setIsIncomingMuted(false);
        setIsOutgoingMuted(false);
        setInterpreterSessionId(null);
      }
    } finally {
      recordingStopInFlightRef.current = false;
    }
    setIsRecording(false);
    setInterimTranscript('');
    setInterimLine(null);
    setInterimLines([]);

    const m = String(Math.floor(recordingTimer / 60)).padStart(2, '0');
    const s = String(recordingTimer % 60).padStart(2, '0');
    const duration = `${m}:${s}`;

    // Store finals only; partials are never persisted to database.
    const drainedLines = liveReducerRef.current.lines.filter((l) => !l.isPartial);
    const finalVisible = liveTranscript.filter((l) => !l.isPartial);
    const lines = drainedLines.length > 0 ? drainedLines : (finalVisible.length > 0 ? finalVisible : [
      { id: 't-default-1', time: '00:04', speaker: 'Speaker', text: 'Meeting discussion session concluded.' }
    ]);

    try {
      let audioPath: string | undefined = undefined;
      if (settings?.saveAudio && audioBlob && audioBlob.size > 0) {
        try {
          const ext = (settings?.audioFormat || 'mp4').toLowerCase();
          const timestamp = new Date().toISOString().replace(/[^\d]/g, '').slice(0, 15);
          const filename = `recording_${timestamp}.${ext}`;
          const file = new File([audioBlob], filename, { type: audioBlob.type });
          const uploadRes = await api.uploadAudio(file);
          audioPath = uploadRes.filePath;
        } catch (uploadErr) {
          console.warn('Could not persist audio recording to disk:', uploadErr);
        }
      }

      if (!audioPath && speechService.lastRecordingFolder) {
        audioPath = speechService.lastRecordingFolder;
      }

      const interpreterSummaryLang =
        activeInterpreterSessionIdRef.current && interpreterConfig
          ? interpreterConfig.summaryLanguage || interpreterConfig.myLanguage
          : null;
      const shouldAutoSummarize =
        (settings?.autoSummaryOnConclude ?? settings?.autoSummary ?? true) &&
        (!activeInterpreterSessionIdRef.current ||
          interpreterConfig?.generateMeetingSummary !== false);
      const defaultTitle = `Meeting ${new Date().toISOString().slice(0, 10)}_${m}-${s}`;
      const titleToUse = pendingMeetingTitle || defaultTitle;
      setPendingMeetingTitle(null);

      const newMeeting = await api.createMeeting({
        title: titleToUse,
        transcript: lines,
        duration,
        audioPath,
        autoSummarize: false,
        template: settings?.defaultTemplate,
        language: interpreterSummaryLang || settings?.defaultLanguage
      });

      if (activeInterpreterSessionIdRef.current) {
        const sid = activeInterpreterSessionIdRef.current;
        activeInterpreterSessionIdRef.current = null;
        await interpreterService.attachMeeting(sid, newMeeting.id).catch((e) => {
          console.warn('Failed to attach interpreter session:', e);
        });
        if (interpreterSummaryLang) {
          await saveMeetingSummaryLanguage(newMeeting.id, interpreterSummaryLang).catch((e) => {
            console.warn('Failed to pin interpreter summary language:', e);
          });
        }
      }

      if (!shouldAutoSummarize) {
        newMeeting.summaryStatus = 'not_generated';
        try {
          await api.updateMeeting(newMeeting.id, { summaryStatus: 'not_generated' });
        } catch (e) {}
      }

      setMeetings(prev => [newMeeting, ...prev]);
      setActiveMeeting(newMeeting);
      await refreshStorageStats();
      localStorage.removeItem('minomeet_draft');

      const askToName = settings?.askToNameMeetings !== false;
      if (askToName) {
        showToast('Transcription Complete', 'Give your meeting a title or use AI to suggest one.', 'info');
        setMeetingToName({
          meetingId: newMeeting.id,
          defaultTitle: titleToUse,
          transcript: lines,
          duration,
          shouldAutoSummarize
        });
        openModal('nameMeeting');
      } else {
        setCurrentScreen('notes');
        showToast('Recording saved successfully!', `${lines.length} transcript segments captured.${audioPath ? ' Audio file saved.' : ''}`, 'success');
        sendDesktopNotification('Meeting Saved Successfully', `Recorded ${duration} with ${lines.length} transcript lines.`);

        // Trigger AI Minutes of Meeting generation with live progress animation
        if (shouldAutoSummarize && lines.length > 0) {
          setIsGeneratingSummary(true);
          try {
            const summary = await api.summarize({
              transcript: newMeeting.transcript,
              title: newMeeting.title,
              template: settings?.defaultTemplate || 'Standard Meeting Notes & MOM',
              language: settings?.defaultLanguage || 'English',
              agentId: 'mom_synthesis'
            });

            const updated = await api.updateMeeting(newMeeting.id, { summary, summaryStatus: 'completed' });
            setActiveMeeting(updated);
            setMeetings(prev => prev.map(m => m.id === updated.id ? updated : m));
            showToast('Summary generated successfully!', 'Your meeting minutes are ready.', 'success');
            sendDesktopNotification('AI Minutes of Meeting Ready', `Summary generated for "${newMeeting.title}"`);
          } catch (sumErr: unknown) {
            console.error('Auto summary generation error:', sumErr);
            showToast('Summary Notice', getErrorMessage(sumErr) || 'Could not generate summary.', 'warning');
          } finally {
            setIsGeneratingSummary(false);
          }
        }
      }
    } catch (err: unknown) {
      showToast('Failed to save meeting', getErrorMessage(err), 'error');
    }
  };

  const cancelRecording = async () => {
    if (recordingStopInFlightRef.current) {
      return;
    }
    recordingStopInFlightRef.current = true;
    clearRecordingTimer();
    liveReducerRef.current = createInitialLiveTranscriptState();
    setIsRecording(false);
    setLiveTranscript([]);
    setInterimTranscript('');
    setInterimLine(null);
    setInterimLines([]);
    setRecordingTimer(0);
    setCurrentScreen('home');
    try {
      await speechService.stopCapture();
      if (isInterpreterActive) {
        activeInterpreterSessionIdRef.current = null;
        setIsInterpreterActive(false);
        setIsInterpreterPaused(false);
        setIsIncomingMuted(false);
        setIsOutgoingMuted(false);
        setInterpreterSessionId(null);
        await interpreterService.stopSession().catch(() => {});
      }
    } finally {
      recordingStopInFlightRef.current = false;
    }
    showToast('Recording cancelled', '', 'info');
  };

  const navigateToAIModelSettings = useCallback(() => {
    setSettingsTab('model');
    setCurrentScreen('settings');
    closeModal('model');
    closeModal('ask');
    closeModal('email');
  }, []);

  const previousSummaryMapRef = useRef<Record<string, MOMSummary>>({});
  const [previousSummaryRevision, setPreviousSummaryRevision] = useState(0);

  const hasPreviousSummary = useCallback(
    (meetingId?: string) => {
      const id = meetingId || activeMeeting?.id;
      if (!id) return false;
      void previousSummaryRevision;
      return Boolean(previousSummaryMapRef.current[id]);
    },
    [activeMeeting?.id, previousSummaryRevision]
  );

  const restorePreviousSummary = useCallback(
    async (meetingId?: string): Promise<boolean> => {
      const id = meetingId || activeMeeting?.id;
      if (!id) return false;
      const prevSummary = previousSummaryMapRef.current[id];
      if (!prevSummary) return false;
      await api.saveMeetingSummary(id, prevSummary);
      setActiveMeeting((prev) =>
        prev && prev.id === id
          ? {
              ...prev,
              summary: prevSummary,
              templateId: prevSummary.templateId,
              templateName: prevSummary.templateName || prevSummary.template,
              summaryStatus: 'completed',
            }
          : prev
      );
      setMeetings((prev) =>
        prev.map((m) =>
          m.id === id
            ? {
                ...m,
                summary: prevSummary,
                templateId: prevSummary.templateId,
                templateName: prevSummary.templateName || prevSummary.template,
                summaryStatus: 'completed',
              }
            : m
        )
      );
      delete previousSummaryMapRef.current[id];
      setPreviousSummaryRevision((r) => r + 1);
      if (settings?.notifications !== false) {
        showToast('Previous Version Restored', `Reverted to "${prevSummary.template || 'previous MOM'}".`, 'info');
      }
      return true;
    },
    [activeMeeting?.id, settings?.notifications]
  );

  const generateMom = async (
    meetingId: string,
    templateIdOrName?: string,
    options?: {
      language?: string;
      forceRegenerate?: boolean;
      preferFastModel?: boolean;
      targetMeeting?: Meeting;
      silent?: boolean;
    }
  ): Promise<MOMSummary | null> => {
    if (isGeneratingSummary) return null;

    const resolvedTarget =
      options?.targetMeeting ||
      (activeMeeting?.id === meetingId ? activeMeeting : null) ||
      meetings.find((m) => m.id === meetingId) ||
      (await api.getMeeting(meetingId).catch(() => null));

    if (!resolvedTarget) {
      showToast('Meeting not found', 'Could not locate meeting to summarize.', 'error');
      return null;
    }

    if (!resolvedTarget.transcript || resolvedTarget.transcript.length === 0) {
      showToast('No speech transcript', 'Cannot generate summary: this meeting has no transcription lines.', 'error');
      return null;
    }

    const activeModel = getEffectiveModelForAgent(settings, 'mom_synthesis');
    if (!activeModel.isUsable) {
      const reasonMsg = activeModel.error || 'AI model not set up. Configure a model in Settings → AI Model.';
      notifyAiError({
        feature: 'Meeting Summary',
        code: activeModel.status === 'loading' ? 'model_not_loaded' : 'not_configured',
        message: reasonMsg
      });
      showToast('AI not ready', reasonMsg, 'error');
      navigateToAIModelSettings();
      return null;
    }

    // Resolve template object consistently by ID or Name
    const requestedKey =
      templateIdOrName ||
      resolvedTarget.summary?.templateId ||
      resolvedTarget.summary?.template ||
      resolvedTarget.templateId ||
      settings?.defaultTemplateId ||
      settings?.defaultTemplate ||
      'Standard Meeting Notes & MOM';
    const matchedTmpl = templates.find(
      (t) => t.id === requestedKey || t.name.toLowerCase() === requestedKey.toLowerCase()
    );

    const existingSummaryBefore = resolvedTarget.summary;
    setIsGeneratingSummary(true);

    try {
      const summary = await api.summarize({
        meetingId: resolvedTarget.id,
        transcript: resolvedTarget.transcript,
        title: resolvedTarget.title,
        templateId: matchedTmpl?.id || resolvedTarget.summary?.templateId || settings?.defaultTemplateId,
        template: matchedTmpl?.name || requestedKey,
        language: options?.language || resolvedTarget.summary?.language || settings?.defaultLanguage || 'English',
        agentId: 'mom_synthesis',
      });

      if (existingSummaryBefore) {
        previousSummaryMapRef.current[resolvedTarget.id] = existingSummaryBefore;
        setPreviousSummaryRevision((r) => r + 1);
      }

      // Target update: save summary + template metadata without modifying transcript rows
      await api.saveMeetingSummary(resolvedTarget.id, summary);
      setActiveMeeting((prev) =>
        prev && prev.id === resolvedTarget.id
          ? {
              ...prev,
              summary,
              templateId: summary.templateId,
              templateName: summary.templateName || summary.template,
              sectionsData: summary.sectionsData,
              summaryStatus: 'completed',
            }
          : prev
      );
      setMeetings((prev) =>
        prev.map((m) =>
          m.id === resolvedTarget.id
            ? {
                ...m,
                summary,
                templateId: summary.templateId,
                templateName: summary.templateName || summary.template,
                sectionsData: summary.sectionsData,
                summaryStatus: 'completed',
              }
            : m
        )
      );

      if (summary.usedFallback && summary.aiError) {
        const parsed = parseAiError(summary.aiError);
        notifyAiError({
          feature: 'Meeting Summary',
          code: parsed.code,
          message: parsed.message,
          onRetry: () => generateMom(resolvedTarget.id, templateIdOrName, options)
        });
      } else if (!options?.silent) {
        if (settings?.notifications !== false) {
          showToast('Summary generated successfully!', 'Your meeting minutes have been saved locally.', 'success');
        }
        sendDesktopNotification('AI Minutes of Meeting Ready', `Summary generated for "${resolvedTarget.title}"`);
      }

      return summary;
    } catch (err: unknown) {
      const parsed = parseAiError(err);
      if (parsed.message.toLowerCase().includes('cancel')) {
        if (settings?.notifications !== false) {
          showToast('Summary Cancelled', 'MOM generation stopped.', 'info');
        }
      } else {
        // Preserve existing summary on failure!
        notifyAiError({
          feature: 'Meeting Summary',
          code: parsed.code,
          message: parsed.message,
          onRetry: () => generateMom(resolvedTarget.id, templateIdOrName, options)
        });
        showToast('Generation failed', `${parsed.message} Previous MOM preserved.`, 'error');
      }
      return null;
    } finally {
      setIsGeneratingSummary(false);
    }
  };

  const generateSummaryForActive = async (template?: string, language?: string) => {
    if (!activeMeeting) return;
    await generateMom(activeMeeting.id, template, { language, forceRegenerate: Boolean(activeMeeting.summary) });
  };

  const cancelSummaryGeneration = async () => {
    if (!activeMeeting) return;
    try {
      await api.cancelStructuredMom(activeMeeting.id);
    } finally {
      setIsGeneratingSummary(false);
    }
  };

  const updateActiveMeeting = async (
    updates: Partial<Meeting>,
    silent?: boolean,
    targetId?: string,
    skipPersist?: boolean
  ) => {
    const idToUpdate = targetId || activeMeeting?.id;
    if (!idToUpdate) return;
    try {
      const updated = skipPersist ? {} : await api.updateMeeting(idToUpdate, updates);
      setActiveMeeting(prev => prev && prev.id === idToUpdate ? { ...prev, ...updated, ...updates } : prev);
      setMeetings(prev => prev.map(m => m.id === idToUpdate ? { ...m, ...updated, ...updates } : m));
      if (!silent) {
        showToast('Saved', 'Your changes have been saved.', 'success');
      }
    } catch (err: unknown) {
      if (!silent) {
        showToast('Save failed', getErrorMessage(err), 'error');
      }
    }
  };

  const updateActiveSummary = async (summaryUpdates: Partial<MOMSummary>) => {
    if (!activeMeeting || !activeMeeting.summary) return;
    const newSummary: MOMSummary = { ...activeMeeting.summary, ...summaryUpdates };
    try {
      await api.saveMeetingSummary(activeMeeting.id, newSummary);
      setActiveMeeting(prev => prev && prev.id === activeMeeting.id ? { ...prev, summary: newSummary } : prev);
      setMeetings(prev => prev.map(m => m.id === activeMeeting.id ? { ...m, summary: newSummary } : m));
      showToast('Saved', 'Your changes have been saved.', 'success');
    } catch (err: unknown) {
      showToast('Save failed', getErrorMessage(err), 'error');
    }
  };

  // Delete modal flow
  const openDeleteModal = (meeting: Meeting) => {
    setMeetingToDelete(meeting);
    openModal('delete');
  };

  const closeDeleteModal = () => {
    closeModal('delete');
    setMeetingToDelete(null);
  };

  const confirmDeleteMeeting = async () => {
    if (!meetingToDelete) return;
    const id = meetingToDelete.id;
    try {
      await api.deleteMeeting(id);
      setMeetings(prev => prev.filter(m => m.id !== id));
      if (activeMeeting?.id === id) {
        const remaining = meetings.filter(m => m.id !== id);
        setActiveMeeting(remaining.length > 0 ? remaining[0] : null);
        setCurrentScreen('home');
      }
      refreshStorageStats(true).catch(() => {});
      showToast('Meeting deleted permanently', meetingToDelete.title, 'info');
    } catch (err: unknown) {
      showToast('Delete failed', getErrorMessage(err) || 'Could not delete meeting and its folder.', 'error');
    } finally {
      closeDeleteModal();
    }
  };

  // Rename modal flow
  const openRenameModal = (meeting: Meeting) => {
    setMeetingToRename(meeting);
    openModal('rename');
  };

  const closeRenameModal = () => {
    closeModal('rename');
    setMeetingToRename(null);
  };

  const confirmRenameMeeting = async (newTitle: string) => {
    if (!meetingToRename) return;
    const cleaned = (newTitle || '').replace(/[\x00-\x1F\x7F]/g, '').replace(/\s+/g, ' ').trim();
    if (!cleaned) return;
    const finalTitle = cleaned.slice(0, 120);
    const id = meetingToRename.id;
    try {
      const updated = await api.updateMeeting(id, { title: finalTitle });
      setMeetings(prev => prev.map(m => m.id === id ? { ...m, ...updated, title: finalTitle } : m));
      if (activeMeeting?.id === id) {
        setActiveMeeting(prev => prev ? { ...prev, ...updated, title: finalTitle } : prev);
      }
      showToast('Meeting renamed successfully', finalTitle, 'success');
    } catch (err: unknown) {
      showToast('Rename failed', getErrorMessage(err), 'error');
    } finally {
      closeRenameModal();
    }
  };

  const openNameMeetingModal = (target: NamingMeetingTarget) => {
    setMeetingToName(target);
    openModal('nameMeeting');
  };

  const closeNameMeetingModal = () => {
    closeModal('nameMeeting');
    setMeetingToName(null);
  };

  const confirmNameMeeting = async (title: string, options?: { autoSummarize?: boolean }) => {
    if (!meetingToName) return;
    const { meetingId, shouldAutoSummarize, transcript, duration, defaultTitle } = meetingToName;
    const cleaned = (title || '').replace(/[\x00-\x1F\x7F]/g, '').replace(/\s+/g, ' ').trim();
    const finalTitle = cleaned ? cleaned.slice(0, 120) : (defaultTitle || 'Meeting');
    const finalAutoSum = options?.autoSummarize ?? shouldAutoSummarize ?? true;

    // Immediately close modal & navigate to notes so user has instant feedback
    closeNameMeetingModal();
    setCurrentScreen('notes');

    try {
      // 1. Immediately update React state so sidebar and notes header reflect title synchronously
      setMeetings(prev => {
        const match = prev.find(m => m.id === meetingId);
        if (match) {
          return prev.map(m => (m.id === meetingId ? { ...m, title: finalTitle } : m));
        }
        if (activeMeeting && activeMeeting.id === meetingId) {
          return [{ ...activeMeeting, title: finalTitle }, ...prev];
        }
        return prev;
      });
      setActiveMeeting(prev =>
        prev?.id === meetingId ? { ...prev, title: finalTitle } : prev
      );

      // 2. Persist to storage & database
      const updated = await api.updateMeeting(meetingId, { title: finalTitle });
      setMeetings(prev => {
        const match = prev.find(m => m.id === meetingId);
        if (match) {
          return prev.map(m => (m.id === meetingId ? { ...m, ...updated, title: finalTitle } : m));
        }
        return [{ ...updated, title: finalTitle }, ...prev];
      });
      setActiveMeeting(prev =>
        prev?.id === meetingId ? { ...prev, ...updated, title: finalTitle } : prev
      );
      showToast('Meeting saved successfully', `"${finalTitle}"`, 'success');
      sendDesktopNotification('Meeting Saved Successfully', `Recorded ${duration || ''} with ${transcript?.length || 0} transcript lines.`);

      // 3. Auto-summarize if requested using the unified generateMom path
      if (finalAutoSum && transcript && transcript.length > 0) {
        await generateMom(
          meetingId,
          settings?.defaultTemplateId || settings?.defaultTemplate || 'Standard Meeting Notes & MOM',
          {
            language: settings?.defaultLanguage || 'English',
            targetMeeting: {
              ...(updated || {}),
              id: meetingId,
              title: finalTitle,
              transcript,
              duration: duration || updated?.duration || '00:00',
              createdAt: updated?.createdAt || new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          }
        );
      }
    } catch (err: unknown) {
      showToast('Failed to save meeting title', getErrorMessage(err), 'error');
    }
  };

  const skipNameMeeting = async () => {
    if (!meetingToName) return;
    await confirmNameMeeting(meetingToName.defaultTitle);
  };

  const deleteMeeting = async (id: string) => {
    const target = meetings.find(m => m.id === id);
    if (target) {
      openDeleteModal(target);
    }
  };

  const togglePinMeeting = async (id: string) => {
    const target = meetings.find(m => m.id === id);
    if (!target) return;
    try {
      const updated = await api.updateMeeting(id, { isPinned: !target.isPinned });
      setMeetings(prev => prev.map(m => m.id === id ? updated : m));
      if (activeMeeting?.id === id) {
        setActiveMeeting(updated);
      }
      showToast(updated.isPinned ? 'Meeting pinned' : 'Meeting unpinned', target.title, 'success');
    } catch (err: unknown) {
      showToast('Pin failed', getErrorMessage(err), 'error');
    }
  };

  const sendDesktopNotification = (title: string, body: string) => {
    if (!settings?.notifications) return;
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'granted') {
        new Notification(title, { body, icon: '/favicon.ico' });
      } else if (Notification.permission !== 'denied') {
        Notification.requestPermission().then(permission => {
          if (permission === 'granted') {
            new Notification(title, { body, icon: '/favicon.ico' });
          }
        });
      }
    }
  };

  const openStorageFolder = async (target?: string) => {
    try {
      const res = await api.openFolder(target || settings?.storagePath);
      showToast('Folder Opened in Finder', res.path, 'success');
    } catch (err: unknown) {
      showToast('Could not open folder', getErrorMessage(err), 'error');
    }
  };

  const purgeOldRecordings = async (days: number) => {
    try {
      const res = await api.purgeRecordings(days);
      showToast('Storage Optimized', res.message, 'info');
      await refreshStorageStats();
    } catch (err: unknown) {
      showToast('Purge Failed', getErrorMessage(err), 'error');
    }
  };

  const updateSettings = async (updates: Partial<AppSettings>) => {
    try {
      if (updates.notifications && typeof window !== 'undefined' && 'Notification' in window) {
        if (Notification.permission !== 'granted' && Notification.permission !== 'denied') {
          await Notification.requestPermission();
        }
      }

      const updated = await api.updateSettings(updates);
      setSettings(updated);
      showToast('Settings updated', 'Configuration saved.', 'success');
      await refreshStorageStats();
    } catch (err: unknown) {
      showToast('Failed to update settings', getErrorMessage(err), 'error');
    }
  };

  const refreshTemplates = async () => {
    try {
      const list = await api.getTemplates();
      setTemplates(list);
    } catch (err) {
      console.error('Failed to load templates:', err);
    }
  };

  const createTemplate = async (templateData: Partial<MOMTemplate>): Promise<MOMTemplate | null> => {
    try {
      const created = await api.createTemplate(templateData);
      setTemplates(prev => [...prev, created]);
      showToast('Template Created', created.name, 'success');
      return created;
    } catch (err: unknown) {
      showToast('Failed to create template', getErrorMessage(err), 'error');
      return null;
    }
  };

  const updateTemplate = async (id: string, updates: Partial<MOMTemplate>): Promise<MOMTemplate | null> => {
    try {
      const updated = await api.updateTemplate(id, updates);
      setTemplates(prev => prev.map(t => t.id === id ? updated : t));
      showToast('Template Updated', updated.name, 'success');
      return updated;
    } catch (err: unknown) {
      showToast('Failed to update template', getErrorMessage(err), 'error');
      return null;
    }
  };

  const deleteTemplate = async (id: string): Promise<boolean> => {
    try {
      const target = templates.find(t => t.id === id);
      const success = await api.deleteTemplate(id);
      if (success) {
        setTemplates(prev => prev.filter(t => t.id !== id));
        showToast('Template Deleted', target?.name || '', 'info');
        await loadSettings();
      }
      return success;
    } catch (err: unknown) {
      showToast('Failed to delete template', getErrorMessage(err), 'error');
      return false;
    }
  };

  const setDefaultTemplate = async (id: string): Promise<void> => {
    try {
      const updated = await api.setDefaultTemplate(id);
      setTemplates(prev => prev.map(t => ({ ...t, isDefault: t.id === id })));
      if (settings) {
        setSettings({ ...settings, defaultTemplateId: updated.id, defaultTemplate: updated.name });
      }
      showToast('Default Template Set', updated.name, 'success');
    } catch (err: unknown) {
      showToast('Failed to set default template', getErrorMessage(err), 'error');
    }
  };

  return (
    <MeetingContext.Provider
      value={{
        meetings,
        activeMeeting,
        currentScreen,
        settingsTab,
        searchQuery,
        isRecording,
        recordingTimer,
        liveTranscript,
        interimTranscript,
        interimLine,
        interimLines,
        audioSource,
        isGeneratingSummary,
        settings,
        storageStats,
        toasts,
        meetingToDelete,
        meetingToRename,
        meetingToName,
        transcriptionModels,
        activeTranscriptionModel,
        engineStatus,
        templates,
        hasDraftRecovery,
        modals,
        setCurrentScreen,
        setSettingsTab,
        navigateToAIModelSettings,
        setSearchQuery,
        setAudioSource,
        selectMeeting,
        startRecording,
        stopRecording,
        cancelRecording,
        generateMom,
        generateSummaryForActive,
        cancelSummaryGeneration,
        hasPreviousSummary,
        restorePreviousSummary,
        updateActiveMeeting,
        updateActiveSummary,
        deleteMeeting,
        togglePinMeeting,
        openDeleteModal,
        closeDeleteModal,
        confirmDeleteMeeting,
        openRenameModal,
        closeRenameModal,
        confirmRenameMeeting,
        openNameMeetingModal,
        closeNameMeetingModal,
        confirmNameMeeting,
        skipNameMeeting,
        openModal,
        closeModal,
        closeAllModals,
        showToast,
        removeToast,
        updateSettings,
        openStorageFolder,
        purgeOldRecordings,
        refreshStorageStats,
        refreshMeetings,
        refreshTranscriptionModels,
        downloadTranscriptionModel,
        pauseTranscriptionModel,
        resumeTranscriptionModel,
        stopTranscriptionModel,
        deleteTranscriptionModel,
        selectTranscriptionModel,
        installPythonPackages,
        refreshTemplates,
        createTemplate,
        updateTemplate,
        deleteTemplate,
        setDefaultTemplate,
        recoverDraft,
        dismissDraft,
        sendDesktopNotification,
        calendarAccounts,
        isCalendarConnected: calendarAccounts.length > 0,
        calendarProvidersConfig,
        calendarSignInState,
        hasSeenMeetingsNav,
        markMeetingsNavSeen,
        refreshCalendarAccounts,
        startCalendarSignIn,
        cancelCalendarSignIn,
        signOutCalendarAccount,
        isInterpreterModalOpen,
        isInterpreterActive,
        interpreterSessionId,
        interpreterConfig,
        interpreterSegments,
        interpreterDiagnostics,
        isInterpreterPaused,
        isIncomingMuted,
        isOutgoingMuted,
        openInterpreterModal,
        closeInterpreterModal,
        startInterpreter,
        toggleInterpreterPause,
        toggleIncomingMute,
        toggleOutgoingMute,
        switchInterpreterDirection,
        updateLiveInterpreterGains
      }}
    >
      {children}
    </MeetingContext.Provider>
  );
};

export const useMeeting = () => {
  const context = useContext(MeetingContext);
  if (!context) {
    throw new Error('useMeeting must be used within a MeetingProvider');
  }
  return context;
};
