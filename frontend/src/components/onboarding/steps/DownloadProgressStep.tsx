'use client';
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { useEffect, useState, useRef, useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Mic, Sparkles, Check, Loader2, RotateCw, XCircle, Download } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { OnboardingContainer } from '../OnboardingContainer';
import { AIProviderConnector } from '../shared/AIProviderConnector';
import { AudioToolsWizardRow, useAudioTools } from '@/components/settings/AudioToolsCard';
import { useOnboarding } from '@/contexts/OnboardingContext';
import { api } from '@/services/api';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { getDownloadTotalMb, getSummaryModelSizeMb } from '@/lib/onboarding-summary-model';
import type { ParakeetDownloadProgressEvent } from '@/lib/parakeet';
import type { ModelAvailabilityInfo } from '@/types';

const PARAKEET_MODEL = 'parakeet-tdt-0.6b-v3-int8';

type ModelStatus = 'queued' | 'downloading' | 'verifying' | 'ready' | 'failed' | 'cancelled';

interface ModelDownloadState {
  status: ModelStatus;
  progress: number;
  downloadedMb: number;
  totalMb: number;
  speedMbps: number;
  etaSeconds: number;
  error?: string;
}

export function DownloadProgressStep({ onComplete }: { onComplete?: () => void } = {}) {
  const {
    goNext,
    goPrevious,
    isMac,
    totalSteps,
    setupMode,
    selectedSummaryModel,
    setSelectedSummaryModel,
    recommendedSummaryModel,
    parakeetDownloaded,
    setParakeetDownloaded,
    summaryModelDownloaded,
    setSummaryModelDownloaded,
    parakeetCancelled,
    setParakeetCancelled,
    summaryCancelled,
    setSummaryCancelled,
    completeOnboarding,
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
    setApiFetchedModels,
  } = useOnboarding();

  const [isCompleting, setIsCompleting] = useState(false);
  const [audioToolsSkipped, setAudioToolsSkipped] = useState(false);
  const audioTools = useAudioTools();

  const targetSummaryModel = selectedSummaryModel || recommendedSummaryModel || '';
  const expectedSummaryMb = getSummaryModelSizeMb(targetSummaryModel || 'qwen3.5:4b') || 2614.0;

  const [parakeetState, setParakeetState] = useState<ModelDownloadState>({
    status: parakeetDownloaded ? 'ready' : parakeetCancelled ? 'cancelled' : 'queued',
    progress: parakeetDownloaded ? 100 : 0,
    downloadedMb: parakeetDownloaded ? 670.0 : 0,
    totalMb: 670.0,
    speedMbps: 0,
    etaSeconds: 0,
  });

  const [summaryState, setSummaryState] = useState<ModelDownloadState>({
    status: summaryModelDownloaded ? 'ready' : summaryCancelled ? 'cancelled' : 'queued',
    progress: summaryModelDownloaded ? 100 : 0,
    downloadedMb: summaryModelDownloaded ? expectedSummaryMb : 0,
    totalMb: expectedSummaryMb,
    speedMbps: 0,
    etaSeconds: 0,
  });

  const parakeetStartedRef = useRef(false);
  const summaryStartedRef = useRef(false);

  // Synchronize state when context changes (e.g. background verification finishes)
  useEffect(() => {
    if (parakeetDownloaded) {
      setParakeetCancelled(false);
      setParakeetState((prev) => ({
        ...prev,
        status: 'ready',
        progress: 100,
        downloadedMb: prev.totalMb || 670.0,
        error: undefined,
      }));
    }
  }, [parakeetDownloaded, setParakeetCancelled]);

  useEffect(() => {
    const resolvedMb = getSummaryModelSizeMb(targetSummaryModel || 'qwen3.5:4b') || 2614.0;
    if (summaryModelDownloaded) {
      setSummaryCancelled(false);
      setSummaryState((prev) => ({
        ...prev,
        status: 'ready',
        progress: 100,
        downloadedMb: resolvedMb,
        totalMb: resolvedMb,
        error: undefined,
      }));
    } else if (targetSummaryModel) {
      setSummaryState((prev) => ({
        ...prev,
        totalMb: resolvedMb,
      }));
    }
  }, [summaryModelDownloaded, targetSummaryModel, setSummaryCancelled]);

  // Ensure recommended summary model is resolved before local download starts,
  // and cancel any stray local summary download if the user switched to API mode.
  useEffect(() => {
    if (setupMode === 'api') {
      if (targetSummaryModel && summaryStartedRef.current && !summaryModelDownloaded) {
        invoke('builtin_ai_cancel_download', { modelName: targetSummaryModel }).catch(() => {});
        summaryStartedRef.current = false;
      }
      return;
    }

    if (!selectedSummaryModel && !recommendedSummaryModel) {
      invoke<string>('builtin_ai_get_recommended_model')
        .then((rec) => {
          if (rec) setSelectedSummaryModel(rec);
        })
        .catch(() => {
          setSelectedSummaryModel('qwen3.5:2b');
        });
    }
  }, [setupMode, selectedSummaryModel, recommendedSummaryModel, targetSummaryModel, summaryModelDownloaded, setSelectedSummaryModel]);

  // 1. Kick off or sync downloads cleanly on mount without restarting user-cancelled transfers
  useEffect(() => {
    let active = true;

    const startOrSyncParakeet = async () => {
      if (parakeetDownloaded || parakeetCancelled || parakeetStartedRef.current) return;
      parakeetStartedRef.current = true;
      try {
        const models = await invoke<ModelAvailabilityInfo[]>('parakeet_get_available_models').catch(() => []);
        const current = models.find((m) => m.name === PARAKEET_MODEL);
        const statusStr = current?.status
          ? typeof current.status === 'object'
            ? Object.keys(current.status)[0]
            : String(current.status)
          : '';

        if (statusStr === 'Available') {
          if (active) setParakeetDownloaded(true);
          return;
        }
        if (active) {
          setParakeetState((prev) => ({ ...prev, status: 'downloading', error: undefined }));
        }
        if (statusStr === 'Downloading') {
          return;
        }
        await invoke('parakeet_download_model', { modelName: PARAKEET_MODEL });
      } catch (err) {
        const errStr = String(err);
        if (!errStr.includes('already in progress') && active) {
          console.error('[DownloadProgressStep] Parakeet start failed:', err);
          setParakeetDownloaded(false);
          setParakeetState((prev) => ({
            ...prev,
            status: 'failed',
            progress: 0,
            downloadedMb: 0,
            error: errStr,
          }));
        }
      }
    };

    const startOrSyncSummary = async () => {
      if (setupMode !== 'local' || !targetSummaryModel || summaryModelDownloaded || summaryCancelled || summaryStartedRef.current) {
        return;
      }
      summaryStartedRef.current = true;
      try {
        const models = await invoke<ModelAvailabilityInfo[]>('builtin_ai_list_models').catch(() => []);
        const current = models.find((m) => m.name === targetSummaryModel);
        const statusStr = current?.status
          ? typeof current.status === 'object'
            ? Object.keys(current.status)[0].toLowerCase()
            : String(current.status).toLowerCase()
          : '';

        if (statusStr === 'available' || statusStr === 'ready') {
          if (active) setSummaryModelDownloaded(true);
          return;
        }
        if (active) {
          setSummaryState((prev) => ({ ...prev, status: 'downloading', error: undefined }));
        }
        if (statusStr === 'downloading') {
          return;
        }
        await invoke('builtin_ai_download_model', { modelName: targetSummaryModel });
      } catch (err) {
        const errStr = String(err);
        if (!errStr.includes('already in progress') && active) {
          console.error('[DownloadProgressStep] Summary start failed:', err);
          setSummaryModelDownloaded(false);
          setSummaryState((prev) => ({
            ...prev,
            status: 'failed',
            progress: 0,
            downloadedMb: 0,
            error: errStr,
          }));
        }
      }
    };

    startOrSyncParakeet();
    startOrSyncSummary();

    return () => {
      active = false;
    };
  }, [
    parakeetDownloaded,
    parakeetCancelled,
    summaryModelDownloaded,
    summaryCancelled,
    setupMode,
    targetSummaryModel,
    setParakeetDownloaded,
    setSummaryModelDownloaded,
  ]);

  // 2. Parakeet download progress event listeners
  useEffect(() => {
    const unlistenProgress = listen<ParakeetDownloadProgressEvent>(
      'parakeet-model-download-progress',
      (event) => {
        const { modelName, progress, downloaded_mb, total_mb, speed_mbps, status } = event.payload;
        if (modelName !== PARAKEET_MODEL) return;

        if (status === 'completed') {
          setParakeetDownloaded(true);
        } else if (status === 'cancelled') {
          setParakeetDownloaded(false);
        }

        setParakeetState((prev) => {
          if (status === 'completed') {
            const total = total_mb || 670.0;
            return {
              ...prev,
              status: 'ready',
              progress: 100,
              downloadedMb: total,
              totalMb: total,
              speedMbps: 0,
              etaSeconds: 0,
              error: undefined,
            };
          }
          if (status === 'cancelled') {
            return {
              ...prev,
              status: 'cancelled',
              progress: 0,
              downloadedMb: 0,
              speedMbps: 0,
              etaSeconds: 0,
            };
          }

          const curProg = Math.max(0, Math.min(99, progress ?? 0));
          return {
            ...prev,
            status: 'downloading',
            progress: curProg,
            downloadedMb: downloaded_mb ?? prev.downloadedMb,
            totalMb: total_mb || prev.totalMb,
            speedMbps: speed_mbps ?? prev.speedMbps,
            error: undefined,
          };
        });
      }
    );

    const unlistenComplete = listen<{ modelName: string }>(
      'parakeet-model-download-complete',
      (event) => {
        if (event.payload.modelName === PARAKEET_MODEL) {
          setParakeetDownloaded(true);
          setParakeetState((prev) => ({
            ...prev,
            status: 'ready',
            progress: 100,
            downloadedMb: prev.totalMb || 670.0,
            speedMbps: 0,
            etaSeconds: 0,
            error: undefined,
          }));
        }
      }
    );

    const unlistenError = listen<{ modelName: string; error: string }>(
      'parakeet-model-download-error',
      (event) => {
        if (event.payload.modelName === PARAKEET_MODEL) {
          setParakeetDownloaded(false);
          setParakeetState((prev) => ({
            ...prev,
            status: 'failed',
            progress: 0,
            downloadedMb: 0,
            error: event.payload.error || 'Download failed',
            speedMbps: 0,
            etaSeconds: 0,
          }));
        }
      }
    );

    return () => {
      unlistenProgress.then((fn) => fn());
      unlistenComplete.then((fn) => fn());
      unlistenError.then((fn) => fn());
    };
  }, [setParakeetDownloaded]);

  // 3. Summary model download progress event listeners
  useEffect(() => {
    if (setupMode !== 'local') return;

    const unlisten = listen<{
      model: string;
      progress: number;
      downloaded_mb?: number;
      total_mb?: number;
      speed_mbps?: number;
      status: string;
      error?: string;
    }>('builtin-ai-download-progress', (event) => {
      const { model, progress, downloaded_mb, total_mb, speed_mbps, status, error } = event.payload;
      const currentTarget = selectedSummaryModel || recommendedSummaryModel || 'qwen3.5:4b';
      if (model && model !== currentTarget) return;

      const fallbackMb = getSummaryModelSizeMb(currentTarget) || 2614.0;
      const finalTotalMb = getDownloadTotalMb(total_mb, currentTarget) || fallbackMb;

      if (status === 'error' || status === 'cancelled') {
        setSummaryModelDownloaded(false);
      } else if (status === 'completed') {
        setSummaryModelDownloaded(true);
      }

      setSummaryState((prev) => {
        if (status === 'error') {
          return {
            ...prev,
            status: 'failed',
            progress: 0,
            downloadedMb: 0,
            error: error || 'Summary download error',
            speedMbps: 0,
            etaSeconds: 0,
          };
        }
        if (status === 'cancelled') {
          return {
            ...prev,
            status: 'cancelled',
            progress: 0,
            downloadedMb: 0,
            speedMbps: 0,
            etaSeconds: 0,
          };
        }
        if (status === 'completed') {
          return {
            ...prev,
            status: 'ready',
            progress: 100,
            downloadedMb: finalTotalMb,
            totalMb: finalTotalMb,
            speedMbps: 0,
            etaSeconds: 0,
            error: undefined,
          };
        }

        const curProg = Math.max(0, Math.min(99, progress ?? 0));
        return {
          ...prev,
          status: 'downloading',
          progress: curProg,
          downloadedMb: downloaded_mb ?? prev.downloadedMb,
          totalMb: finalTotalMb,
          speedMbps: speed_mbps ?? prev.speedMbps,
          error: undefined,
        };
      });
    });

    return () => {
      unlisten.then((fn) => fn());
    };
  }, [setupMode, selectedSummaryModel, recommendedSummaryModel, setSummaryModelDownloaded]);

  // Cancel / Retry Handlers
  const handleCancelParakeet = async () => {
    setParakeetCancelled(true);
    try {
      await invoke('parakeet_cancel_download', { modelName: PARAKEET_MODEL });
      setParakeetDownloaded(false);
      setParakeetState((prev) => ({
        ...prev,
        status: 'cancelled',
        progress: 0,
        downloadedMb: 0,
        speedMbps: 0,
      }));
    } catch (e) {
      console.error('[DownloadProgressStep] Cancel parakeet failed:', e);
    }
  };

  const handleRetryParakeet = async () => {
    setParakeetCancelled(false);
    parakeetStartedRef.current = true;
    setParakeetDownloaded(false);
    setParakeetState((prev) => ({
      ...prev,
      status: 'downloading',
      error: undefined,
      progress: 0,
      downloadedMb: 0,
      speedMbps: 0,
    }));
    try {
      await invoke('parakeet_retry_download', { modelName: PARAKEET_MODEL });
    } catch (e) {
      console.error('[DownloadProgressStep] Retry parakeet failed:', e);
      setParakeetState((prev) => ({
        ...prev,
        status: 'failed',
        error: String(e),
        progress: 0,
        downloadedMb: 0,
      }));
    }
  };

  const handleCancelSummary = async () => {
    const targetModel = targetSummaryModel || 'qwen3.5:4b';
    setSummaryCancelled(true);
    try {
      await invoke('builtin_ai_cancel_download', { modelName: targetModel });
      setSummaryModelDownloaded(false);
      setSummaryState((prev) => ({
        ...prev,
        status: 'cancelled',
        progress: 0,
        downloadedMb: 0,
        speedMbps: 0,
      }));
    } catch (e) {
      console.error('[DownloadProgressStep] Cancel summary failed:', e);
    }
  };

  const handleRetrySummary = async () => {
    setSummaryCancelled(false);
    summaryStartedRef.current = true;
    setSummaryModelDownloaded(false);
    const targetModel = targetSummaryModel || 'qwen3.5:4b';
    setSummaryState((prev) => ({
      ...prev,
      status: 'downloading',
      error: undefined,
      progress: 0,
      downloadedMb: 0,
      speedMbps: 0,
    }));
    try {
      await invoke('builtin_ai_download_model', { modelName: targetModel });
    } catch (e) {
      console.error('[DownloadProgressStep] Retry summary failed:', e);
      setSummaryState((prev) => ({
        ...prev,
        status: 'failed',
        error: String(e),
        progress: 0,
        downloadedMb: 0,
      }));
    }
  };

  // Continue gating logic
  const isTranscriptionReady = parakeetState.status === 'ready' && parakeetDownloaded;
  const isApiReady = setupMode === 'api' ? apiTestStatus === 'connected' : true;
  const canContinue = isTranscriptionReady && isApiReady && !isCompleting;

  const handleContinue = async () => {
    if (!canContinue) return;

    if (isMac) {
      if (setupMode === 'api') {
        const modelToSave = apiModel || 'gpt-4o-mini';
        const normFrontendProv = apiProvider === 'gemini' ? 'google' : apiProvider === 'claude' ? 'anthropic' : apiProvider;
        try {
          await api.aiProviderSave({
            provider: apiProvider,
            model: modelToSave,
            endpoint: apiEndpoint.trim() || undefined,
            apiKey: apiKey.trim() || undefined,
          });
          await api.setDefaultLlm({
            provider: apiProvider,
            model: modelToSave,
            endpoint: apiEndpoint.trim() || undefined,
            apiKey: apiKey.trim() || undefined,
          });
          await api.updateSettings({
            activeAIProvider: normFrontendProv,
            selectedModel: modelToSave,
            summaryProvider: normFrontendProv,
            summaryModel: modelToSave,
          });
        } catch (e) {
          console.warn('[DownloadProgressStep] Failed to pre-save API provider:', e);
        }
      }
      // On macOS, navigate to permissions step
      goNext();
    } else {
      // Non-macOS: complete onboarding immediately
      setIsCompleting(true);
      try {
        await completeOnboarding();
        onComplete?.();
      } catch (e) {
        console.error('[DownloadProgressStep] Failed to complete onboarding:', e);
        toast.error('Failed to complete onboarding');
      } finally {
        setIsCompleting(false);
      }
    }
  };

  // Render a single download card matching the old design
  const renderDownloadCard = (
    title: string,
    icon: React.ReactNode,
    state: ModelDownloadState,
    unit: string,
    onCancel: () => void,
    onRetry: () => void
  ) => {
    const isReady = state.status === 'ready';
    const isDownloading = state.status === 'downloading';
    const isFailed = state.status === 'failed';
    const isCancelled = state.status === 'cancelled';

    return (
      <div className="bg-white rounded-2xl border border-[#e5e7eb] shadow-sm p-5 space-y-3 text-left">
        {/* Top Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0 text-gray-700">
              {icon}
            </div>
            <div>
              <h3 className="font-semibold text-gray-900 text-base">{title}</h3>
              <p className="text-sm text-gray-500 font-medium">
                {state.totalMb.toFixed(1)} {unit}
              </p>
              {title === 'Transcription Engine' && (
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Parakeet v3 &bull; Used by Meetings &amp; AI Interpreter (no extra interpreter model download needed)
                </p>
              )}
            </div>
          </div>

          {/* Right Status Indicator */}
          <div className="flex items-center gap-2">
            {isDownloading && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onCancel}
                  title="Cancel download"
                  className="text-gray-400 hover:text-gray-600 transition p-1 cursor-pointer"
                >
                  <XCircle className="w-4 h-4" />
                </button>
                <Loader2 className="w-5 h-5 text-gray-700 animate-spin" />
              </div>
            )}
            {isReady && (
              <div className="w-6 h-6 rounded-full bg-[#004CB3] flex items-center justify-center text-white shadow-2xs">
                <Check className="w-3.5 h-3.5 text-white stroke-[2.5]" />
              </div>
            )}
            {isFailed && (
              <span className="text-xs font-semibold text-red-600 bg-red-50 border border-red-200 px-2 py-0.5 rounded-md">
                Failed
              </span>
            )}
            {isCancelled && (
              <span className="text-xs font-semibold text-gray-600 bg-gray-100 px-2 py-0.5 rounded-md">
                Cancelled
              </span>
            )}
          </div>
        </div>

        {/* Progress Bar & Stats */}
        <div className="space-y-1.5 pt-1">
          <div className="w-full h-2 bg-gray-200 rounded-full overflow-hidden">
            <div
              className={cn(
                'h-full rounded-full transition-all duration-300',
                isReady
                  ? 'bg-[#004CB3]'
                  : 'bg-gradient-to-r from-[#2563eb] to-[#1d4ed8]'
              )}
              style={{ width: `${Math.min(100, Math.max(0, state.progress))}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-xs text-gray-500 font-medium">
            <span>
              {state.downloadedMb.toFixed(1)} {unit} / {state.totalMb.toFixed(1)} {unit}
            </span>
            <div className="flex items-center gap-2">
              {state.speedMbps > 0 && !isReady && (
                <span className="text-gray-500">
                  {state.speedMbps.toFixed(1)} {unit}/s
                </span>
              )}
              <span className="font-bold text-gray-900">
                {Math.round(state.progress)}%
              </span>
            </div>
          </div>
        </div>

        {/* Error / Retry Box */}
        {(isFailed || isCancelled) && (
          <div className="p-3 bg-red-50 border border-red-200/80 rounded-xl flex items-center justify-between gap-3 mt-2">
            <p className="text-xs text-red-700 font-medium truncate">
              {state.error || (isCancelled ? 'Download cancelled' : 'Download failed')}
            </p>
            <button
              type="button"
              onClick={onRetry}
              className="px-3 py-1 bg-gray-900 hover:bg-gray-800 text-white text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer flex-shrink-0"
            >
              <RotateCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        )}
      </div>
    );
  };

  const isLocal = setupMode === 'local';
  const areModelsReady =
    isTranscriptionReady && (setupMode === 'api' ? apiTestStatus === 'connected' : summaryModelDownloaded && summaryState.status === 'ready');
  const continueHelperText =
    setupMode === 'api' && isTranscriptionReady && apiTestStatus !== 'connected'
      ? 'Test the connection to continue'
      : undefined;

  return (
    <OnboardingContainer
      title={isLocal ? 'Getting things ready' : 'Connect and download'}
      description={
        isLocal
          ? areModelsReady
            ? 'Your AI models are installed and ready on-device.'
            : 'You can start using Minomeet after downloading the Transcription Engine.'
          : areModelsReady
            ? 'Your API provider and transcription model are connected and ready.'
            : 'Set up your API provider and download the transcription model to begin.'
      }
      step={3}
      totalSteps={totalSteps}
      onNext={handleContinue}
      onPrevious={goPrevious}
      canGoNext={canContinue}
      isNextLoading={isCompleting}
      nextLabel={isCompleting ? 'Finalizing...' : 'Continue'}
      helperText={continueHelperText}
      showBackButton={true}
    >
      <div className="w-full max-w-xl space-y-4">
        {/* Transcription Engine Card (Always required) */}
        {renderDownloadCard(
          'Transcription Engine',
          <Mic className="w-5 h-5 text-gray-700" />,
          parakeetState,
          'MB',
          handleCancelParakeet,
          handleRetryParakeet
        )}

        {/* Mode-specific second card */}
        {isLocal ? (
          // Summary Engine Download Card (Local Mode)
          renderDownloadCard(
            'Summary Engine',
            <Sparkles className="w-5 h-5 text-gray-700" />,
            summaryState,
            'MiB',
            handleCancelSummary,
            handleRetrySummary
          )
        ) : (
          // API Provider Connector Card (API Mode)
          <AIProviderConnector
            provider={apiProvider}
            apiKey={apiKey}
            model={apiModel}
            endpoint={apiEndpoint}
            onProviderChange={setApiProvider}
            onApiKeyChange={setApiKey}
            onModelChange={setApiModel}
            onEndpointChange={setApiEndpoint}
            onModelsFetched={setApiFetchedModels}
            onTestStart={() => {
              setApiTestStatus('testing');
              setApiErrorMessage(undefined);
            }}
            onTestResult={(success, err) => {
              setApiTestStatus(success ? 'connected' : err === undefined ? 'not_tested' : 'error');
              setApiErrorMessage(err);
            }}
            testStatus={apiTestStatus}
            errorMessage={apiErrorMessage}
          />
        )}

        <AudioToolsWizardRow
          status={audioTools.status}
          loaded={audioTools.loaded}
          skipped={audioToolsSkipped}
          onDownload={audioTools.startDownload}
          onPause={audioTools.pauseDownload}
          onCancel={audioTools.cancelDownload}
          onSkip={() => setAudioToolsSkipped(true)}
        />

        {/* Old Info Message Banner (LOCAL mode only when Transcription is downloaded) */}
        <AnimatePresence>
          {isLocal && isTranscriptionReady && !summaryModelDownloaded && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
              className="bg-[#eff6ff] border border-blue-100 rounded-2xl p-4 text-sm text-[#1e3a8a] flex items-start gap-3 shadow-xs text-left"
            >
              <Download className="w-5 h-5 text-[#2563eb] flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-[#1e3a8a]">
                  You can continue while this finishes
                </p>
                <p className="text-blue-700/90 text-xs mt-0.5 leading-relaxed">
                  Download will continue in the background.
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </OnboardingContainer>
  );
}
