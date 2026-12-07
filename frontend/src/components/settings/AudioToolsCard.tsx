'use client';
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { useCallback, useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { CheckCircle2, Download, Pause, Play, RefreshCw, RotateCw, Wrench, XCircle } from 'lucide-react';
import { api, FfmpegRuntimeStatus, isTauri } from '@/services/api';

const DEFAULT_FFMPEG_STATUS: FfmpegRuntimeStatus = {
  ffmpegOk: false,
  resolvedPath: null,
  source: null,
  version: null,
  isLgpl: null,
  status: 'idle',
  progress: 0,
  downloadedBytes: 0,
  totalBytes: 0,
  error: null,
};

function formatMegabytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0.0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function useAudioTools() {
  const [status, setStatus] = useState<FfmpegRuntimeStatus>(DEFAULT_FFMPEG_STATUS);
  const [loaded, setLoaded] = useState(false);

  const recheck = useCallback(async () => {
    try {
      const next = await api.recheckFfmpegStatus();
      setStatus(next);
    } catch {
      try {
        const fallback = await api.getFfmpegStatus();
        setStatus(fallback);
      } catch {
        // Ignore in non-Tauri browser preview
      }
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    let active = true;
    recheck();

    if (!isTauri()) {
      return () => {
        active = false;
      };
    }

    let unlistenFn: (() => void) | null = null;
    listen<FfmpegRuntimeStatus>('ffmpeg-download-progress', (event) => {
      if (active && event.payload) {
        setStatus(event.payload);
        setLoaded(true);
      }
    }).then((unlisten) => {
      if (active) {
        unlistenFn = unlisten;
      } else {
        unlisten();
      }
    });

    return () => {
      active = false;
      if (unlistenFn) unlistenFn();
    };
  }, [recheck]);

  const startDownload = useCallback(async () => {
    try {
      const result = await api.downloadFfmpegTool();
      setStatus(result);
    } catch (err) {
      setStatus((prev) => ({
        ...prev,
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      }));
    }
  }, []);

  const pauseDownload = useCallback(async () => {
    await api.pauseFfmpegDownload();
  }, []);

  const cancelDownload = useCallback(async () => {
    await api.cancelFfmpegDownload();
  }, []);

  return {
    status,
    loaded,
    recheck,
    startDownload,
    pauseDownload,
    cancelDownload,
  };
}

export interface AudioToolsWizardRowProps {
  status: FfmpegRuntimeStatus;
  loaded?: boolean;
  skipped: boolean;
  onDownload: () => void;
  onPause: () => void;
  onCancel: () => void;
  onSkip: () => void;
}

export function AudioToolsWizardRow({
  status,
  loaded = true,
  skipped,
  onDownload,
  onPause,
  onCancel,
  onSkip,
}: AudioToolsWizardRowProps) {
  // Show ONLY when ffmpegOk === false (and wait until initial check settles, or if actively downloading/errored)
  if (!loaded || status.ffmpegOk || skipped) {
    return null;
  }

  const isDownloading = status.status === 'downloading' || status.status === 'verifying';
  const isPaused = status.status === 'paused';
  const isError = status.status === 'error';

  return (
    <div
      data-testid="audio-tools-wizard-row"
      className="rounded-xl border border-gray-200 bg-white px-4 py-3.5 shadow-sm text-left"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0 mt-0.5">
            <Wrench className="w-4 h-4 text-amber-600" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-semibold text-gray-900">Audio tools</h4>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">
                Optional
              </span>
            </div>
            <p className="text-xs text-gray-600 mt-0.5">
              Audio converter missing. Needed to import video and some audio formats.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isDownloading ? (
            <>
              <button
                type="button"
                onClick={onPause}
                className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-xs font-medium text-gray-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Pause className="w-3.5 h-3.5" />
                <span>Pause</span>
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="px-3 py-1.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-xs font-medium text-red-600 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onDownload}
                className="px-3 py-1.5 rounded-lg bg-[#2563eb] hover:bg-[#1d4ed8] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isPaused ? (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    <span>Resume</span>
                  </>
                ) : isError ? (
                  <>
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>Retry</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
                  </>
                )}
              </button>
              {isPaused && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="px-3 py-1.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-xs font-medium text-red-600 cursor-pointer"
                >
                  Cancel
                </button>
              )}
              <button
                type="button"
                onClick={onSkip}
                className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-xs font-medium text-gray-600 cursor-pointer"
              >
                Skip
              </button>
            </>
          )}
        </div>
      </div>

      {(isDownloading || isPaused) && (
        <div className="mt-3 space-y-1.5">
          <div className="w-full h-1.5 rounded-full bg-gray-100 overflow-hidden">
            <div
              className="h-full bg-[#2563eb] transition-all duration-200"
              style={{ width: `${Math.min(100, Math.max(0, status.progress))}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-gray-500">
            <span>
              {status.status === 'verifying'
                ? 'Verifying checksum...'
                : isPaused
                  ? 'Paused'
                  : 'Downloading LGPL Audio tools...'}
            </span>
            <span>
              {status.totalBytes > 0
                ? `${formatMegabytes(status.downloadedBytes)} / ${formatMegabytes(status.totalBytes)} (${status.progress}%)`
                : `${status.progress}%`}
            </span>
          </div>
        </div>
      )}

      {isError && status.error && (
        <p className="mt-2 text-xs text-red-600">{status.error}</p>
      )}
    </div>
  );
}

export function AudioToolsSettingsCard() {
  const { status, loaded, recheck, startDownload, pauseDownload, cancelDownload } = useAudioTools();
  const isDownloading = status.status === 'downloading' || status.status === 'verifying';
  const isPaused = status.status === 'paused';
  const isError = status.status === 'error';

  return (
    <div className="border border-[#e5e7eb] rounded-2xl p-5 bg-white shadow-xs space-y-3">
      <div className="flex items-center justify-between pb-2.5 border-b border-[#f3f4f6]">
        <div className="flex items-center gap-2">
          <Wrench className="w-4 h-4 text-[#2563eb]" />
          <h4 className="text-sm font-bold text-[#111827]">Audio Tools</h4>
        </div>
        {status.ffmpegOk ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#ecfdf5] text-[#047857] border border-[#a7f3d0]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#16a34a]" />
            <span>Installed (LGPL)</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
            <span>{loaded ? 'Missing' : 'Checking...'}</span>
          </span>
        )}
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 rounded-xl border border-[#e5e7eb] bg-[#f9fafb] gap-4">
        <div className="min-w-0">
          <div className="text-xs font-bold text-[#111827]">
            {status.ffmpegOk ? 'Video & Audio Format Converter Ready' : 'Audio converter missing'}
          </div>
          <p className="text-[11px] text-[#6b7280] mt-0.5 break-all">
            {status.ffmpegOk
              ? status.version || 'Bundled or installed LGPL FFmpeg converter verified.'
              : 'Audio converter missing. Needed to import video and some audio formats.'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {status.ffmpegOk ? (
            <button
              type="button"
              onClick={recheck}
              className="px-3 py-1.5 rounded-xl border border-[#d1d5db] bg-white hover:bg-[#eff6ff] hover:text-[#2563eb] text-xs font-semibold text-[#374151] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-[#10b981]" />
              <span>Re-verify</span>
            </button>
          ) : isDownloading ? (
            <>
              <button
                type="button"
                onClick={pauseDownload}
                className="px-3 py-1.5 rounded-xl border border-[#d1d5db] bg-white hover:bg-gray-50 text-xs font-semibold text-[#374151] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Pause className="w-3.5 h-3.5" />
                <span>Pause</span>
              </button>
              <button
                type="button"
                onClick={cancelDownload}
                className="px-3 py-1.5 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-xs font-semibold text-red-600 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={startDownload}
                className="px-3.5 py-1.5 rounded-xl bg-[#2563eb] hover:bg-[#1d4ed8] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                {isPaused ? (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    <span>Resume Download</span>
                  </>
                ) : isError ? (
                  <>
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>Retry Download</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Audio Tools</span>
                  </>
                )}
              </button>
              {isPaused && (
                <button
                  type="button"
                  onClick={cancelDownload}
                  className="px-3 py-1.5 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-xs font-semibold text-red-600 cursor-pointer"
                >
                  Cancel
                </button>
              )}
              <button
                type="button"
                onClick={recheck}
                aria-label="Recheck Audio Tools"
                className="p-1.5 rounded-xl border border-[#d1d5db] bg-white hover:bg-gray-50 text-[#6b7280] cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {(isDownloading || isPaused) && (
        <div className="space-y-1.5">
          <div className="w-full h-2 rounded-full bg-[#e5e7eb] overflow-hidden">
            <div
              className="h-full bg-[#2563eb] transition-all duration-200"
              style={{ width: `${Math.min(100, Math.max(0, status.progress))}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-[#6b7280]">
            <span>{isPaused ? 'Download paused (can resume anytime)' : 'Downloading & verifying SHA-256...'}</span>
            <span>
              {status.totalBytes > 0
                ? `${formatMegabytes(status.downloadedBytes)} / ${formatMegabytes(status.totalBytes)} (${status.progress}%)`
                : `${status.progress}%`}
            </span>
          </div>
        </div>
      )}

      {isError && status.error && (
        <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
          {status.error}
        </div>
      )}
    </div>
  );
}
