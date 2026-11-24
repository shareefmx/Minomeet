'use client';

import React, { useEffect, useState, useRef, useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Mic, Sparkles, Check, Loader2, RotateCw, XCircle, Download } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { OnboardingContainer } from '../OnboardingContainer';
import { AIProviderConnector } from '../shared/AIProviderConnector';
import { useOnboarding } from '@/contexts/OnboardingContext';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import type { ParakeetDownloadProgressEvent } from '@/lib/parakeet';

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
    setupMode,
    selectedSummaryModel,
    recommendedSummaryModel,
    parakeetDownloaded,
    setParakeetDownloaded,
    summaryModelDownloaded,
    setSummaryModelDownloaded,
    startBackgroundDownloads,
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
  } = useOnboarding();

  const [isMac, setIsMac] = useState(true);
  const [isCompleting, setIsCompleting] = useState(false);

  const [parakeetState, setParakeetState] = useState<ModelDownloadState>({
    status: parakeetDownloaded ? 'ready' : 'queued',
    progress: parakeetDownloaded ? 100 : 0,
    downloadedMb: parakeetDownloaded ? 639.6 : 0,
    totalMb: 639.6,
    speedMbps: 0,
    etaSeconds: 0,
  });

  const [summaryState, setSummaryState] = useState<ModelDownloadState>({
    status: summaryModelDownloaded ? 'ready' : 'queued',
    progress: summaryModelDownloaded ? 100 : 0,
    downloadedMb: summaryModelDownloaded ? 2614.0 : 0,
    totalMb: 2614.0,
    speedMbps: 0,
    etaSeconds: 0,
  });

  const parakeetStartedRef = useRef(false);
  const summaryStartedRef = useRef(false);

  useEffect(() => {
    const checkPlatform = async () => {
      try {
        const { platform } = await import('@tauri-apps/plugin-os');
        setIsMac(platform() === 'macos');
      } catch {
        setIsMac(typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac'));
      }
    };
    checkPlatform();
  }, []);

  // 1. Kick off downloads on mount
  useEffect(() => {
    // Start Parakeet download if not downloaded
    if (!parakeetDownloaded && !parakeetStartedRef.current) {
      parakeetStartedRef.current = true;
      setParakeetState((prev) => ({ ...prev, status: 'downloading' }));
      invoke('parakeet_download_model', { modelName: PARAKEET_MODEL }).catch((err) => {
        const errStr = String(err);
        if (!errStr.includes('already in progress')) {
          console.error('[DownloadProgressStep] Parakeet start failed:', err);
          setParakeetState((prev) => ({
            ...prev,
            status: 'failed',
            error: errStr,
          }));
        }
      });
    }

    // Start summary model download only in local mode
    if (setupMode === 'local' && !summaryModelDownloaded && !summaryStartedRef.current) {
      summaryStartedRef.current = true;
      const targetModel = selectedSummaryModel || recommendedSummaryModel || 'qwen3.5:4b';
      setSummaryState((prev) => ({ ...prev, status: 'downloading' }));
      invoke('builtin_ai_download_model', { modelName: targetModel }).catch((err) => {
        const errStr = String(err);
        if (!errStr.includes('already in progress')) {
          console.error('[DownloadProgressStep] Summary start failed:', err);
          setSummaryState((prev) => ({
            ...prev,
            status: 'failed',
            error: errStr,
          }));
        }
      });
    }
  }, [
    parakeetDownloaded,
    summaryModelDownloaded,
    setupMode,
    selectedSummaryModel,
    recommendedSummaryModel,
  ]);

  // 2. Parakeet download progress event listeners
  useEffect(() => {
    const unlistenProgress = listen<ParakeetDownloadProgressEvent>(
      'parakeet-model-download-progress',
      (event) => {
        const { modelName, progress, downloaded_mb, total_mb, speed_mbps, status } = event.payload;
        if (modelName !== PARAKEET_MODEL) return;

        setParakeetState((prev) => {
          if (status === 'completed') {
            setParakeetDownloaded(true);
            return {
              ...prev,
              status: 'ready',
              progress: 100,
              downloadedMb: total_mb ?? 639.6,
              totalMb: total_mb ?? 639.6,
              speedMbps: 0,
              etaSeconds: 0,
            };
          }
          if (status === 'cancelled') {
            return {
              ...prev,
              status: 'cancelled',
              speedMbps: 0,
              etaSeconds: 0,
            };
          }

          const curProg = Math.max(prev.progress, progress ?? 0);
          return {
            ...prev,
            status: 'downloading',
            progress: curProg,
            downloadedMb: downloaded_mb ?? prev.downloadedMb,
            totalMb: total_mb ?? prev.totalMb,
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
            downloadedMb: prev.totalMb || 639.6,
            speedMbps: 0,
            etaSeconds: 0,
          }));
        }
      }
    );

    const unlistenError = listen<{ modelName: string; error: string }>(
      'parakeet-model-download-error',
      (event) => {
        if (event.payload.modelName === PARAKEET_MODEL) {
          setParakeetState((prev) => ({
            ...prev,
            status: 'failed',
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
      const { progress, downloaded_mb, total_mb, speed_mbps, status, error } = event.payload;

      setSummaryState((prev) => {
        if (status === 'completed' || progress >= 100) {
          setSummaryModelDownloaded(true);
          return {
            ...prev,
            status: 'ready',
            progress: 100,
            downloadedMb: total_mb ?? 2614.0,
            totalMb: total_mb ?? 2614.0,
            speedMbps: 0,
            etaSeconds: 0,
          };
        }
        if (status === 'error') {
          return {
            ...prev,
            status: 'failed',
            error: error || 'Summary download error',
            speedMbps: 0,
            etaSeconds: 0,
          };
        }
        if (status === 'cancelled') {
          return {
            ...prev,
            status: 'cancelled',
            speedMbps: 0,
            etaSeconds: 0,
          };
        }

        const curProg = Math.max(prev.progress, progress ?? 0);
        return {
          ...prev,
          status: 'downloading',
          progress: curProg,
          downloadedMb: downloaded_mb ?? prev.downloadedMb,
          totalMb: total_mb ?? prev.totalMb,
          speedMbps: speed_mbps ?? prev.speedMbps,
          error: undefined,
        };
      });
    });

    return () => {
      unlisten.then((fn) => fn());
    };
  }, [setupMode, setSummaryModelDownloaded]);

  // Cancel / Retry Handlers
  const handleCancelParakeet = async () => {
    try {
      await invoke('parakeet_cancel_download', { modelName: PARAKEET_MODEL });
      setParakeetState((prev) => ({ ...prev, status: 'cancelled' }));
    } catch (e) {
      console.error('[DownloadProgressStep] Cancel parakeet failed:', e);
    }
  };

  const handleRetryParakeet = async () => {
    setParakeetState((prev) => ({
      ...prev,
      status: 'downloading',
      error: undefined,
      progress: 0,
    }));
    try {
      await invoke('parakeet_retry_download', { modelName: PARAKEET_MODEL });
    } catch (e) {
      console.error('[DownloadProgressStep] Retry parakeet failed:', e);
      setParakeetState((prev) => ({
        ...prev,
        status: 'failed',
        error: String(e),
      }));
    }
  };

  const handleCancelSummary = async () => {
    const targetModel = selectedSummaryModel || recommendedSummaryModel || 'qwen3.5:4b';
    try {
      await invoke('builtin_ai_cancel_download', { modelName: targetModel });
      setSummaryState((prev) => ({ ...prev, status: 'cancelled' }));
    } catch (e) {
      console.error('[DownloadProgressStep] Cancel summary failed:', e);
    }
  };

  const handleRetrySummary = async () => {
    const targetModel = selectedSummaryModel || recommendedSummaryModel || 'qwen3.5:4b';
    setSummaryState((prev) => ({
      ...prev,
      status: 'downloading',
      error: undefined,
      progress: 0,
    }));
    try {
      await invoke('builtin_ai_download_model', { modelName: targetModel });
    } catch (e) {
      console.error('[DownloadProgressStep] Retry summary failed:', e);
      setSummaryState((prev) => ({
        ...prev,
        status: 'failed',
        error: String(e),
      }));
    }
  };

  // Continue gating logic
  const isTranscriptionReady = parakeetState.status === 'ready' || parakeetDownloaded;
  const isApiReady = setupMode === 'api' ? apiTestStatus === 'connected' : true;
  const canContinue = isTranscriptionReady && isApiReady && !isCompleting;

  const handleContinue = async () => {
    if (!canContinue) return;

    if (isMac) {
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
              <div className="w-6 h-6 rounded-full bg-[#2563eb] flex items-center justify-center text-white shadow-2xs">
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
                  ? 'bg-[#2563eb]'
                  : 'bg-gradient-to-r from-[#4f46e5] to-[#312e81]'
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

  return (
    <OnboardingContainer
      title={isLocal ? 'Getting things ready' : 'Connect and download'}
      description={
        isLocal
          ? 'You can start using Minomeet after downloading the Transcription Engine.'
          : 'Set up your API provider and download the transcription model to begin.'
      }
      step={3}
      totalSteps={4}
      onNext={handleContinue}
      onPrevious={goPrevious}
      canGoNext={canContinue}
      isNextLoading={isCompleting}
      nextLabel={isCompleting ? 'Finalizing...' : 'Continue'}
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
            onTestResult={(success, err) => {
              setApiTestStatus(success ? 'connected' : 'error');
              setApiErrorMessage(err);
            }}
            testStatus={apiTestStatus}
            errorMessage={apiErrorMessage}
          />
        )}

        {/* Old Info Message Banner (LOCAL mode only when Transcription is downloaded) */}
        <AnimatePresence>
          {isLocal && isTranscriptionReady && !summaryModelDownloaded && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
              className="bg-[#eef2ff] border border-indigo-100 rounded-2xl p-4 text-sm text-indigo-950 flex items-start gap-3 shadow-xs text-left"
            >
              <Download className="w-5 h-5 text-indigo-600 flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-indigo-900">
                  You can continue while this finishes
                </p>
                <p className="text-indigo-700/90 text-xs mt-0.5 leading-relaxed">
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
