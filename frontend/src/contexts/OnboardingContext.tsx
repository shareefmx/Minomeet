'use client';
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { PermissionStatus, OnboardingPermissions } from '@/types/onboarding';
import type { ModelAvailabilityInfo } from '@/types';
import { resolveOnboardingSummaryModelStatus } from '@/lib/onboarding-summary-model';
import type { ParakeetDownloadProgressEvent } from '@/lib/parakeet';
import { api, defaultSettings } from '@/services/api';

const PARAKEET_MODEL = 'parakeet-tdt-0.6b-v3-int8';

interface OnboardingStatus {
  version: string;
  completed: boolean;
  current_step: number;
  selected_mode?: 'local' | 'api';
  model_status: {
    parakeet: string;
    summary: string;
    selected_summary_model?: string;
  };
  last_updated: string;
}

interface SummaryModelProgressInfo {
  percent: number;
  downloadedMb: number;
  totalMb: number;
  speedMbps: number;
}

interface ParakeetProgressInfo {
  percent: number;
  downloadedMb: number;
  totalMb: number;
  speedMbps: number;
}

interface OnboardingContextType {
  currentStep: number;
  parakeetDownloaded: boolean;
  parakeetProgress: number;
  parakeetProgressInfo: ParakeetProgressInfo;
  summaryModelDownloaded: boolean;
  summaryModelProgress: number;
  summaryModelProgressInfo: SummaryModelProgressInfo;
  selectedSummaryModel: string;
  recommendedSummaryModel: string;
  databaseExists: boolean;
  isBackgroundDownloading: boolean;
  isMac: boolean;
  totalSteps: number;
  parakeetCancelled: boolean;
  setParakeetCancelled: (cancelled: boolean) => void;
  summaryCancelled: boolean;
  setSummaryCancelled: (cancelled: boolean) => void;
  // Setup Mode (Local vs API)
  setupMode: 'local' | 'api';
  setSetupMode: (mode: 'local' | 'api') => void;
  apiProvider: string;
  setApiProvider: (provider: string) => void;
  apiKey: string;
  setApiKey: (key: string) => void;
  apiEndpoint: string;
  setApiEndpoint: (endpoint: string) => void;
  apiModel: string;
  setApiModel: (model: string) => void;
  apiTestStatus: 'not_tested' | 'testing' | 'connected' | 'error';
  setApiTestStatus: (status: 'not_tested' | 'testing' | 'connected' | 'error') => void;
  apiErrorMessage?: string;
  setApiErrorMessage: (msg?: string) => void;
  apiFetchedModels: string[];
  setApiFetchedModels: (models: string[]) => void;
  availableDiskSpaceGb: number | null;
  checkDiskSpace: () => Promise<number>;
  // Permissions
  permissions: OnboardingPermissions;
  permissionsSkipped: boolean;
  // Navigation
  goToStep: (step: number) => void;
  goNext: () => void;
  goPrevious: () => void;
  // Setters
  setParakeetDownloaded: (value: boolean) => void;
  setSummaryModelDownloaded: (value: boolean) => void;
  setSelectedSummaryModel: (value: string) => void;
  setDatabaseExists: (value: boolean) => void;
  setPermissionStatus: (permission: keyof OnboardingPermissions, status: PermissionStatus) => void;
  setPermissionsSkipped: (skipped: boolean) => void;
  completeOnboarding: () => Promise<void>;
  startBackgroundDownloads: (options: StartBackgroundDownloadsOptions) => Promise<void>;
  retryParakeetDownload: () => Promise<void>;
}

interface StartBackgroundDownloadsOptions {
  includeParakeet: boolean;
  includeSummary: boolean;
  summaryModel?: string;
}

const OnboardingContext = createContext<OnboardingContextType | undefined>(undefined);

