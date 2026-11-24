import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useMeeting } from '../../context/MeetingContext';
import { useAppVersion } from '../../hooks/useAppVersion';
import { api, UpdateCheckResult } from '../../services/api';
import {
  GITHUB_OWNER,
  GITHUB_REPO,
  REPO_URL,
  RELEASES_URL,
  CHANGELOG_URL,
  AUTHOR_URL,
  buildNewIssueUrl,
  isSafeGithubUrl
} from '../../config/app';
import changelogData from '../../data/changelog.json';
import { getEffectiveModelForAgent } from '../../utils/aiModelConfig';
import {
  Sparkles,
  X,
  Shield,
  Cpu,
  Calendar,
  CheckCircle2,
  RefreshCw,
  GitBranch,
  Terminal,
  Zap,
  ArrowUpRight,
  AlertCircle,
  Copy,
  Check,
  ChevronDown,
  ChevronRight,
  Info,
  HelpCircle,
  Download,
  BookOpen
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

interface SystemSpecs {
  appVersion: string;
  osName: string;
  osVersion: string;
  arch: string;
  tauriVersion: string;
  webviewVersion: string;
  transcriptionModel: string;
  summaryProvider: string;
  summaryModel: string;
  gpuAcceleration: string;
  locale: string;
}

export const AboutModal: React.FC = () => {
  const { modals, closeModal, showToast, settings, updateSettings } = useMeeting();
  const { version: appVersion, displayVersion } = useAppVersion();
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [hasChecked, setHasChecked] = useState(false);

  // Accordion toggles
  const [showHowToUse, setShowHowToUse] = useState(false);
  const [showSystemInfo, setShowSystemInfo] = useState(false);
  const [showPreviousVersions, setShowPreviousVersions] = useState(false);
  const [copiedSpecs, setCopiedSpecs] = useState(false);

  const modalRef = useRef<HTMLDivElement>(null);

  // System specs state
  const [specs, setSpecs] = useState<SystemSpecs>({
    appVersion: '0.1.23',
    osName: 'macOS',
    osVersion: '',
    arch: 'arm64',
    tauriVersion: '2.6.2',
    webviewVersion: 'WebKit',
    transcriptionModel: 'parakeet-tdt-0.6b-v3-int8',
    summaryProvider: 'Built-in Neural AI',
    summaryModel: 'qwen3.5:4b',
    gpuAcceleration: 'Metal GPU (Apple Silicon)',
    locale: 'en-US'
  });

  // 1. Fetch real runtime version and system info
  useEffect(() => {
    let mounted = true;

    const gatherSpecs = async () => {
      let resolvedVersion = appVersion;
      let resolvedTauriVer = '2.6.2';
      let resolvedOsName = 'macOS';
      let resolvedOsVer = '';
      let resolvedArch = 'arm64';
      let resolvedLocale = typeof navigator !== 'undefined' ? navigator.language : 'en-US';

      try {
        const { getVersion, getTauriVersion } = await import('@tauri-apps/api/app');
        resolvedVersion = await getVersion();
        resolvedTauriVer = await getTauriVersion();
      } catch {}

      try {
        const { platform, version, arch, locale } = await import('@tauri-apps/plugin-os');
        const plat = await platform();
        resolvedOsName = plat === 'macos' ? 'macOS' : plat === 'windows' ? 'Windows' : 'Linux';
        resolvedOsVer = await version();
        resolvedArch = await arch();
        const loc = await locale();
        if (loc) resolvedLocale = loc;
      } catch {
        if (typeof navigator !== 'undefined') {
          if (navigator.userAgent.includes('Mac')) resolvedOsName = 'macOS';
          else if (navigator.userAgent.includes('Win')) resolvedOsName = 'Windows';
          else if (navigator.userAgent.includes('Linux')) resolvedOsName = 'Linux';
        }
      }

      // Detect GPU Acceleration
      let detectedGpu = 'CPU Mode';
      if (resolvedOsName === 'macOS') {
        detectedGpu = resolvedArch === 'arm64' ? 'Metal GPU (Apple Silicon Neural Engine)' : 'Metal GPU';
      } else {
        detectedGpu = 'CPU (OpenBLAS optimized)';
      }

      const activeAI = getEffectiveModelForAgent(settings, 'mom_synthesis');

      if (mounted) {
        setSpecs({
          appVersion: resolvedVersion,
          osName: resolvedOsName,
          osVersion: resolvedOsVer,
          arch: resolvedArch,
          tauriVersion: resolvedTauriVer,
          webviewVersion: 'WebKit / Safari Engine',
          transcriptionModel: settings?.transcriptionEngine || 'parakeet-tdt-0.6b-v3-int8',
          summaryProvider: activeAI.providerName,
          summaryModel: activeAI.modelId,
          gpuAcceleration: detectedGpu,
          locale: resolvedLocale
        });
      }
    };

    gatherSpecs();

    return () => {
      mounted = false;
    };
  }, [settings]);

  // 2. Auto-check on mount if enabled in settings
  useEffect(() => {
    if (modals.about && settings?.autoCheckUpdates) {
      handleCheckUpdate(false);
    }
  }, [modals.about]);

  // 3. Escape key listener to close modal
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

  const handleCheckUpdate = async (force: boolean = true) => {
    setCheckingUpdate(true);
    try {
      const data = await api.checkUpdate({ currentVersion: appVersion, force });
      setUpdateInfo(data);
      setHasChecked(true);

      const canNotify = settings?.notifications !== false;
      if (data.status === 'update_available') {
        if (canNotify) {
          showToast('New Update Available!', `Minomeet ${data.latestVersion} is now available on GitHub.`, 'info');
        }
      } else if (data.status === 'up_to_date') {
        if (canNotify && force) {
          showToast('Up to Date!', `Minomeet v${data.currentVersion} is the latest release.`, 'success');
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
    } catch (err: any) {
      setHasChecked(true);
      if (settings?.notifications !== false && force) {
        showToast('Update Check', 'Could not query GitHub releases.', 'warning');
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleOpenUrl = (url: string) => {
    if (isSafeGithubUrl(url)) {
      api.openExternalUrl(url);
    } else {
      console.warn('Blocked attempt to open unsafe URL:', url);
    }
  };

  const handleCopySystemInfo = async () => {
    const text =
`Minomeet AI System Info:
- App Version: v${specs.appVersion}
- Operating System: ${specs.osName}${specs.osVersion ? ` ${specs.osVersion}` : ''}
- Architecture: ${specs.arch}
- Tauri Version: ${specs.tauriVersion}
- Webview Engine: ${specs.webviewVersion}
- Transcription Model: ${specs.transcriptionModel}
- Active Summary Provider: ${specs.summaryProvider}
- Active Summary Model: ${specs.summaryModel}
- Hardware Acceleration: ${specs.gpuAcceleration}
- System Locale: ${specs.locale}
- Runtime Stack: Tauri 2 · Rust · Next.js 14 · React 18 · TypeScript · SQLite`;

    try {
      await navigator.clipboard.writeText(text);
      setCopiedSpecs(true);
      if (settings?.notifications !== false) {
        showToast('Copied to Clipboard', 'System information copied (zero private data).', 'success');
      }
      setTimeout(() => setCopiedSpecs(false), 2000);
    } catch {
      if (settings?.notifications !== false) {
        showToast('Copy Failed', 'Could not access clipboard.', 'error');
      }
    }
  };

  // Changelog parsing: current version vs previous versions
  const currentChangelog = (changelogData as any[]).find(e => e.version === appVersion) || (changelogData as any[])[0];
  const previousChangelog = (changelogData as any[]).filter(e => e.version !== currentChangelog?.version);

  const issueUrl = buildNewIssueUrl({
    version: appVersion,
    os: specs.osName,
    arch: specs.arch,
    tauriVersion: specs.tauriVersion
  });

  return (
    <div
      className="fixed inset-0 bg-[#0f1117]/65 backdrop-blur-xs flex items-center justify-center z-50 p-3 sm:p-4 select-none animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-modal-title"
    >
      <div
        ref={modalRef}
        className="bg-white rounded-3xl shadow-2xl border border-[#e5e7eb] w-[calc(100vw-2rem)] max-w-xl max-h-[calc(100dvh-2rem)] overflow-y-auto overflow-x-hidden no-scrollbar [scrollbar-width:none] [&::-webkit-scrollbar]:hidden animate-in fade-in zoom-in-95 duration-200 flex flex-col focus:outline-none"
        tabIndex={-1}
      >
        {/* Modal Top Bar */}
        <div className="flex items-center justify-between px-5 pt-4 pb-0 flex-none">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#6b7280] bg-[#f3f4f6] px-2 py-0.5 rounded-md">
              Desktop Application
            </span>
          </div>
          <button
            onClick={() => closeModal('about')}
            className="text-gray-400 hover:text-gray-600 p-1.5 rounded-xl hover:bg-gray-100 transition cursor-pointer"
            title="Close dialog (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Hero Branding */}
        <div className="px-6 text-center pt-2 pb-4 border-b border-[#f3f4f6] flex-none">
          <img
            src="/logo-collapsed.png"
            alt="Minomeet Logo"
            className="w-16 h-16 rounded-2xl mx-auto mb-3 shadow-md object-contain ring-4 ring-blue-50"
          />

          <h2 id="about-modal-title" className="text-2xl font-black text-[#111827] tracking-tight">
            Minomeet AI
          </h2>
          <div className="flex items-center justify-center gap-2 mt-1 flex-wrap">
            <span className="text-xs font-extrabold text-[#2563eb] bg-[#eff6ff] px-2.5 py-0.5 rounded-lg border border-[#bfdbfe]">
              {displayVersion} Release
            </span>
            <span className="text-xs font-semibold text-[#6b7280]">
              Autonomous On-Device &amp; Cloud AI
            </span>
            <span className="text-xs font-semibold text-[#15803d] bg-[#f0fdf4] px-2 py-0.5 rounded-lg border border-[#bbf7d0]">
              MIT License
            </span>
          </div>

          <p className="text-xs text-[#4b5563] max-w-md mx-auto mt-2.5 leading-relaxed">
            Real-time meeting intelligence, neural transcription, and executive Minutes of Meeting (MOM) that run privately on your machine.
          </p>

          {/* GitHub Live Update Checker Card */}
          <div className="mt-4 p-3.5 rounded-2xl bg-[#fafbfc] border border-[#e5e7eb] max-w-lg mx-auto text-left">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <GithubIcon className="w-4 h-4 text-[#111827] flex-none" />
                <div>
                  <div className="text-xs font-bold text-[#111827]">
                    GitHub Release Status
                  </div>
                  <div className="text-[11px] text-[#6b7280]">
                    {checkingUpdate
                      ? `Checking github.com/${GITHUB_OWNER}/${GITHUB_REPO}…`
                      : hasChecked && updateInfo
                      ? updateInfo.status === 'update_available'
                        ? `Update available: ${updateInfo.latestVersion}${updateInfo.publishedAt ? ` · ${updateInfo.publishedAt}` : ''}`
                        : updateInfo.status === 'up_to_date'
                        ? `Up to date (v${updateInfo.currentVersion})`
                        : updateInfo.status === 'offline'
                        ? updateInfo.errorMessage
                        : updateInfo.status === 'rate_limited'
                        ? 'GitHub limit reached, try again later'
                        : updateInfo.status === 'not_found'
                        ? 'No releases published yet'
                        : updateInfo.errorMessage
                      : `Repository: ${GITHUB_OWNER}/${GITHUB_REPO}`}
                  </div>
                </div>
              </div>

              <button
                onClick={() => handleCheckUpdate(true)}
                disabled={checkingUpdate}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition shadow-2xs cursor-pointer flex-none ${
                  checkingUpdate
                    ? 'bg-[#e5e7eb] text-[#6b7280] cursor-not-allowed'
                    : 'bg-[#111827] hover:bg-[#1f2937] text-white active:scale-95'
                }`}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                <span>{checkingUpdate ? 'Checking…' : 'Check for Updates'}</span>
              </button>
            </div>

            {/* Result details */}
            {hasChecked && updateInfo && (
              <div className="mt-3 pt-3 border-t border-[#e5e7eb]">
                {updateInfo.status === 'update_available' ? (
                  <div className="p-3 rounded-xl bg-[#eff6ff] border border-[#bfdbfe] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div>
                      <div className="text-xs font-bold text-[#1e40af] flex items-center gap-1">
                        <Sparkles className="w-3.5 h-3.5 text-[#2563eb]" />
                        <span>New Release: {updateInfo.latestVersion}</span>
                      </div>
                      <div className="text-[11px] text-[#3b82f6] mt-0.5">
                        {updateInfo.releaseName || 'Bug fixes, performance improvements & updates.'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 flex-none">
                      <button
                        onClick={() => handleOpenUrl(updateInfo.releaseUrl)}
                        className="px-2.5 py-1 text-xs font-bold text-[#2563eb] hover:bg-white rounded-lg transition"
                      >
                        View release notes
                      </button>
                      <button
                        onClick={() => handleOpenUrl(updateInfo.releaseUrl)}
                        className="inline-flex items-center gap-1 px-3 py-1 bg-[#2563eb] text-white text-xs font-bold rounded-lg hover:bg-[#1d4ed8] transition shadow-2xs cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        <span>Download</span>
                      </button>
                    </div>
                  </div>
                ) : updateInfo.status === 'up_to_date' ? (
                  <div className="flex items-center justify-between gap-2 text-xs text-[#15803d]">
                    <div className="flex items-center gap-1.5 font-medium text-[11.5px]">
                      <CheckCircle2 className="w-4 h-4 text-green-600 flex-none" />
                      <span>You are running the latest version (v{updateInfo.currentVersion}).</span>
                    </div>
                    {updateInfo.lastCheckedTime && (
                      <span className="text-[10px] text-[#6b7280]">
                        Last checked: {updateInfo.lastCheckedTime}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 text-xs text-amber-800 bg-amber-50/70 p-2 rounded-xl border border-amber-200">
                    <div className="flex items-center gap-1.5 text-[11.5px]">
                      <AlertCircle className="w-3.5 h-3.5 text-amber-600 flex-none" />
                      <span>{updateInfo.errorMessage}</span>
                    </div>
                    {updateInfo.lastCheckedTime && (
                      <span className="text-[10px] text-amber-700/80">
                        {updateInfo.lastCheckedTime}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Auto-check toggle */}
            <div className="mt-3 pt-2.5 border-t border-[#f3f4f6] flex flex-col gap-1 text-[11px] text-[#6b7280]">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[#374151]">Notify me about new versions on startup</span>
                <div className="flex items-center gap-2">
                  {settings?.notifyOnStartup !== false && (
                    <button
                      type="button"
                      onClick={() => handleCheckUpdate(true)}
                      className="text-[#2563eb] hover:underline font-bold text-[10.5px] cursor-pointer"
                    >
                      Check now
                    </button>
                  )}
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(settings?.notifyOnStartup !== false)}
                      onChange={(e) => updateSettings({ notifyOnStartup: e.target.checked })}
                      className="sr-only peer"
                    />
                    <div className="w-7 h-4 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-[#2563eb]"></div>
                  </label>
                </div>
              </div>
              <p className="text-[10px] text-[#9ca3af] leading-tight">
                When on, Minomeet contacts GitHub once at startup to look for a new version. No personal data is sent.
              </p>
            </div>
          </div>
        </div>

        {/* Quick Links Row (4 buttons) */}
        <div className="px-6 py-3 bg-[#f8f9fb] border-b border-[#e5e7eb] flex-none">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
            <button
              onClick={() => handleOpenUrl(REPO_URL)}
              className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-white border border-[#e5e7eb] font-bold text-[#374151] hover:text-[#111827] hover:border-[#cbd5e1] hover:shadow-2xs transition cursor-pointer"
            >
              <GithubIcon className="w-3.5 h-3.5 text-[#111827]" />
              <span>GitHub Repo</span>
            </button>

            <button
              onClick={() => handleOpenUrl(RELEASES_URL)}
              className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-white border border-[#e5e7eb] font-bold text-[#374151] hover:text-[#111827] hover:border-[#cbd5e1] hover:shadow-2xs transition cursor-pointer"
            >
              <GitBranch className="w-3.5 h-3.5 text-[#2563eb]" />
              <span>Releases</span>
            </button>

            <button
              onClick={() => handleOpenUrl(issueUrl)}
              className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-white border border-[#e5e7eb] font-bold text-[#374151] hover:text-[#111827] hover:border-[#cbd5e1] hover:shadow-2xs transition cursor-pointer"
            >
              <AlertCircle className="w-3.5 h-3.5 text-[#dc2626]" />
              <span>Issues / Bugs</span>
            </button>

            <button
              onClick={() => handleOpenUrl(CHANGELOG_URL)}
              className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-white border border-[#e5e7eb] font-bold text-[#374151] hover:text-[#111827] hover:border-[#cbd5e1] hover:shadow-2xs transition cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#16a34a]" />
              <span>Changelog</span>
            </button>
          </div>
        </div>

        {/* Scrollable Middle Content */}
        <div className="px-6 py-4 space-y-4">
          {/* Card: What's New in v<version> */}
          <div className="p-3.5 rounded-2xl bg-[#fafbfc] border border-[#e5e7eb]">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#2563eb]" />
                <h4 className="text-xs font-black text-[#111827]">
                  What's new in v{currentChangelog?.version || appVersion}
                </h4>
              </div>
              <span className="text-[10px] font-bold text-[#6b7280]">
                {currentChangelog?.date}
              </span>
            </div>

            {currentChangelog?.sections ? (
              <div className="space-y-2 text-xs">
                {Object.entries(currentChangelog.sections).map(([secTitle, items]: [string, any]) => (
                  <div key={secTitle}>
                    <span className="text-[10px] font-black uppercase tracking-wider text-[#4f46e5]">
                      {secTitle}
                    </span>
                    <ul className="mt-1 space-y-1 text-[11.5px] text-[#374151] list-disc list-inside">
                      {items.map((it: string, idx: number) => (
                        <li key={idx} className="leading-relaxed">
                          {it}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#6b7280]">
                Performance optimizations, model readiness guards, and user experience refinements.
              </p>
            )}

            {/* Expandable previous versions */}
            {previousChangelog.length > 0 && (
              <div className="mt-3 pt-2.5 border-t border-[#e5e7eb]">
                <button
                  type="button"
                  onClick={() => setShowPreviousVersions(!showPreviousVersions)}
                  className="flex items-center justify-between w-full text-xs font-bold text-[#2563eb] hover:underline cursor-pointer"
                >
                  <span>Previous versions (v{previousChangelog[previousChangelog.length - 1]?.version || '0.1.0'} to v{previousChangelog[0]?.version})</span>
                  {showPreviousVersions ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                </button>

                {showPreviousVersions && (
                  <div className="mt-2.5 space-y-3 max-h-48 overflow-y-auto pr-1 no-scrollbar text-xs">
                    {previousChangelog.map((entry: any) => (
                      <div key={entry.version} className="p-2.5 rounded-xl bg-white border border-[#e5e7eb]">
                        <div className="flex items-center justify-between font-bold text-[11px] text-[#111827]">
                          <span>v{entry.version}</span>
                          <span className="text-[10px] text-[#9ca3af]">{entry.date}</span>
                        </div>
                        {entry.sections && (
                          <div className="mt-1 space-y-1.5 text-[11px] text-[#4b5563]">
                            {Object.entries(entry.sections).map(([sTitle, sItems]: [string, any]) => (
                              <div key={sTitle}>
                                <span className="font-semibold text-[10px] text-[#6b7280] uppercase">{sTitle}:</span>
                                <ul className="list-disc list-inside space-y-0.5">
                                  {sItems.slice(0, 3).map((si: string, sIdx: number) => (
                                    <li key={sIdx} className="truncate">{si}</li>
                                  ))}
                                </ul>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 4 Feature Cards (Rewritten from real code) */}
          <div className="space-y-2">
            <h4 className="text-[11px] font-black uppercase tracking-wider text-[#6b7280]">
              Core Capabilities
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-2xl bg-[#fafbfc] border border-[#e5e7eb]">
                <div className="flex items-center gap-1.5 font-bold text-[#111827] mb-1">
                  <Shield className="w-3.5 h-3.5 text-[#2563eb]" />
                  <span>100% Privacy-First</span>
                </div>
                <p className="text-[11px] text-[#6b7280] leading-relaxed">
                  Audio, transcripts and tokens stay on this device; cloud only if you add an API key.
                </p>
              </div>

              <div className="p-3 rounded-2xl bg-[#fafbfc] border border-[#e5e7eb]">
                <div className="flex items-center gap-1.5 font-bold text-[#111827] mb-1">
                  <Cpu className="w-3.5 h-3.5 text-[#7c3aed]" />
                  <span>Multi-Model AI</span>
                </div>
                <p className="text-[11px] text-[#6b7280] leading-relaxed">
                  Built-in Qwen 3.5 4B plus Ollama, OpenAI, Anthropic, Gemini, Groq, OpenRouter, custom.
                </p>
              </div>

              <div className="p-3 rounded-2xl bg-[#fafbfc] border border-[#e5e7eb]">
                <div className="flex items-center gap-1.5 font-bold text-[#111827] mb-1">
                  <Zap className="w-3.5 h-3.5 text-[#15803d]" />
                  <span>Neural Speech-to-Text</span>
                </div>
                <p className="text-[11px] text-[#6b7280] leading-relaxed">
                  Parakeet TDT 0.6B default, Whisper models optional. Sub-50ms streaming accuracy.
                </p>
              </div>

              <div className="p-3 rounded-2xl bg-[#fafbfc] border border-[#e5e7eb]">
                <div className="flex items-center gap-1.5 font-bold text-[#111827] mb-1">
                  <Calendar className="w-3.5 h-3.5 text-[#2563eb]" />
                  <span>Meetings &amp; Calendar</span>
                </div>
                <p className="text-[11px] text-[#6b7280] leading-relaxed">
                  Google and Outlook day view, join links, read-only. One-click Record &amp; Join.
                </p>
              </div>
            </div>
          </div>

          {/* NEW Collapsible Card: How to use Minomeet */}
          <div className="p-3.5 rounded-2xl bg-[#fafbfc] border border-[#e5e7eb]">
            <button
              type="button"
              onClick={() => setShowHowToUse(!showHowToUse)}
              className="flex items-center justify-between w-full text-left cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <HelpCircle className="w-4 h-4 text-[#2563eb]" />
                <span className="text-xs font-bold text-[#111827]">
                  How to use Minomeet
                </span>
              </div>
              {showHowToUse ? <ChevronDown className="w-4 h-4 text-[#6b7280]" /> : <ChevronRight className="w-4 h-4 text-[#6b7280]" />}
            </button>

            {showHowToUse && (
              <div className="mt-3 space-y-2.5 text-xs text-[#374151] animate-in fade-in">
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#eff6ff] text-[#2563eb] font-bold text-[11px] flex items-center justify-center flex-none mt-0.5">
                    1
                  </span>
                  <div>
                    <span className="font-semibold text-[#111827]">Finish the first-time setup</span>
                    <p className="text-[11px] text-[#6b7280] mt-0.5">
                      Download the local Parakeet and summary models, or configure an API key.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#eff6ff] text-[#2563eb] font-bold text-[11px] flex items-center justify-center flex-none mt-0.5">
                    2
                  </span>
                  <div>
                    <span className="font-semibold text-[#111827]">Connect your calendar in Meetings (optional)</span>
                    <p className="text-[11px] text-[#6b7280] mt-0.5">
                      Securely link Google Calendar or Microsoft Outlook to see scheduled calls and join links.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#eff6ff] text-[#2563eb] font-bold text-[11px] flex items-center justify-center flex-none mt-0.5">
                    3
                  </span>
                  <div>
                    <span className="font-semibold text-[#111827]">Start Recording or join from Meetings</span>
                    <p className="text-[11px] text-[#6b7280] mt-0.5">
                      Capture microphone and system audio simultaneously with automatic live transcription.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#eff6ff] text-[#2563eb] font-bold text-[11px] flex items-center justify-center flex-none mt-0.5">
                    4
                  </span>
                  <div>
                    <span className="font-semibold text-[#111827]">Open the Notes screen for the MOM</span>
                    <p className="text-[11px] text-[#6b7280] mt-0.5">
                      Review structured summaries and action items. Customize templates in Settings &gt; Templates.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#eff6ff] text-[#2563eb] font-bold text-[11px] flex items-center justify-center flex-none mt-0.5">
                    5
                  </span>
                  <div>
                    <span className="font-semibold text-[#111827]">Export or use Ask Your Meetings</span>
                    <p className="text-[11px] text-[#6b7280] mt-0.5">
                      Export to PDF, Word or Markdown, or chat conversationally across meeting history.
                    </p>
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-blue-50/70 border border-blue-100 text-[11px] text-[#1e40af] mt-2">
                  Everything works offline except model downloads, calendar sync and cloud AI providers.
                </div>
              </div>
            )}
          </div>

          {/* NEW Collapsible Card: System info */}
          <div className="p-3.5 rounded-2xl bg-[#fafbfc] border border-[#e5e7eb]">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setShowSystemInfo(!showSystemInfo)}
                className="flex items-center gap-2 text-left cursor-pointer"
              >
                <Terminal className="w-4 h-4 text-[#2563eb]" />
                <span className="text-xs font-bold text-[#111827]">
                  System info
                </span>
                {showSystemInfo ? <ChevronDown className="w-3.5 h-3.5 text-[#6b7280]" /> : <ChevronRight className="w-3.5 h-3.5 text-[#6b7280]" />}
              </button>

              <button
                type="button"
                onClick={handleCopySystemInfo}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold text-[#2563eb] bg-white border border-[#e5e7eb] hover:bg-[#eff6ff] transition cursor-pointer"
                title="Copy sanitized system specs for bug reports"
              >
                {copiedSpecs ? <Check className="w-3 h-3 text-green-600" /> : <Copy className="w-3 h-3" />}
                <span>{copiedSpecs ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            {showSystemInfo && (
              <div className="mt-3 font-mono text-[11px] text-[#4b5563] space-y-1.5 p-3 rounded-xl bg-white border border-[#e5e7eb] animate-in fade-in">
                <div className="flex justify-between">
                  <span className="text-[#6b7280]">App Version:</span>
                  <span className="text-[#111827] font-bold">v{specs.appVersion}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6b7280]">Operating System:</span>
                  <span className="text-[#111827]">{specs.osName}{specs.osVersion ? ` ${specs.osVersion}` : ''}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6b7280]">Architecture:</span>
                  <span className="text-[#111827]">{specs.arch}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6b7280]">Tauri Version:</span>
                  <span className="text-[#111827]">{specs.tauriVersion}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6b7280]">Webview Engine:</span>
                  <span className="text-[#111827]">{specs.webviewVersion}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6b7280]">STT Engine:</span>
                  <span className="text-[#111827] truncate max-w-[200px]" title={specs.transcriptionModel}>{specs.transcriptionModel}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6b7280]">AI Model:</span>
                  <span className="text-[#111827] truncate max-w-[200px]" title={`${specs.summaryProvider} (${specs.summaryModel})`}>{specs.summaryProvider} &bull; {specs.summaryModel}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6b7280]">Hardware Acceleration:</span>
                  <span className="text-[#15803d] font-semibold">{specs.gpuAcceleration}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6b7280]">Locale:</span>
                  <span className="text-[#111827]">{specs.locale}</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Environment Specs & Diagnostics Footer */}
        <div className="px-6 pb-4 flex-none">
          <div className="p-3 rounded-2xl bg-[#f8f9fb] border border-[#e5e7eb] text-[11px] text-[#4b5563] space-y-1 font-mono">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#6b7280] font-sans font-bold flex items-center gap-1">
                <Terminal className="w-3 h-3 text-[#2563eb]" /> Stack &amp; Runtime:
              </span>
              <span className="font-semibold text-[#111827]">
                Tauri 2 &bull; Rust &bull; Next.js 14 &bull; React 18 &bull; TypeScript &bull; SQLite
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#6b7280] font-sans font-bold">Repository:</span>
              <button
                onClick={() => handleOpenUrl(REPO_URL)}
                className="text-[#2563eb] hover:underline cursor-pointer"
              >
                {GITHUB_OWNER}/{GITHUB_REPO}
              </button>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="mt-auto px-6 py-3 bg-[#fafbfc] border-t border-[#e5e7eb] flex items-center justify-center text-xs text-[#6b7280] flex-none">
          <div className="flex items-center gap-1.5 text-[11.5px]">
            <span>Crafted by</span>
            <button
              onClick={() => handleOpenUrl(AUTHOR_URL)}
              className="font-bold text-[#111827] hover:text-[#2563eb] transition cursor-pointer"
            >
              @shareefmx
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
