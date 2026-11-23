'use client';

import React, { useEffect, useState, useRef, useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Mic, Sparkles, Check, Loader2, RotateCw, XCircle } from 'lucide-react';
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
    downloadedMb: parakeetDownloaded ? 640 : 0,
    totalMb: 640,
    speedMbps: 0,
    etaSeconds: 0,
  });

  const [summaryState, setSummaryState] = useState<ModelDownloadState>({
    status: summaryModelDownloaded ? 'ready' : 'queued',
    progress: summaryModelDownloaded ? 100 : 0,
    downloadedMb: summaryModelDownloaded ? 2614 : 0,
    totalMb: 2614,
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

  // Format ETA helper
  const formatEta = (seconds: number) => {
    if (seconds <= 0) return '';
    if (seconds < 60) return `${seconds}s left`;
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}m ${secs}s left`;
  };

  // 1. Kick off downloads on mount
  useEffect(() => {
    if (!parakeetStartedRef.current && !parakeetDownloaded) {
      parakeetStartedRef.current = true;
      setParakeetState(prev => ({ ...prev, status: 'downloading' }));
      startBackgroundDownloads({
        includeParakeet: true,
        includeSummary: false,
      }).catch(err => {
        console.error('Failed to start Parakeet download:', err);
        setParakeetState(prev => ({ ...prev, status: 'failed', error: String(err) }));
      });
    }

    if (setupMode === 'local' && !summaryStartedRef.current && !summaryModelDownloaded) {
      const modelToDownload = selectedSummaryModel || recommendedSummaryModel || 'qwen3.5:4b';
      summaryStartedRef.current = true;
      setSummaryState(prev => ({ ...prev, status: 'downloading' }));
      startBackgroundDownloads({
        includeParakeet: false,
        includeSummary: true,
        summaryModel: modelToDownload,
      }).catch(err => {
        console.error('Failed to start Summary model download:', err);
        setSummaryState(prev => ({ ...prev, status: 'failed', error: String(err) }));
      });
    }
  }, [setupMode, parakeetDownloaded, summaryModelDownloaded, selectedSummaryModel, recommendedSummaryModel, startBackgroundDownloads]);

  // 2. Parakeet progress listeners with cleanup
  useEffect(() => {
    let unmounted = false;

    const unlistenProgress = listen<ParakeetDownloadProgressEvent>(
      'parakeet-model-download-progress',
      (event) => {
        if (unmounted) return;
        const { modelName, progress, downloaded_mb, total_mb, speed_mbps, status } = event.payload;
        if (modelName !== PARAKEET_MODEL) return;

        if (status === 'cancelled') {
          setParakeetState(prev => ({
            ...prev,
            status: 'cancelled',
            progress: 0,
            downloadedMb: 0,
            speedMbps: 0,
            etaSeconds: 0,
          }));
          return;
        }

        const validTotalMb = total_mb && total_mb > 0 ? total_mb : 640;
        const validDownloadedMb = downloaded_mb ?? 0;
        const validSpeed = speed_mbps ?? 0;
        const remainingMb = Math.max(0, validTotalMb - validDownloadedMb);
        const etaSeconds = validSpeed > 0 ? Math.round(remainingMb / validSpeed) : 0;

        setParakeetState(prev => {
          const nextProgress = Math.max(prev.progress, Math.min(100, progress));
          const nextStatus: ModelStatus =
            status === 'completed' || nextProgress >= 100
              ? 'ready'
              : nextProgress >= 99 && validDownloadedMb >= validTotalMb * 0.98
              ? 'verifying'
              : 'downloading';

          return {
            status: nextStatus,
            progress: nextProgress,
            downloadedMb: Math.max(prev.downloadedMb, validDownloadedMb),
            totalMb: validTotalMb,
            speedMbps: validSpeed,
            etaSeconds,
            error: undefined,
          };
        });

        if (status === 'completed' || progress >= 100) {
          setParakeetDownloaded(true);
        }
      }
    );

    const unlistenComplete = listen<{ modelName: string }>(
      'parakeet-model-download-complete',
      (event) => {
        if (unmounted) return;
        if (event.payload.modelName === PARAKEET_MODEL) {
          setParakeetState(prev => ({
            ...prev,
            status: 'ready',
            progress: 100,
            downloadedMb: prev.totalMb,
            speedMbps: 0,
            etaSeconds: 0,
          }));
          setParakeetDownloaded(true);
        }
      }
    );

    const unlistenError = listen<{ modelName: string; error: string }>(
      'parakeet-model-download-error',
      (event) => {
        if (unmounted) return;
        if (event.payload.modelName === PARAKEET_MODEL) {
          setParakeetState(prev => ({
            ...prev,
            status: 'failed',
            error: event.payload.error,
          }));
        }
      }
    );

    return () => {
      unmounted = true;
      unlistenProgress.then(fn => fn());
      unlistenComplete.then(fn => fn());
      unlistenError.then(fn => fn());
    };
  }, [setParakeetDownloaded]);

  // 3. Summary progress listeners with cleanup
  useEffect(() => {
    if (setupMode !== 'local') return;
    let unmounted = false;

    const unlisten = listen<{
      model: string;
      progress: number;
      downloaded_mb?: number;
      total_mb?: number;
      speed_mbps?: number;
      status: string;
      error?: string;
    }>('builtin-ai-download-progress', (event) => {
      if (unmounted) return;
      const { progress, downloaded_mb, total_mb, speed_mbps, status, error } = event.payload;

      if (status === 'error') {
        setSummaryState(prev => ({
          ...prev,
          status: 'failed',
          error,
        }));
        return;
      }

      const validTotalMb = total_mb && total_mb > 0 ? total_mb : 2614;
      const validDownloadedMb = downloaded_mb ?? 0;
      const validSpeed = speed_mbps ?? 0;
      const remainingMb = Math.max(0, validTotalMb - validDownloadedMb);
      const etaSeconds = validSpeed > 0 ? Math.round(remainingMb / validSpeed) : 0;

      setSummaryState(prev => {
        const nextProgress = Math.max(prev.progress, Math.min(100, progress));
        const nextStatus: ModelStatus =
          status === 'completed' || nextProgress >= 100
            ? 'ready'
            : nextProgress >= 99
            ? 'verifying'
            : 'downloading';

        return {
          status: nextStatus,
          progress: nextProgress,
          downloadedMb: Math.max(prev.downloadedMb, validDownloadedMb),
          totalMb: validTotalMb,
          speedMbps: validSpeed,
          etaSeconds,
          error: undefined,
        };
      });

      if (status === 'completed' || progress >= 100) {
        setSummaryModelDownloaded(true);
      }
    });

    return () => {
      unmounted = true;
      unlisten.then(fn => fn());
    };
  }, [setupMode, setSummaryModelDownloaded]);

  // Cancel handlers
  const handleCancelParakeet = async () => {
    try {
      await invoke('parakeet_cancel_download', { modelName: PARAKEET_MODEL });
      setParakeetState(prev => ({ ...prev, status: 'cancelled', progress: 0, downloadedMb: 0 }));
    } catch (e) {
      console.error('Failed to cancel parakeet download:', e);
    }
  };

  const handleRetryParakeet = async () => {
    setParakeetState(prev => ({ ...prev, status: 'downloading', error: undefined }));
    try {
      await invoke('parakeet_retry_download', { modelName: PARAKEET_MODEL });
    } catch (e) {
      console.error('Failed to retry parakeet download:', e);
      setParakeetState(prev => ({ ...prev, status: 'failed', error: String(e) }));
    }
  };

  const handleCancelSummary = async () => {
    try {
      const modelName = selectedSummaryModel || recommendedSummaryModel || 'qwen3.5:4b';
      await invoke('builtin_ai_cancel_download', { modelName });
      setSummaryState(prev => ({ ...prev, status: 'cancelled', progress: 0, downloadedMb: 0 }));
    } catch (e) {
      console.error('Failed to cancel summary download:', e);
    }
  };

  const handleRetrySummary = async () => {
    setSummaryState(prev => ({ ...prev, status: 'downloading', error: undefined }));
    try {
      const modelName = selectedSummaryModel || recommendedSummaryModel || 'qwen3.5:4b';
      await invoke('builtin_ai_download_model', { modelName });
    } catch (e) {
      console.error('Failed to retry summary download:', e);
      setSummaryState(prev => ({ ...prev, status: 'failed', error: String(e) }));
    }
  };

  // Continue Handler
  const handleContinue = async () => {
    // If local mode and summary is still downloading, notify background
    if (setupMode === 'local' && summaryState.status !== 'ready') {
      toast.info('Summary model downloading in background', {
        description: 'You can start using the app now. Meeting summaries will activate once complete.',
        duration: 5000,
      });
    }

    if (isMac) {
      goNext();
    } else {
      setIsCompleting(true);
      try {
        await completeOnboarding();
        if (typeof window !== 'undefined') {
          localStorage.setItem('minomeet_first_time_setup_completed', 'true');
        }
        if (onComplete) {
          onComplete();
        } else {
          window.location.reload();
        }
      } catch (e) {
        console.error('Failed to complete setup:', e);
        toast.error('Failed to complete setup. Please try again.');
        setIsCompleting(false);
      }
    }
  };

  // Validation conditions for Continue button
  const isParakeetReady = parakeetState.status === 'ready' || parakeetDownloaded;
  const isSummaryReady = summaryState.status === 'ready' || summaryModelDownloaded;
  const isApiTested = apiTestStatus === 'connected';

  // Allowed to continue:
  // If LOCAL: Parakeet must be ready. If summary not ready, it allows background continue if parakeet is ready!
  // If API: Parakeet must be ready AND API test passed.
  const canContinue = setupMode === 'local'
    ? isParakeetReady
    : (isParakeetReady && isApiTested);

  // Overall progress calculation
  const totalWeightMb = setupMode === 'local'
    ? parakeetState.totalMb + summaryState.totalMb
    : parakeetState.totalMb;

  const downloadedWeightMb = setupMode === 'local'
    ? parakeetState.downloadedMb + summaryState.downloadedMb
    : parakeetState.downloadedMb;

  const overallProgress = totalWeightMb > 0
    ? Math.min(100, Math.round((downloadedWeightMb / totalWeightMb) * 100))
    : 0;

  // Render individual download card
  const renderDownloadCard = (
    title: string,
    modelName: string,
    icon: React.ReactNode,
    state: ModelDownloadState,
    onCancel: () => void,
    onRetry: () => void
  ) => {
    const isReady = state.status === 'ready';
    const isVerifying = state.status === 'verifying';
    const isDownloading = state.status === 'downloading';
    const isFailed = state.status === 'failed' || state.status === 'cancelled';

    return (
      <div className="bg-white rounded-2xl border border-gray-200/90 shadow-2xs p-4 sm:p-4.5 space-y-3 text-left">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={cn(
                'w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0',
                isReady
                  ? 'bg-emerald-50 text-emerald-600'
                  : 'bg-blue-50 text-blue-600'
              )}
            >
              {icon}
            </div>
            <div className="min-w-0">
              <h3 className="font-semibold text-gray-900 text-sm tracking-tight truncate">
                {title}
              </h3>
              <p className="text-xs text-gray-500 font-mono">
                {modelName} • {state.totalMb >= 1000 ? `${(state.totalMb / 1024).toFixed(1)} GB` : `${state.totalMb} MB`}
              </p>
            </div>
          </div>

          {/* Status Badge */}
          <div className="flex-shrink-0">
            {isReady && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                Ready
              </span>
            )}
            {isVerifying && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200">
                <Loader2 className="w-3 h-3 animate-spin" />
                Verifying model...
              </span>
            )}
            {isDownloading && (
              <span className="text-xs font-semibold text-indigo-600 font-mono">
                {state.progress}%
              </span>
            )}
            {state.status === 'queued' && (
              <span className="text-xs text-gray-400 font-medium">Queued</span>
            )}
            {isFailed && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg transition cursor-pointer"
              >
                <RotateCw className="w-3 h-3" />
                Retry
              </button>
            )}
          </div>
        </div>

        {/* Progress Bar & Real Metrics */}
        {(isDownloading || isVerifying || isReady) && (
          <div className="space-y-1.5 pt-1">
            <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
              <div
                className={cn(
                  'h-full rounded-full transition-all duration-300',
                  isReady
                    ? 'bg-emerald-500'
                    : 'bg-gradient-to-r from-indigo-500 to-blue-600'
                )}
                style={{ width: `${state.progress}%` }}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] text-gray-500 font-medium">
              <span>
                {state.downloadedMb >= 1000
                  ? `${(state.downloadedMb / 1024).toFixed(1)} GB`
                  : `${Math.round(state.downloadedMb)} MB`}{' '}
                /{' '}
                {state.totalMb >= 1000
                  ? `${(state.totalMb / 1024).toFixed(1)} GB`
                  : `${state.totalMb} MB`}{' '}
                ({state.progress}%)
              </span>
              <div className="flex items-center gap-2">
                {isDownloading && state.speedMbps > 0 && (
                  <span className="text-gray-400 font-mono">
                    {state.speedMbps.toFixed(1)} MB/s
                  </span>
                )}
                {isDownloading && state.etaSeconds > 0 && (
                  <span className="text-gray-400">
                    • {formatEta(state.etaSeconds)}
                  </span>
                )}
                {isDownloading && (
                  <button
                    type="button"
                    onClick={onCancel}
                    className="text-gray-400 hover:text-red-600 transition ml-1 cursor-pointer"
                    title="Cancel download"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Error Details */}
        {isFailed && state.error && (
          <p className="text-xs text-red-600 pt-1 leading-tight">{state.error}</p>
        )}
      </div>
    );
  };

  return (
    <OnboardingContainer
      title={setupMode === 'local' ? 'Downloading AI Engines' : 'Download & Connect'}
      description={
        setupMode === 'local'
          ? 'Minomeet is downloading speech-to-text and summary models to run 100% offline.'
          : 'Minomeet is downloading the on-device transcription engine and configuring your API provider.'
      }
      step={3}
      totalSteps={4}
      onNext={handleContinue}
      onPrevious={goPrevious}
      canGoNext={canContinue}
      isNextLoading={isCompleting}
      nextLabel={
        setupMode === 'local' && isParakeetReady && !isSummaryReady
          ? 'Continue (Download in background)'
          : 'Continue'
      }
    >
      <div className="w-full max-w-xl space-y-4 my-auto">
        {/* Overall Progress Bar */}
        <div className="p-3.5 bg-gray-50/90 rounded-2xl border border-gray-200/80 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-gray-700">Total Setup Progress</span>
            <span className="font-bold text-gray-900 font-mono">{overallProgress}%</span>
          </div>
          <div className="w-full h-2.5 bg-gray-200 rounded-full overflow-hidden">
            <div
              className="h-full bg-indigo-600 rounded-full transition-all duration-300"
              style={{ width: `${overallProgress}%` }}
            />
          </div>
        </div>

        {/* Dynamic Cards depending on Setup Mode */}
        {setupMode === 'local' ? (
          <div className="space-y-3">
            {renderDownloadCard(
              'Transcription Engine',
              'Parakeet TDT Neural STT',
              <Mic className="w-5 h-5 stroke-[2]" />,
              parakeetState,
              handleCancelParakeet,
              handleRetryParakeet
            )}

            {renderDownloadCard(
              'Summary Engine',
              selectedSummaryModel || 'Qwen 3.5 4B',
              <Sparkles className="w-5 h-5 stroke-[2]" />,
              summaryState,
              handleCancelSummary,
              handleRetrySummary
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {renderDownloadCard(
              'Transcription Engine',
              'Parakeet TDT Neural STT',
              <Mic className="w-5 h-5 stroke-[2]" />,
              parakeetState,
              handleCancelParakeet,
              handleRetryParakeet
            )}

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
                if (success) {
                  setApiTestStatus('connected');
                  setApiErrorMessage(undefined);
                } else {
                  setApiTestStatus('error');
                  setApiErrorMessage(err);
                }
              }}
              testStatus={apiTestStatus}
              errorMessage={apiErrorMessage}
            />
          </div>
        )}
      </div>
    </OnboardingContainer>
  );
}