export function OnboardingProvider({ children }: { children: React.ReactNode }) {
  const [currentStep, setCurrentStep] = useState(1);
  const [completed, setCompleted] = useState(false);
  const [parakeetDownloaded, setParakeetDownloaded] = useState(false);
  const [parakeetProgress, setParakeetProgress] = useState(0);
  const [parakeetProgressInfo, setParakeetProgressInfo] = useState<ParakeetProgressInfo>({
    percent: 0,
    downloadedMb: 0,
    totalMb: 0,
    speedMbps: 0,
  });
  const [summaryModelDownloaded, setSummaryModelDownloaded] = useState(false);
  const [summaryModelProgress, setSummaryModelProgress] = useState(0);
  const [summaryModelProgressInfo, setSummaryModelProgressInfo] = useState<SummaryModelProgressInfo>({
    percent: 0,
    downloadedMb: 0,
    totalMb: 0,
    speedMbps: 0,
  });
  const [selectedSummaryModel, setSelectedSummaryModel] = useState<string>('');
  const [recommendedSummaryModel, setRecommendedSummaryModel] = useState<string>('');
  const [databaseExists, setDatabaseExists] = useState(false);
  const [isBackgroundDownloading, setIsBackgroundDownloading] = useState(false);
  const [isMac, setIsMac] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.platform?.toLowerCase().includes('mac') || navigator.userAgent.includes('Mac') : true
  );
  const totalSteps = isMac ? 4 : 3;
  const [parakeetCancelled, setParakeetCancelled] = useState(false);
  const [summaryCancelled, setSummaryCancelled] = useState(false);

  // Setup Mode state
  const [setupMode, setSetupMode] = useState<'local' | 'api'>('local');
  const [apiProvider, setApiProvider] = useState<string>('openai');
  const [apiKey, setApiKey] = useState<string>('');
  const [apiEndpoint, setApiEndpoint] = useState<string>('');
  const [apiModel, setApiModel] = useState<string>('gpt-4o-mini');
  const [apiTestStatus, setApiTestStatus] = useState<'not_tested' | 'testing' | 'connected' | 'error'>('not_tested');
  const [apiErrorMessage, setApiErrorMessage] = useState<string | undefined>();
  const [apiFetchedModels, setApiFetchedModels] = useState<string[]>([]);
  const [availableDiskSpaceGb, setAvailableDiskSpaceGb] = useState<number | null>(null);

  const checkDiskSpace = useCallback(async (): Promise<number> => {
    try {
      const res = await invoke<{ available_bytes: number; available_gb: number }>('get_available_disk_space');
      if (res && typeof res.available_gb === 'number') {
        setAvailableDiskSpaceGb(res.available_gb);
        return res.available_gb;
      }
    } catch (e) {
      console.warn('[OnboardingContext] Failed to get disk space:', e);
    }
    return 999;
  }, []);

  // Permissions state
  const [permissions, setPermissions] = useState<OnboardingPermissions>({
    microphone: 'not_determined',
    systemAudio: 'not_determined',
    screenRecording: 'not_determined',
  });
  const [permissionsSkipped, setPermissionsSkipped] = useState(false);

  const saveTimeoutRef = useRef<NodeJS.Timeout>();

  const initializeSummaryModelSelection = async (preferredModel = selectedSummaryModel) => {
    try {
      const recommendedModel = await invoke<string>('builtin_ai_get_recommended_model');
      setRecommendedSummaryModel(recommendedModel);
      const modelToCheck = preferredModel || recommendedModel;
      setSelectedSummaryModel(modelToCheck);

      const selectedModelReady = await invoke<boolean>('builtin_ai_is_model_ready', {
        modelName: modelToCheck,
        refresh: true,
      });
      const resolved = resolveOnboardingSummaryModelStatus({
        selectedModel: preferredModel,
        recommendedModel,
        selectedModelReady,
      });

      setSelectedSummaryModel(resolved.selectedSummaryModel);
      setSummaryModelDownloaded(resolved.summaryModelDownloaded);
      console.log('[OnboardingContext] Set recommended model:', resolved.selectedSummaryModel);

      return resolved;
    } catch (error) {
      console.error('[OnboardingContext] Failed to initialize summary model:', error);
      return null;
    }
  };

  const requestSummaryModelDownload = (modelName: string) => {
    console.log('[OnboardingContext] Starting Summary Model download');
    invoke('builtin_ai_download_model', { modelName })
      .catch(err => {
        if (String(err).includes('Download already in progress')) {
          return;
        }
        console.error('[OnboardingContext] Summary Model download failed:', err);
      });
  };

  // Load status on mount, detect platform, and initialize database
  useEffect(() => {
    const detectPlatform = async () => {
      try {
        const { platform } = await import('@tauri-apps/plugin-os');
        setIsMac(platform() === 'macos');
      } catch {
        // Fallback already initialized from navigator
      }
    };
    detectPlatform();
    loadOnboardingStatus();
    checkDatabaseStatus();
    initializeDatabaseInBackground();
  }, []);

  // Initialize database silently in background (moved from SetupOverviewStep)
  const initializeDatabaseInBackground = async () => {
    try {
      console.log('[OnboardingContext] Starting background database initialization');
      const isFirstLaunch = await invoke<boolean>('check_first_launch');

      if (!isFirstLaunch) {
        console.log('[OnboardingContext] Database exists, skipping initialization');
        setDatabaseExists(true);
        return;
      }

      // First launch - attempt auto-detection and import
      await performAutoDetection();
    } catch (error) {
      console.error('[OnboardingContext] Database initialization failed:', error);
      // Don't throw - database init failure shouldn't block onboarding
    }
  };

  const performAutoDetection = async () => {
    // Check Homebrew (macOS only)
    if (typeof navigator !== 'undefined' && navigator.platform?.toLowerCase().includes('mac')) {
      const homebrewDbPath = '/usr/local/var/minomeet/meeting_minutes.db';
      try {
        const homebrewCheck = await invoke<{ exists: boolean; size: number } | null>(
          'check_homebrew_database',
          { path: homebrewDbPath }
        );

        if (homebrewCheck?.exists) {
          console.log('[OnboardingContext] Found Homebrew database, importing');
          await invoke('import_and_initialize_database', { legacyDbPath: homebrewDbPath });
          setDatabaseExists(true);
          return;
        }
      } catch (e) {
        console.log('[OnboardingContext] Homebrew check failed, continuing:', e);
      }
    }

    // Check default legacy database location
    try {
      const legacyPath = await invoke<string | null>('check_default_legacy_database');
      if (legacyPath) {
        console.log('[OnboardingContext] Found legacy database, importing');
        await invoke('import_and_initialize_database', { legacyDbPath: legacyPath });
        setDatabaseExists(true);
        return;
      }
    } catch (e) {
      console.log('[OnboardingContext] Legacy check failed, continuing:', e);
    }

    // No legacy database found - initialize fresh
    console.log('[OnboardingContext] No legacy database found, initializing fresh');
    await invoke('initialize_fresh_database');
    setDatabaseExists(true);
  };

  const isCompletingRef = useRef(false);

  // Auto-save on state change (debounced)
  useEffect(() => {
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);

    // Don't auto-save if completed (to avoid overwriting completion status)
    // Also don't auto-save if we are currently in the process of completing
    if (completed || isCompletingRef.current) return;

    saveTimeoutRef.current = setTimeout(() => {
      saveOnboardingStatus();
    }, 1000);

    return () => {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    };
  }, [currentStep, setupMode, parakeetDownloaded, summaryModelDownloaded, completed]);

  // Listen to Parakeet download progress
  useEffect(() => {
    const unlisten = listen<ParakeetDownloadProgressEvent>(
      'parakeet-model-download-progress',
      (event) => {
        const { modelName, progress, downloaded_mb, total_mb, speed_mbps, status } = event.payload;
        if (modelName !== PARAKEET_MODEL) return;

        if (status === 'cancelled') {
          setIsBackgroundDownloading(false);
          setParakeetDownloaded(false);
          setParakeetProgress(0);
          setParakeetProgressInfo({
            percent: 0,
            downloadedMb: 0,
            totalMb: 0,
            speedMbps: 0,
          });
          return;
        }

        setParakeetProgress(progress);
        setParakeetProgressInfo({
          percent: progress,
          downloadedMb: downloaded_mb ?? 0,
          totalMb: total_mb ?? 0,
          speedMbps: speed_mbps ?? 0,
        });
        if (status === 'completed') {
          setParakeetDownloaded(true);
        }
      }
    );

    const unlistenComplete = listen<{ modelName: string }>(
      'parakeet-model-download-complete',
      (event) => {
        const { modelName } = event.payload;
        if (modelName === PARAKEET_MODEL) {
          setParakeetDownloaded(true);
          setParakeetProgress(100);
        }
      }
    );

    const unlistenError = listen<{ modelName: string; error: string }>(
      'parakeet-model-download-error',
      (event) => {
        const { modelName } = event.payload;
        if (modelName === PARAKEET_MODEL) {
          console.error('Parakeet download error:', event.payload.error);
          setIsBackgroundDownloading(false);
          setParakeetDownloaded(false);
          setParakeetProgress(0);
          setParakeetProgressInfo({
            percent: 0,
            downloadedMb: 0,
            totalMb: 0,
            speedMbps: 0,
          });
        }
      }
    );

    return () => {
      unlisten.then(fn => fn());
      unlistenComplete.then(fn => fn());
      unlistenError.then(fn => fn());
    };
  }, []);

  // Listen to summary model (Built-in AI) download progress
  useEffect(() => {
    const unlisten = listen<{
      model: string;
      progress: number;
      downloaded_mb?: number;
      total_mb?: number;
      speed_mbps?: number;
      status: string;
      error?: string;
    }>(
      'builtin-ai-download-progress',
      (event) => {
        const { model, progress, downloaded_mb, total_mb, speed_mbps, status } = event.payload;
        if (selectedSummaryModel && model === selectedSummaryModel) {
          if (status === 'error' || status === 'cancelled') {
            setIsBackgroundDownloading(false);
            setSummaryModelDownloaded(false);
            setSummaryModelProgress(0);
            setSummaryModelProgressInfo({
              percent: 0,
              downloadedMb: 0,
              totalMb: 0,
              speedMbps: 0,
            });
            return;
          }

          setSummaryModelProgress(progress);
          setSummaryModelProgressInfo({
            percent: progress,
            downloadedMb: downloaded_mb ?? 0,
            totalMb: total_mb ?? 0,
            speedMbps: speed_mbps ?? 0,
          });
          if (status === 'completed') {
            setSummaryModelDownloaded(true);
          }
        }
      }
    );

    return () => {
      unlisten.then(fn => fn());
    };
  }, [selectedSummaryModel]);

  const checkDatabaseStatus = async () => {
    try {
      const isFirstLaunch = await invoke<boolean>('check_first_launch');
      setDatabaseExists(!isFirstLaunch);
      console.log('[OnboardingContext] Database exists:', !isFirstLaunch);
    } catch (error) {
      console.error('[OnboardingContext] Failed to check database status:', error);
      setDatabaseExists(false);
    }
  };

  const loadOnboardingStatus = async () => {
    try {
      const status = await invoke<OnboardingStatus | null>('get_onboarding_status');
      if (status) {
        console.log('[OnboardingContext] Loaded saved status:', status);

        if (status.selected_mode === 'local' || status.selected_mode === 'api') {
          setSetupMode(status.selected_mode);
        }

        if (status.completed) {
          setCurrentStep(status.current_step);
          if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('ai-settings-changed'));
        }
        setCompleted(true);
          const verifiedStatus = await verifyModelStatus(status);
          setParakeetDownloaded(verifiedStatus.parakeetDownloaded);
          setSummaryModelDownloaded(verifiedStatus.summaryModelDownloaded);
          if (verifiedStatus.selectedSummaryModel) {
            setSelectedSummaryModel(verifiedStatus.selectedSummaryModel);
          }
          console.log('[OnboardingContext] Restored completed onboarding status with verified models:', verifiedStatus);
          return;
        }

        // Don't trust saved status - verify actual model status on disk
        const verifiedStatus = await verifyModelStatus(status);

        setCurrentStep(verifiedStatus.currentStep);
        setCompleted(verifiedStatus.completed);
        setParakeetDownloaded(verifiedStatus.parakeetDownloaded);
        setSummaryModelDownloaded(verifiedStatus.summaryModelDownloaded);
        if (verifiedStatus.selectedSummaryModel) {
          setSelectedSummaryModel(verifiedStatus.selectedSummaryModel);
        }

        console.log('[OnboardingContext] Verified status:', verifiedStatus);

        // Check if any downloads are active to restore isBackgroundDownloading state
        await checkActiveDownloads();
      } else {
        try {
          await invoke('parakeet_init');
          const parakeetReady = await invoke<boolean>('parakeet_has_available_models');
          setParakeetDownloaded(parakeetReady);
        } catch {
          setParakeetDownloaded(false);
        }
        await initializeSummaryModelSelection();
      }
    } catch (error) {
      console.error('[OnboardingContext] Failed to load onboarding status:', error);
    }
  };

  // Verify that models actually exist on disk, not just trust saved JSON
  const verifyModelStatus = async (savedStatus: OnboardingStatus) => {
    let parakeetDownloaded = false;
    let summaryModelDownloaded = false;
    let selectedSummaryModel = '';

    // Verify Parakeet model exists on disk
    try {
      await invoke('parakeet_init');
      parakeetDownloaded = await invoke<boolean>('parakeet_has_available_models');
      console.log('[OnboardingContext] Parakeet verified on disk:', parakeetDownloaded);
    } catch (error) {
      console.warn('[OnboardingContext] Failed to verify Parakeet:', error);
      parakeetDownloaded = false;
    }

    // Verify the selected/recommended Summary model exists on disk.
    try {
      const recommendedModel = await invoke<string>('builtin_ai_get_recommended_model');
      setRecommendedSummaryModel(recommendedModel);
      const savedSelectedModel = savedStatus.model_status.selected_summary_model || '';
      const modelToCheck = savedSelectedModel || recommendedModel;
      const selectedModelReady = await invoke<boolean>('builtin_ai_is_model_ready', {
        modelName: modelToCheck,
        refresh: true,
      });
      const resolved = resolveOnboardingSummaryModelStatus({
        selectedModel: savedSelectedModel,
        recommendedModel,
        selectedModelReady,
      });
      selectedSummaryModel = resolved.selectedSummaryModel;
      summaryModelDownloaded = resolved.summaryModelDownloaded;
      console.log('[OnboardingContext] Summary model verified on disk:', summaryModelDownloaded, 'model:', selectedSummaryModel);
    } catch (error) {
      console.warn('[OnboardingContext] Failed to verify Summary model:', error);
      summaryModelDownloaded = false;
    }

    // Determine the correct step based on verified status
    // New simplified flow: Step 1: Welcome, Step 2: Setup Overview, Step 3: Download Progress, Step 4: Permissions (macOS)
    let currentStep = savedStatus.current_step;
    const completed = savedStatus.completed;

    // Clamp step to platform max (4 on macOS, 3 on other platforms)
    const maxStep = isMac ? 4 : 3;
    if (currentStep > maxStep) {
      currentStep = 3; // Go to download progress step
    }

    // Trust the completed status - don't revert based on model downloads
    // Downloads continue in background; user stays in main app regardless
    return {
      currentStep,
      completed,
      parakeetDownloaded,
      summaryModelDownloaded,
      selectedSummaryModel,
    };
  };

  const saveOnboardingStatus = async () => {
    // Safety check: if we are in the process of completing, DO NOT save
    // This prevents a race condition where a download completion event triggers a save
    // that overwrites the "completed" status set by completeOnboarding
    if (isCompletingRef.current) {
      console.log('[OnboardingContext] Skipping saveOnboardingStatus because completion is in progress');
      return;
    }

    try {
      await invoke('save_onboarding_status_cmd', {
        status: {
          version: '1.0',
          completed: completed,
          current_step: currentStep,
          selected_mode: setupMode,
          model_status: {
            parakeet: parakeetDownloaded ? 'downloaded' : 'not_downloaded',
            summary: summaryModelDownloaded ? 'downloaded' : 'not_downloaded',
            selected_summary_model: selectedSummaryModel || undefined,
          },
          last_updated: new Date().toISOString(),
        },
      });
    } catch (error) {
      console.error('[OnboardingContext] Failed to save onboarding status:', error);
    }
  };

  const completeOnboarding = async () => {
    try {
      // Set completion flag to prevent race conditions with auto-save
      isCompletingRef.current = true;

      // Clear any pending auto-saves
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = undefined;
      }

      if (setupMode === 'api') {
        const modelToSave = apiModel || 'gpt-4o-mini';

        // 1. Unified backend store: saves config to SQLite & key to Keychain, sets default LLM, returns masked status
        const savedStatus = await api.aiProviderSave({
          provider: apiProvider,
          model: modelToSave,
          endpoint: apiEndpoint.trim() || undefined,
          apiKey: apiKey.trim() || undefined,
        });

        // Set as default LLM
        await api.setDefaultLlm({
          provider: apiProvider,
          model: modelToSave,
          endpoint: apiEndpoint.trim() || undefined,
          apiKey: apiKey.trim() || undefined,
        }).catch((err) => console.warn('[OnboardingContext] setDefaultLlm failed:', err));

        // Verify by reading back and store normalized frontend provider ID
        const verifiedDefault = await api.getDefaultLlm().catch(() => null);
        console.log('[OnboardingContext] Verified default LLM:', verifiedDefault);

        // 2. Mark onboarding complete in Tauri backend
        await invoke('complete_onboarding', {
          model: modelToSave,
          mode: 'api',
          provider: apiProvider,
          apiKey: apiKey.trim() || null,
          endpoint: apiEndpoint.trim() || null,
        });

        const normFrontendProv = verifiedDefault?.frontendProvider || (apiProvider === 'gemini' ? 'google' : apiProvider === 'claude' ? 'anthropic' : apiProvider);

        // 3. Frontend store holds ONLY the masked key string; never the raw secret!
        await api.updateSettings({
          activeAIProvider: normFrontendProv,
          selectedModel: modelToSave,
          summaryProvider: normFrontendProv,
          summaryModel: modelToSave,
          aiProviders: {
            ...defaultSettings.aiProviders,
            [normFrontendProv]: {
              apiKey: savedStatus.masked_key || '',
              selectedModel: modelToSave,
              baseUrl: apiEndpoint.trim() || undefined,
              fetchedModels: apiFetchedModels.length > 0 ? apiFetchedModels : [modelToSave],
              status: 'connected',
              statusMessage: 'Connected & Active',
            }
          }
        }).catch(err => console.warn('[OnboardingContext] Failed to sync settings on onboarding complete:', err));

        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('ai-settings-changed'));
        }
        setCompleted(true);
        console.log('[OnboardingContext] Onboarding completed with API provider:', apiProvider, 'model:', modelToSave);
      } else {
        let modelToSave = selectedSummaryModel;
        if (!modelToSave) {
          modelToSave = await invoke<string>('builtin_ai_get_recommended_model');
          setSelectedSummaryModel(modelToSave);
        }

        const selectedModelReady = await invoke<boolean>('builtin_ai_is_model_ready', {
          modelName: modelToSave,
          refresh: true,
        });
        setSummaryModelDownloaded(selectedModelReady);
        if (!selectedModelReady) {
          requestSummaryModelDownload(modelToSave);
        }

        // Unified backend save for builtin-ai local model
        await api.aiProviderSave({
          provider: 'builtin-ai',
          model: modelToSave,
        });

        await api.setDefaultLlm({
          provider: 'builtin-ai',
          model: modelToSave,
        }).catch((err) => console.warn('[OnboardingContext] setDefaultLlm failed:', err));

        // Verify by reading back
        const verifiedDefault = await api.getDefaultLlm().catch(() => null);
        console.log('[OnboardingContext] Verified default LLM:', verifiedDefault);

        await invoke('complete_onboarding', {
          model: modelToSave,
          mode: 'local',
          provider: 'builtin-ai',
        });

        // Sync with frontend settings store immediately
        await api.updateSettings({
          activeAIProvider: 'builtin-ai',
          selectedModel: modelToSave,
          summaryProvider: 'builtin-ai',
          summaryModel: modelToSave,
          aiProviders: {
            ...defaultSettings.aiProviders,
            'builtin-ai': {
              apiKey: '',
              selectedModel: modelToSave,
              status: selectedModelReady ? 'connected' : 'invalid',
              statusMessage: selectedModelReady
                ? 'Ready (On-Device Neural Engine)'
                : 'AI model not installed. Install a model from Settings → AI Models to enable this feature.',
            }
          }
        }).catch(err => console.warn('[OnboardingContext] Failed to sync settings on onboarding complete:', err));

        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('ai-settings-changed'));
        }
        setCompleted(true);
        console.log('[OnboardingContext] Onboarding completed with local model:', modelToSave);
      }

      // Reset the flag so subsequent state updates can be saved
      isCompletingRef.current = false;
    } catch (error) {
      console.error('[OnboardingContext] Failed to complete onboarding:', error);
      isCompletingRef.current = false; // Reset flag on error
      throw error; // Re-throw so PermissionsStep can handle it
    }
  };

  // Start background downloads for models.
  const startBackgroundDownloads = async ({
    includeParakeet,
    includeSummary,
    summaryModel,
  }: StartBackgroundDownloadsOptions) => {
    console.log('[OnboardingContext] Starting background downloads:', {
      includeParakeet,
      includeSummary,
      summaryModel,
    });

    try {
      const shouldStartParakeet = includeParakeet && !parakeetDownloaded;
      const shouldStartSummary = includeSummary && !summaryModelDownloaded && !!summaryModel;

      if (!shouldStartParakeet && !shouldStartSummary) {
        if (includeSummary && !summaryModelDownloaded && !summaryModel) {
          console.warn('[OnboardingContext] Summary Model download skipped until recommendation is loaded');
        }
        return;
      }

      setIsBackgroundDownloading(true);

      // Start Parakeet download first (speech recognition - always required)
      if (shouldStartParakeet) {
        console.log('[OnboardingContext] Starting Parakeet download');
        invoke('parakeet_download_model', { modelName: PARAKEET_MODEL })
          .catch(err => console.error('[OnboardingContext] Parakeet download failed:', err));
      }

      // Start selected Summary Model download immediately so completion cannot race the request.
      if (shouldStartSummary && summaryModel) {
        requestSummaryModelDownload(summaryModel);
      }
    } catch (error) {
      console.error('[OnboardingContext] Failed to start background downloads:', error);
      setIsBackgroundDownloading(false);
      throw error;
    }
  };

  // Check if any models are currently downloading (for re-entry)
  const checkActiveDownloads = async () => {
    try {
      const models = await invoke<ModelAvailabilityInfo[]>('parakeet_get_available_models');
      let isDownloading = models.some(m => m.status && (typeof m.status === 'object' ? 'Downloading' in m.status : m.status === 'Downloading'));

      try {
        const summaryModels = await invoke<ModelAvailabilityInfo[]>('builtin_ai_list_models');
        if (summaryModels.some(m => m.status && (typeof m.status === 'object' ? 'downloading' in m.status || 'Downloading' in m.status : String(m.status).toLowerCase() === 'downloading'))) {
          isDownloading = true;
        }
      } catch {
        // Ignore if summary engine isn't initialized yet
      }

      if (isDownloading) {
        console.log('[OnboardingContext] Detected active background downloads on mount');
        setIsBackgroundDownloading(true);
      }
    } catch (error) {
      console.warn('[OnboardingContext] Failed to check active downloads:', error);
    }
  };

  const retryParakeetDownload = async () => {
    console.log('[OnboardingContext] Retrying Parakeet download');
    try {
      await invoke('parakeet_retry_download', { modelName: PARAKEET_MODEL });
    } catch (error) {
      console.error('[OnboardingContext] Retry failed:', error);
      throw error;
    }
  };

  const setPermissionStatus = useCallback((permission: keyof OnboardingPermissions, status: PermissionStatus) => {
    setPermissions((prev: OnboardingPermissions) => ({
      ...prev,
      [permission]: status,
    }));
  }, []);

  const goToStep = useCallback((step: number) => {
    setCurrentStep(Math.max(1, Math.min(step, totalSteps)));
  }, [totalSteps]);

  const goNext = useCallback(() => {
    setCurrentStep((prev: number) => {
      const next = prev + 1;
      return Math.min(next, totalSteps);
    });
  }, [totalSteps]);

  const goPrevious = useCallback(() => {
    setCurrentStep((prev: number) => {
      const previous = prev - 1;
      // Don't go below step 1
      return Math.max(previous, 1);
    });
  }, []);

  return (
    <OnboardingContext.Provider
      value={{
        currentStep,
        parakeetDownloaded,
        parakeetProgress,
        parakeetProgressInfo,
        summaryModelDownloaded,
        summaryModelProgress,
        summaryModelProgressInfo,
        selectedSummaryModel,
        recommendedSummaryModel,
        databaseExists,
        isBackgroundDownloading,
        isMac,
        totalSteps,
        parakeetCancelled,
        setParakeetCancelled,
        summaryCancelled,
        setSummaryCancelled,
        setupMode,
        setSetupMode,
        apiProvider,
        setApiProvider,
        apiKey,
        setApiKey,
        apiEndpoint,
        setApiEndpoint,
        apiModel,
        setApiModel,
        apiTestStatus,
        setApiTestStatus,
        apiErrorMessage,
        setApiErrorMessage,
        apiFetchedModels,
        setApiFetchedModels,
        availableDiskSpaceGb,
        checkDiskSpace,
        permissions,
        permissionsSkipped,
        goToStep,
        goNext,
        goPrevious,
        setParakeetDownloaded,
        setSummaryModelDownloaded,
        setSelectedSummaryModel,
        setDatabaseExists,
        setPermissionStatus,
        setPermissionsSkipped,
        completeOnboarding,
        startBackgroundDownloads,
        retryParakeetDownload,
      }}
    >
      {children}
    </OnboardingContext.Provider>
  );
}

export function useOnboarding() {
  const context = useContext(OnboardingContext);
  if (!context) {
    throw new Error('useOnboarding must be used within OnboardingProvider');
  }
  return context;
}
