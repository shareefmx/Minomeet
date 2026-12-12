// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { useState, useEffect, useRef } from 'react';
import { useMeeting } from '../../context/MeetingContext';
import { useAppVersion } from '../../hooks/useAppVersion';
import { api, isTauri, UpdateCheckResult } from '../../services/api';
import {
  updateService,
  classifyUpdateError,
  detectClientPlatform,
  getManualUpgradeGuidance,
  type UpdateProgress,
} from '../../services/updateService';
import { AppLogo } from '../common/AppLogo';
import {
  GITHUB_OWNER,
  GITHUB_REPO,
  REPO_URL,
  RELEASES_URL,
  AUTHOR_URL,
  buildNewIssueUrl,
  isSafeGithubUrl
} from '../../config/app';
import {
  X,
  Shield,
  Cpu,
  Zap,
  Globe,
  GitBranch,
  Terminal,
  ArrowUpRight,
  AlertCircle,
  RefreshCw,
  CheckCircle2,
  Sparkles,
  Download
} from 'lucide-react';

const GithubIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
    />
  </svg>
);

export const AboutModal: React.FC = () => {
  const { modals, closeModal, showToast, settings, updateSettings } = useMeeting();
  const { version: appVersion, displayVersion } = useAppVersion();
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [hasChecked, setHasChecked] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [installProgress, setInstallProgress] = useState<UpdateProgress | null>(null);
  const [installError, setInstallError] = useState<{ message: string; recoveryAction: string } | null>(null);

  const modalRef = useRef<HTMLDivElement>(null);

  // Keyboard accessibility: Escape to close
  useEffect(() => {
    if (!modals.about) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeModal('about');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [modals.about, closeModal]);

  if (!modals.about) return null;

  const handleCheckUpdate = async (force = true) => {
    if (checkingUpdate || installingUpdate) return;
    setCheckingUpdate(true);
    setInstallError(null);

    try {
      const data = await api.checkUpdate({ currentVersion: appVersion, force });
      setUpdateInfo(data);
      setHasChecked(true);

      const canNotify = settings?.notifications !== false;
      if (data.status === 'update_available') {
        if (canNotify && force) {
          showToast('Update Available', `Minomeet ${data.latestVersion} is now available on GitHub.`, 'info');
        }
      } else if (data.status === 'up_to_date') {
        if (canNotify && force) {
          showToast('Up to Date', `Minomeet v${data.currentVersion} is the latest release.`, 'success');
        }
      } else if (data.status === 'offline') {
        if (canNotify && force) {
          showToast('Offline Mode', data.errorMessage || 'Cannot reach GitHub right now.', 'warning');
        }
      } else if (data.status === 'rate_limited') {
        if (canNotify && force) {
          showToast('Rate Limited', 'GitHub API rate limit reached, try again later.', 'warning');
        }
      }
    } catch (err: unknown) {
      setHasChecked(true);
      if (settings?.notifications !== false && force) {
        showToast('Update Check', 'Could not query GitHub releases.', 'warning');
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallVerifiedUpdate = async () => {
    if (installingUpdate || !isTauri()) return;
    setInstallingUpdate(true);
    setInstallError(null);
    setInstallProgress({ downloaded: 0, total: 0, percentage: 0 });

    try {
      const { check } = await import('@tauri-apps/plugin-updater');
      const signedUpdate = await check();
      if (!signedUpdate?.available) {
        setInstallError({
          message: 'Signed updater manifest (latest.json) did not report a downloadable package for this build.',
          recoveryAction: getManualUpgradeGuidance(detectClientPlatform()),
        });
        return;
      }

      await updateService.downloadAndInstall(signedUpdate, (prog) => {
        setInstallProgress(prog);
      });
    } catch (err: unknown) {
      const classified = classifyUpdateError(err);
      setInstallError({
        message: classified.message,
        recoveryAction: classified.recoveryAction,
      });
      if (settings?.notifications !== false) {
        showToast('Update Failed', classified.message, 'error');
      }
    } finally {
      setInstallingUpdate(false);
    }
  };

  const handleOpenUrl = (url: string) => {
    if (isSafeGithubUrl(url)) {
      api.openExternalUrl(url);
    } else {
      console.warn('Blocked attempt to open unsafe URL:', url);
    }
  };

  const issueUrl = buildNewIssueUrl({
    version: appVersion,
    os: 'macOS',
    arch: 'arm64'
  });

  return (
    <div
      className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-50 p-3 sm:p-4 select-none animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeModal('about');
      }}
    >
      <div
        ref={modalRef}
        className="relative bg-white dark:bg-neutral-900 rounded-3xl shadow-2xl border border-gray-100 dark:border-neutral-800 w-[calc(100vw-2rem)] max-w-lg sm:max-w-xl max-h-[calc(100dvh-2rem)] overflow-y-auto no-scrollbar [scrollbar-width:none] [&::-webkit-scrollbar]:hidden p-6 sm:p-7 flex flex-col focus:outline-none animate-in fade-in zoom-in-95 duration-200"
        tabIndex={-1}
      >
        {/* Top-Right Close Button */}
        <button
          onClick={() => closeModal('about')}
          className="absolute top-5 right-5 text-gray-400 hover:text-gray-600 dark:hover:text-neutral-300 p-1.5 rounded-xl hover:bg-gray-100 dark:hover:bg-neutral-800 transition cursor-pointer"
          title="Close dialog (Esc)"
          aria-label="Close dialog"
        >
          <X className="w-5 h-5" />
        </button>

        {/* 1. Header Section */}
        <div className="text-center pt-2">
          {/* Centered Application Logo */}
          <div className="flex justify-center mb-3">
            <AppLogo
              size="lg"
              alt="Minomeet AI Logo"
              className="rounded-2xl shadow-md w-16 h-16 ring-4 ring-blue-50/60 dark:ring-blue-950/40"
            />
          </div>

          {/* Application Name */}
          <h2 id="about-modal-title" className="text-2xl font-black text-gray-900 dark:text-neutral-100 tracking-tight text-center">
            Minomeet AI
          </h2>

          {/* Badges & Tagline Row */}
          <div className="flex items-center justify-center gap-2 mt-2 flex-wrap">
            <span className="text-xs font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50 px-2.5 py-0.5 rounded-lg border border-blue-200/80 dark:border-blue-800/80">
              {displayVersion || `v${appVersion}`} Release
            </span>
            <span className="text-xs font-semibold text-gray-500 dark:text-neutral-400">
              Autonomous On-Device & Cloud AI
            </span>
            <span className="text-xs font-semibold text-green-700 dark:text-green-400 bg-green-50 dark:bg-green-950/50 px-2.5 py-0.5 rounded-lg border border-green-200/80 dark:border-green-800/80">
              MIT License
            </span>
          </div>

          {/* Concise Product Description */}
          <p className="text-xs text-gray-500 dark:text-neutral-400 max-w-md mx-auto mt-2.5 leading-relaxed text-center">
            Real-time meeting intelligence, neural transcription, and executive Minutes of Meeting (MOM) that run privately on your machine.
          </p>
        </div>

        {/* 2. GitHub Release Status Card */}
        <div className="mt-5 p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-neutral-800/60 border border-gray-200/90 dark:border-neutral-700/80 shadow-xs">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <GithubIcon className="w-5 h-5 text-gray-900 dark:text-neutral-100 flex-none" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-gray-900 dark:text-neutral-100">
                  GitHub Release Status
                </div>
                <div className="text-[11px] text-gray-500 dark:text-neutral-400 truncate">
                  {checkingUpdate
                    ? `Checking github.com/${GITHUB_OWNER}/${GITHUB_REPO}…`
                    : hasChecked && updateInfo
                    ? updateInfo.status === 'update_available'
                      ? `Update available: v${String(updateInfo.latestVersion || '').replace(/^v/i, '')}`
                      : updateInfo.status === 'up_to_date'
                      ? `Up to date (v${updateInfo.currentVersion})`
                      : updateInfo.status === 'offline'
                      ? `Offline — ${updateInfo.errorMessage || 'Cannot reach GitHub'}`
                      : updateInfo.status === 'rate_limited'
                      ? 'Rate limited — GitHub API limit reached'
                      : updateInfo.status === 'not_found'
                      ? 'No releases found on GitHub'
                      : updateInfo.errorMessage || `Repository: ${GITHUB_OWNER}/${GITHUB_REPO}`
                    : `Repository: ${GITHUB_OWNER}/${GITHUB_REPO}`}
                </div>
              </div>
            </div>

            <button
              onClick={() => handleCheckUpdate(true)}
              disabled={checkingUpdate}
              className="bg-gray-900 dark:bg-neutral-100 hover:bg-black dark:hover:bg-white text-white dark:text-gray-900 text-xs font-bold px-4 py-2 rounded-xl flex items-center gap-2 shadow-xs transition cursor-pointer flex-none active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
              <span>{checkingUpdate ? 'Checking…' : 'Check for Updates'}</span>
            </button>
          </div>

          {/* Inline Feedback when Update Available or Up to Date */}
          {hasChecked && updateInfo && (
            <div className="mt-2.5 pt-2.5 border-t border-gray-100 dark:border-neutral-700/80">
              {updateInfo.status === 'update_available' ? (
                <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-900 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-bold text-blue-700 dark:text-blue-300 flex items-center gap-1">
                        <Sparkles className="w-3.5 h-3.5 text-blue-600 flex-none" />
                        <span className="truncate">
                          New Release Available: {updateInfo.latestVersion} (current v{updateInfo.currentVersion})
                        </span>
                      </div>
                      {updateInfo.publishedAt && (
                        <div className="text-[10.5px] text-blue-700/80 dark:text-blue-300/80">
                          Published {updateInfo.publishedAt}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 flex-none">
                      {isTauri() && (
                        <button
                          onClick={handleInstallVerifiedUpdate}
                          disabled={installingUpdate}
                          className="inline-flex items-center gap-1 px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg transition shadow-2xs cursor-pointer disabled:opacity-60"
                        >
                          <Download className="w-3 h-3" />
                          <span>{installingUpdate ? 'Installing…' : 'Install Update'}</span>
                        </button>
                      )}
                      <button
                        onClick={() => handleOpenUrl(updateInfo.releaseUrl)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-white dark:bg-neutral-800 border border-blue-200 dark:border-blue-800 hover:bg-blue-50 dark:hover:bg-neutral-700 text-blue-700 dark:text-blue-300 text-xs font-bold rounded-lg transition cursor-pointer"
                        title="Download installer manually from GitHub Releases"
                      >
                        <Download className="w-3 h-3" />
                        <span>Download</span>
                      </button>
                    </div>
                  </div>

                  {installingUpdate && installProgress && (
                    <div className="space-y-1">
                      <div
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={installProgress.percentage}
                        className="w-full h-1.5 bg-blue-100 dark:bg-blue-900 rounded-full overflow-hidden"
                      >
                        <div
                          className="h-full bg-blue-600 transition-all duration-150"
                          style={{ width: `${Math.min(installProgress.percentage, 100)}%` }}
                        />
                      </div>
                      <div className="text-[10.5px] text-blue-700 dark:text-blue-300 flex justify-between">
                        <span>Verifying Minisign signature &amp; downloading…</span>
                        <span>{installProgress.percentage}%</span>
                      </div>
                    </div>
                  )}

                  {updateInfo.releaseNotes && (
                    <details className="text-[11px] text-gray-700 dark:text-neutral-300">
                      <summary className="cursor-pointer font-semibold text-blue-700 dark:text-blue-300">
                        Release Notes
                      </summary>
                      <div className="mt-1.5 max-h-28 overflow-y-auto whitespace-pre-wrap rounded-lg bg-white/80 dark:bg-neutral-900/60 p-2 border border-blue-100 dark:border-blue-900/60 text-[11px] leading-relaxed">
                        {updateInfo.releaseNotes}
                      </div>
                    </details>
                  )}

                  {installError && (
                    <div
                      role="alert"
                      className="p-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-[11px] text-red-800 dark:text-red-300 space-y-1"
                    >
                      <div className="font-bold">{installError.message}</div>
                      <div>{installError.recoveryAction}</div>
                    </div>
                  )}
                </div>
              ) : updateInfo.status === 'up_to_date' ? (
                <div className="flex items-center gap-1.5 text-xs text-green-700 dark:text-green-400 font-medium">
                  <CheckCircle2 className="w-4 h-4 text-green-600 flex-none" />
                  <span>You are running the latest version (v{updateInfo.currentVersion}).</span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                  <AlertCircle className="w-4 h-4 text-amber-600 flex-none" />
                  <span>{updateInfo.errorMessage || 'Unable to check for updates.'}</span>
                </div>
              )}
            </div>
          )}

          {/* Startup Update Check Preference */}
          <div className="mt-2.5 pt-2.5 border-t border-gray-100 dark:border-neutral-700/80 flex items-center justify-between gap-3">
            <span className="text-[11px] font-medium text-gray-600 dark:text-neutral-300">
              Notify me about new versions on startup
            </span>
            <label className="relative inline-flex items-center cursor-pointer flex-none">
              <input
                type="checkbox"
                aria-label="Notify me about new versions on startup"
                checked={Boolean(settings?.notifyOnStartup !== false)}
                onChange={(e) => updateSettings({ notifyOnStartup: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-7 h-4 bg-gray-200 dark:bg-neutral-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-[#2563eb]" />
            </label>
          </div>
        </div>

        {/* 3. Quick Navigation Buttons (3 equal buttons in 1 row) */}
        <div className="grid grid-cols-3 gap-2.5 mt-3 w-full">
          <button
            onClick={() => handleOpenUrl(REPO_URL)}
            className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-white dark:bg-neutral-800/60 border border-gray-200/90 dark:border-neutral-700/80 font-bold text-xs text-gray-700 dark:text-neutral-200 hover:bg-gray-50 dark:hover:bg-neutral-700/60 hover:text-gray-900 dark:hover:text-white transition shadow-xs cursor-pointer"
          >
            <GithubIcon className="w-3.5 h-3.5 text-gray-800 dark:text-neutral-200" />
            <span>GitHub Repo</span>
            <ArrowUpRight className="w-3 h-3 text-gray-400" />
          </button>

          <button
            onClick={() => handleOpenUrl(RELEASES_URL)}
            className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-white dark:bg-neutral-800/60 border border-gray-200/90 dark:border-neutral-700/80 font-bold text-xs text-gray-700 dark:text-neutral-200 hover:bg-gray-50 dark:hover:bg-neutral-700/60 hover:text-gray-900 dark:hover:text-white transition shadow-xs cursor-pointer"
          >
            <GitBranch className="w-3.5 h-3.5 text-blue-600" />
            <span>Releases</span>
            <ArrowUpRight className="w-3 h-3 text-gray-400" />
          </button>

          <button
            onClick={() => handleOpenUrl(issueUrl)}
            className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-white dark:bg-neutral-800/60 border border-gray-200/90 dark:border-neutral-700/80 font-bold text-xs text-gray-700 dark:text-neutral-200 hover:bg-gray-50 dark:hover:bg-neutral-700/60 hover:text-gray-900 dark:hover:text-white transition shadow-xs cursor-pointer"
          >
            <AlertCircle className="w-3.5 h-3.5 text-red-500" />
            <span>Issues / Bugs</span>
            <ArrowUpRight className="w-3 h-3 text-gray-400" />
          </button>
        </div>

        {/* 4. Core Architecture & Capabilities (2-column, 2-row grid) */}
        <div className="mt-5">
          <div className="text-[10px] font-black uppercase tracking-wider text-gray-400 dark:text-neutral-400 mb-2.5">
            CORE ARCHITECTURE & CAPABILITIES
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {/* Card 1: Privacy-First Architecture */}
            <div className="p-3.5 rounded-2xl bg-white dark:bg-neutral-800/60 border border-gray-200/90 dark:border-neutral-700/80 shadow-xs flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-1.5 font-bold text-xs text-gray-900 dark:text-neutral-100 mb-1">
                  <Shield className="w-3.5 h-3.5 text-blue-600" />
                  <span>100% Privacy-First</span>
                </div>
                <p className="text-[11px] text-gray-500 dark:text-neutral-400 leading-relaxed">
                  Transcripts, audio, and embeddings remain on this device. Zero telemetry or data harvesting.
                </p>
              </div>
            </div>

            {/* Card 2: Multi-Model AI */}
            <div className="p-3.5 rounded-2xl bg-white dark:bg-neutral-800/60 border border-gray-200/90 dark:border-neutral-700/80 shadow-xs flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-1.5 font-bold text-xs text-gray-900 dark:text-neutral-100 mb-1">
                  <Cpu className="w-3.5 h-3.5 text-[#2563eb]" />
                  <span>Multi-Model AI</span>
                </div>
                <p className="text-[11px] text-gray-500 dark:text-neutral-400 leading-relaxed">
                  Seamless dynamic routing for Ollama, OpenAI, Claude 3.7, Gemini 2.5, Groq, and OpenRouter.
                </p>
              </div>
            </div>

            {/* Card 3: Neural Speech-to-Text */}
            <div className="p-3.5 rounded-2xl bg-white dark:bg-neutral-800/60 border border-gray-200/90 dark:border-neutral-700/80 shadow-xs flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-1.5 font-bold text-xs text-gray-900 dark:text-neutral-100 mb-1">
                  <Zap className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Whisper Neural STT</span>
                </div>
                <p className="text-[11px] text-gray-500 dark:text-neutral-400 leading-relaxed">
                  High-precision multi-language speech recognition powered by Whisper & Parakeet transformers.
                </p>
              </div>
            </div>

            {/* Card 4: Universal Meeting Support */}
            <div className="p-3.5 rounded-2xl bg-white dark:bg-neutral-800/60 border border-gray-200/90 dark:border-neutral-700/80 shadow-xs flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-1.5 font-bold text-xs text-gray-900 dark:text-neutral-100 mb-1">
                  <Globe className="w-3.5 h-3.5 text-rose-500" />
                  <span>Universal Support</span>
                </div>
                <p className="text-[11px] text-gray-500 dark:text-neutral-400 leading-relaxed">
                  Compatible with Google Meet, Zoom, Teams, Slack Huddles, in-person speech, or audio imports.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* 5. Stack & Runtime Section */}
        <div className="mt-3 p-3 rounded-xl bg-gray-50/80 dark:bg-neutral-800/60 border border-gray-200/90 dark:border-neutral-700/80 text-[11px] font-mono space-y-1">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px]">
            <span className="text-gray-500 dark:text-neutral-400 font-sans font-bold flex items-center gap-1">
              <Terminal className="w-3 h-3 text-blue-600" /> {'>_ Stack & Runtime:'}
            </span>
            <span className="font-semibold text-gray-800 dark:text-neutral-200 text-left sm:text-right">
              Tauri 2.13 &bull; Next.js 15.5 &bull; React 18.3 &bull; TypeScript 5.9 &bull; Rust &bull; SQLite
            </span>
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-gray-500 dark:text-neutral-400 font-sans font-bold">Repository:</span>
            <button
              onClick={() => handleOpenUrl(REPO_URL)}
              className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              github.com/shareefmx/minomeet
            </button>
          </div>
        </div>

        {/* 6. Footer */}
        <div className="mt-4 pt-3 border-t border-gray-100 dark:border-neutral-800 text-center text-xs text-gray-500 dark:text-neutral-400">
          <span>Crafted by </span>
          <button
            onClick={() => handleOpenUrl(AUTHOR_URL)}
            className="font-bold text-gray-900 dark:text-neutral-100 hover:text-blue-600 dark:hover:text-blue-400 transition cursor-pointer"
          >
            @shareefmx
          </button>
        </div>
      </div>
    </div>
  );
};
