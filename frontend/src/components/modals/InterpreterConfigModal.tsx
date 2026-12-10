// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { getErrorMessage, isAbortError } from '@/utils/errors';
import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  X,
  Languages,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  Loader2,
  Headphones,
  Clock,
  Download,
  ExternalLink,
  Volume2,
} from 'lucide-react';
import { listen } from '@tauri-apps/api/event';
import {
  coerceSelectableDirection,
  DEFAULT_INTERPRETER_CONFIG,
  DeviceClassification,
  INTERPRETER_BETA_NOTICES,
  InterpreterConfig,
  InterpreterDefaultAiStatus,
  InterpreterModelDownloadStatus,
  LanguageCapability,
  PARAKEET_V3_MODEL_ID,
  SpeechModelCapability,
  ValidationCheckResult,
} from '../../types/interpreter';
import { interpreterService, sanitizePersistedConfig } from '../../services/interpreter';
import { ModePortalDropdown } from '../interpreter/ModePortalDropdown';
import { AudioLevelsCard } from '../interpreter/AudioLevelsCard';

interface InterpreterConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStart: (config: InterpreterConfig) => Promise<void>;
}

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '—';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${Math.round(mb)} MB`;
}

export const InterpreterConfigModal: React.FC<InterpreterConfigModalProps> = ({
  isOpen,
  onClose,
  onStart,
}) => {
  const [config, setConfig] = useState<InterpreterConfig>(DEFAULT_INTERPRETER_CONFIG);
  const [languages, setLanguages] = useState<LanguageCapability[]>([]);
  const [modelStatus, setModelStatus] = useState<SpeechModelCapability | null>(null);
  const [downloadStatus, setDownloadStatus] = useState<InterpreterModelDownloadStatus | null>(null);
  const [defaultAi, setDefaultAi] = useState<InterpreterDefaultAiStatus | null>(null);
  const [outputClass, setOutputClass] = useState<DeviceClassification | null>(null);
  const [inputDevices, setInputDevices] = useState<string[]>([]);
  const [outputDevices, setOutputDevices] = useState<string[]>([]);
  const [originalMuted, setOriginalMuted] = useState(false);
  const [translatedMuted, setTranslatedMuted] = useState(false);
  const [savedOriginalBeforeMute, setSavedOriginalBeforeMute] = useState(0.2);
  const [savedTranslatedBeforeMute, setSavedTranslatedBeforeMute] = useState(1.0);
  const [isPreviewingVoice, setIsPreviewingVoice] = useState(false);
  const [validation, setValidation] = useState<ValidationCheckResult | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [isDownloadingBuiltin, setIsDownloadingBuiltin] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const outputSelectRef = useRef<HTMLSelectElement | null>(null);

  const refreshRuntimeState = useCallback(async () => {
    const [mod, ai] = await Promise.all([
      interpreterService.getFixedModelStatus(),
      interpreterService.getDefaultAiStatus(),
    ]);
    setModelStatus(mod);
    setDefaultAi(ai);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setErrorMsg(null);
    (async () => {
      const [saved, langs, ins, outs, mod, ai] = await Promise.all([
        interpreterService.getSettings(),
        interpreterService.getSupportedLanguages(),
        interpreterService.listInputDevices(),
        interpreterService.listOutputDevices(),
        interpreterService.getFixedModelStatus(),
        interpreterService.getDefaultAiStatus(),
      ]);
      if (cancelled) return;
      const validCodes = new Set(langs.map((l) => l.code));
      const safeMyLang = validCodes.has(saved.myLanguage) ? saved.myLanguage : 'en';
      const safePartLang =
        validCodes.has(saved.participantLanguage) && saved.participantLanguage !== safeMyLang
          ? saved.participantLanguage
          : safeMyLang === 'es'
          ? 'en'
          : 'es';

      const nextCfg: InterpreterConfig = {
        ...DEFAULT_INTERPRETER_CONFIG,
        ...sanitizePersistedConfig(saved),
        meetingName: '',
        myLanguage: safeMyLang,
        participantLanguage: safePartLang,
        allowCloudThisSession: false,
        useBuiltinLocalThisSession: false,
        allowSpeakerOutputWarning: false,
      };
      setConfig(nextCfg);
      setOriginalMuted(false);
      setTranslatedMuted(false);
      setSavedOriginalBeforeMute(nextCfg.incomingOriginalVolume > 0 ? nextCfg.incomingOriginalVolume : 0.2);
      setSavedTranslatedBeforeMute(nextCfg.incomingTranslatedVolume > 0 ? nextCfg.incomingTranslatedVolume : 1.0);
      setLanguages(langs);
      setInputDevices(ins);
      setOutputDevices(outs);
      setModelStatus(mod);
      setDefaultAi(ai);
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    let unlisten: (() => void) | undefined;
    const isTauri =
      typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
    if (!isTauri) return;

    listen<InterpreterModelDownloadStatus>('interpreter-model-download-progress', async (ev) => {
      const st = ev.payload;
      setDownloadStatus(st);
      if (['completed', 'cancelled', 'failed', 'insufficient_storage'].includes(st.status)) {
        await refreshRuntimeState();
      }
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});

    return () => {
      if (unlisten) unlisten();
    };
  }, [isOpen, refreshRuntimeState]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setIsValidating(true);
    const timer = setTimeout(async () => {
      try {
        const [val, outCls, dl] = await Promise.all([
          interpreterService.validateConfig(config),
          interpreterService.classifyOutputDevice(config.outputDeviceId),
          interpreterService.getParakeetDownloadStatus(),
        ]);
        if (!cancelled) {
          setValidation(val);
          setOutputClass(outCls);
          if (dl.status !== 'idle') {
            setDownloadStatus(dl);
          }
          setIsValidating(false);
        }
      } catch {
        if (!cancelled) setIsValidating(false);
      }
    }, 80);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, config]);

  if (!isOpen) return null;

  const myLangCap = languages.find((l) => l.code === config.myLanguage);
  const participantLangCap = languages.find((l) => l.code === config.participantLanguage);
  const myLangNoVoice = myLangCap ? !myLangCap.ttsLocalAvailable : false;
  const participantLangNoVoice = participantLangCap ? !participantLangCap.ttsLocalAvailable : false;

  const activeMode = coerceSelectableDirection(config.direction);
  const isSubtitlesOnly = activeMode === 'subtitles_only';
  const wantsIncomingVoice = !isSubtitlesOnly;

  const isDownloadingParakeet =
    downloadStatus?.modelId === PARAKEET_V3_MODEL_ID &&
    (downloadStatus.status === 'downloading' || downloadStatus.status === 'verifying');

  const showSpeakerAmber =
    wantsIncomingVoice &&
    !myLangNoVoice &&
    outputClass?.isSpeaker &&
    !config.allowSpeakerOutputWarning;

  const showHeadphoneGreen =
    wantsIncomingVoice && !myLangNoVoice && outputClass?.isHeadphone;

  const controlledRoutingReady = Boolean(
    validation?.controlledRoutingReady ?? outputClass?.controlledRoutingReady
  );

  const needsCloudChoiceUnresolved =
    defaultAi !== null &&
    !defaultAi.isLocal &&
    !config.allowCloudThisSession &&
    !config.useBuiltinLocalThisSession;

  const handleDownloadParakeet = async () => {
    setErrorMsg(null);
    try {
      await interpreterService.downloadParakeetModel();
      await refreshRuntimeState();
    } catch (e: unknown) {
      setErrorMsg(getErrorMessage(e) || String(e));
    }
  };

  const handleDownloadBuiltinAi = async () => {
    setErrorMsg(null);
    setIsDownloadingBuiltin(true);
    try {
      await interpreterService.downloadBuiltinAiModel(
        defaultAi?.builtinLocalModel || 'qwen3.5:4b'
      );
      await refreshRuntimeState();
    } catch (e: unknown) {
      setErrorMsg(getErrorMessage(e) || String(e));
    } finally {
      setIsDownloadingBuiltin(false);
    }
  };

  const handlePreviewTranslated = async () => {
    if (isPreviewingVoice || myLangNoVoice) return;
    setIsPreviewingVoice(true);
    try {
      await interpreterService.testTranslatedAudio({
        language: config.myLanguage,
        voice: config.incomingVoice,
        outputDeviceId: config.outputDeviceId,
        speed: config.voiceSpeed,
        pitch: config.voicePitch,
      });
    } catch (e: unknown) {
      setErrorMsg(getErrorMessage(e) || String(e));
    } finally {
      setIsPreviewingVoice(false);
    }
  };

  const handleStart = async () => {
    setErrorMsg(null);
    if (showSpeakerAmber) {
      setErrorMsg('Please confirm speaker usage ("Continue anyway") or choose headphones.');
      return;
    }
    setIsStarting(true);
    const dir = coerceSelectableDirection(config.direction);
    const sanitized: InterpreterConfig = {
      ...config,
      direction: dir,
      incomingOriginalVolume: originalMuted ? 0 : config.incomingOriginalVolume,
      incomingTranslatedVolume: translatedMuted ? 0 : config.incomingTranslatedVolume,
      enableIncomingVoice: dir === 'incoming' && !myLangNoVoice && !translatedMuted,
      enableOutgoingVoice: false,
    };
    try {
      await interpreterService.saveSettings(sanitized);
      await onStart(sanitized);
      onClose();
    } catch (e: unknown) {
      setErrorMsg(getErrorMessage(e) || String(e));
    } finally {
      setIsStarting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="interpreter-modal-title"
    >
      <div className="bg-white rounded-2xl border border-[#e5e7eb] shadow-2xl w-full max-w-xl max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden text-[#111827]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#e5e7eb] flex-none">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#2563eb] to-[#1d4ed8] flex items-center justify-center text-white">
              <Languages className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 id="interpreter-modal-title" className="text-base font-bold text-[#111827]">
                  AI Interpreter
                </h2>
                <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-[#eff6ff] text-[#2563eb] border border-[#bfdbfe]">
                  BETA
                </span>
              </div>
              <p className="text-xs text-[#6b7280]">
                Real-time translated subtitles &amp; local voice interpretation
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#6b7280] hover:text-[#111827] hover:bg-[#f3f4f6] transition cursor-pointer"
            aria-label="Close AI Interpreter configuration"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-3.5 text-sm no-scrollbar">
          {/* Compact Info Cards at Top (Blue / Light-Blue Palette) */}
          <div className="space-y-2.5" data-testid="interpreter-setup-notices">
            <div className="p-3 rounded-xl bg-[#eff6ff] border border-[#bfdbfe] text-xs space-y-1">
              <div className="font-bold text-[#1e3a8a]">What it does</div>
              <p className="text-[#1e40af] leading-relaxed">{INTERPRETER_BETA_NOTICES.whatItDoes}</p>
            </div>

            <div className="p-3 rounded-xl bg-[#eff6ff] border border-[#93c5fd] text-xs flex items-start gap-2.5">
              <Headphones className="w-4 h-4 text-[#2563eb] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold text-[#1e3a8a]">Use headphones</div>
                <p className="text-[#1e40af] leading-relaxed">{INTERPRETER_BETA_NOTICES.useHeadphones}</p>
              </div>
            </div>

            <div className="p-2.5 rounded-xl bg-[#f8fafc] border border-[#dbeafe] text-xs flex items-start gap-2">
              <Clock className="w-3.5 h-3.5 text-[#2563eb] shrink-0 mt-0.5" />
              <div className="space-y-0.5 text-[#334155]">
                <div>
                  <span className="font-semibold text-[#1e3a8a]">Beta delay:</span>{' '}
                  {INTERPRETER_BETA_NOTICES.betaDelay}
                </div>
                <div className="text-[11px] text-[#64748b]">{INTERPRETER_BETA_NOTICES.disclosure}</div>
              </div>
            </div>
          </div>

          {/* Meeting Name */}
          <div>
            <label className="block text-xs font-semibold text-[#374151] mb-1">Meeting Name</label>
            <input
              type="text"
              value={config.meetingName}
              onChange={(e) => setConfig({ ...config, meetingName: e.target.value })}
              placeholder="Enter meeting name (optional)"
              className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] text-sm focus:outline-none focus:border-[#2563eb] focus:ring-1 focus:ring-[#2563eb]"
            />
          </div>

          {/* Language Pickers (Parakeet v3 25-language intersection only) */}
          <div className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-[#374151]">My Language</label>
                  {myLangNoVoice && (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-[#fffbeb] text-[#92400e] border border-[#fde68a]">
                      Subtitles only
                    </span>
                  )}
                </div>
                <select
                  value={config.myLanguage}
                  onChange={(e) => setConfig({ ...config, myLanguage: e.target.value })}
                  aria-label="My Language"
                  className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-sm focus:outline-none focus:border-[#2563eb]"
                >
                  {languages.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.name} ({l.nativeName}){!l.ttsLocalAvailable ? ' — Subtitles only' : ''}
                    </option>
                  ))}
                </select>
                {myLangNoVoice && (
                  <button
                    type="button"
                    onClick={() => interpreterService.openVoiceInstallSettings()}
                    className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563eb] hover:underline cursor-pointer"
                  >
                    <span>No local voice installed — Install system voice</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-[#374151]">Participant Language</label>
                  {participantLangNoVoice && (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-[#fffbeb] text-[#92400e] border border-[#fde68a]">
                      Subtitles only
                    </span>
                  )}
                </div>
                <select
                  value={config.participantLanguage}
                  onChange={(e) => setConfig({ ...config, participantLanguage: e.target.value })}
                  aria-label="Participant Language"
                  className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-sm focus:outline-none focus:border-[#2563eb]"
                >
                  {languages.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.name} ({l.nativeName}){!l.ttsLocalAvailable ? ' — Subtitles only' : ''}
                    </option>
                  ))}
                </select>
                {participantLangNoVoice && (
                  <button
                    type="button"
                    onClick={() => interpreterService.openVoiceInstallSettings()}
                    className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563eb] hover:underline cursor-pointer"
                  >
                    <span>No local voice installed — Install system voice</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            <p className="text-[11px] text-[#6b7280] leading-relaxed" data-testid="beta-languages-note">
              {INTERPRETER_BETA_NOTICES.languagesFooter}
            </p>
          </div>

          {/* Parakeet TDT 0.6B v3 missing check (fixed, no model switcher) */}
          {modelStatus && !modelStatus.installed && (
            <div className="p-3 rounded-xl bg-[#fffbeb] border border-[#fde68a] text-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#92400e]">
                  Built-in Parakeet TDT 0.6B v3 speech model is not downloaded ({formatBytes(modelStatus.downloadSizeBytes)}).
                </span>
                {!isDownloadingParakeet && (
                  <button
                    type="button"
                    onClick={handleDownloadParakeet}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2563eb] text-white font-semibold hover:bg-[#1d4ed8] cursor-pointer shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
                  </button>
                )}
              </div>
              {isDownloadingParakeet && downloadStatus && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-[#374151]">
                    <span>Downloading Parakeet v3…</span>
                    <span>{Math.round(downloadStatus.progressPercent)}%</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[#e5e7eb] overflow-hidden">
                    <div
                      className="h-full bg-[#2563eb]"
                      style={{ width: `${Math.min(100, Math.round(downloadStatus.progressPercent))}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Cloud Default AI Warning & Explicit Session-Only Choice */}
          {defaultAi && !defaultAi.isLocal && (
            <div
              data-testid="cloud-ai-confirm-card"
              className="p-3.5 rounded-xl bg-[#eff6ff] border border-[#93c5fd] text-xs space-y-2.5"
            >
              <div className="font-semibold text-[#1e3a8a]">
                Your default AI is {defaultAi.providerName}, a cloud service. Interpreter text would leave this device.
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="flex-1 space-y-1">
                  <button
                    type="button"
                    disabled={!defaultAi.builtinLocalInstalled}
                    onClick={() =>
                      setConfig({
                        ...config,
                        useBuiltinLocalThisSession: true,
                        allowCloudThisSession: false,
                      })
                    }
                    className={`w-full px-3 py-2 rounded-xl border text-left font-semibold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                      config.useBuiltinLocalThisSession
                        ? 'bg-[#2563eb] text-white border-[#1d4ed8]'
                        : 'bg-white text-[#1e3a8a] border-[#bfdbfe] hover:bg-[#dbeafe]'
                    }`}
                  >
                    Use Built-in Local AI instead
                  </button>
                  {!defaultAi.builtinLocalInstalled && (
                    <div className="flex items-center justify-between text-[11px] text-[#6b7280] px-1">
                      <span>{defaultAi.builtinLocalReason || 'Built-in model not installed'}</span>
                      <button
                        type="button"
                        onClick={handleDownloadBuiltinAi}
                        disabled={isDownloadingBuiltin}
                        className="font-semibold text-[#2563eb] hover:underline cursor-pointer"
                      >
                        {isDownloadingBuiltin ? 'Downloading…' : 'Download'}
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setConfig({
                      ...config,
                      allowCloudThisSession: !config.allowCloudThisSession,
                      useBuiltinLocalThisSession: false,
                    })
                  }
                  className={`flex-1 px-3 py-2 rounded-xl border text-left font-semibold transition cursor-pointer ${
                    config.allowCloudThisSession
                      ? 'bg-[#2563eb] text-white border-[#1d4ed8]'
                      : 'bg-white text-[#1e3a8a] border-[#bfdbfe] hover:bg-[#dbeafe]'
                  }`}
                >
                  Allow cloud for this session
                </button>
              </div>
              <div className="text-[11px] text-[#475569]">
                Cloud permission is never saved across sessions. System voices stay local.
              </div>
            </div>
          )}

          {/* Mode & Audio Devices */}
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-[#374151] mb-1">Mode</label>
              <ModePortalDropdown
                value={activeMode}
                ariaLabel="Translation Direction"
                onChange={(dir) => {
                  const next = {
                    ...config,
                    direction: dir,
                    enableIncomingVoice: dir === 'incoming',
                    enableOutgoingVoice: false,
                  };
                  setConfig(next);
                  interpreterService.saveSettings(next).catch(() => {});
                }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#374151] mb-1">Microphone</label>
                <select
                  value={config.micDeviceId || ''}
                  onChange={(e) => setConfig({ ...config, micDeviceId: e.target.value || null })}
                  aria-label="Microphone Device"
                  className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-sm focus:outline-none focus:border-[#2563eb]"
                >
                  <option value="">Default Microphone</option>
                  {inputDevices.map((dev) => (
                    <option key={dev} value={dev}>
                      {dev}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#374151] mb-1">Output Device</label>
                <select
                  ref={outputSelectRef}
                  value={config.outputDeviceId || ''}
                  disabled={isSubtitlesOnly}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      outputDeviceId: e.target.value || null,
                      allowSpeakerOutputWarning: false,
                    })
                  }
                  aria-label="Output Device"
                  className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-sm focus:outline-none focus:border-[#2563eb] disabled:bg-[#f9fafb] disabled:text-[#9ca3af]"
                >
                  <option value="">Default Output Device</option>
                  {outputDevices.map((dev) => (
                    <option key={dev} value={dev}>
                      {dev}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Audio Levels Card (Incoming Only) / Disabled Message (Subtitles Only) */}
          <AudioLevelsCard
            direction={activeMode}
            originalLevel={config.incomingOriginalVolume}
            translatedLevel={config.incomingTranslatedVolume}
            originalMuted={originalMuted}
            translatedMuted={translatedMuted}
            controlledRoutingReady={controlledRoutingReady}
            previewDisabled={myLangNoVoice}
            isPreviewing={isPreviewingVoice}
            onPreviewTranslated={handlePreviewTranslated}
            onChangeOriginalLevel={(next) => {
              setOriginalMuted(false);
              if (next > 0) setSavedOriginalBeforeMute(next);
              const updated = { ...config, incomingOriginalVolume: next };
              setConfig(updated);
              interpreterService.saveSettings(updated).catch(() => {});
            }}
            onChangeTranslatedLevel={(next) => {
              setTranslatedMuted(false);
              if (next > 0) setSavedTranslatedBeforeMute(next);
              const updated = { ...config, incomingTranslatedVolume: next };
              setConfig(updated);
              interpreterService.saveSettings(updated).catch(() => {});
            }}
            onToggleOriginalMute={() => {
              const nextMuted = !originalMuted;
              setOriginalMuted(nextMuted);
              const updated = {
                ...config,
                incomingOriginalVolume: nextMuted ? 0 : savedOriginalBeforeMute || 0.2,
              };
              setConfig(updated);
              interpreterService.saveSettings(updated).catch(() => {});
            }}
            onToggleTranslatedMute={() => {
              const nextMuted = !translatedMuted;
              setTranslatedMuted(nextMuted);
              const updated = {
                ...config,
                incomingTranslatedVolume: nextMuted ? 0 : savedTranslatedBeforeMute || 1.0,
              };
              setConfig(updated);
              interpreterService.saveSettings(updated).catch(() => {});
            }}
          />

          {/* Speaker vs Headphones Check */}
          {showSpeakerAmber && (
            <div
              data-testid="speaker-warning-banner"
              className="p-3 rounded-xl bg-[#fffbeb] border border-[#fde68a] text-xs text-[#92400e] space-y-2"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#d97706]" />
                <span>
                  Built-in speakers ({outputClass?.deviceName}) selected. Microphone may pick up translated playback causing echo and repeated translations.
                </span>
              </div>
              <div className="flex items-center gap-2 pl-6">
                <button
                  type="button"
                  onClick={() => outputSelectRef.current?.focus()}
                  className="px-2.5 py-1 rounded-lg bg-white border border-[#fcd34d] text-[#92400e] font-semibold hover:bg-[#fef3c7] cursor-pointer"
                >
                  Choose another device
                </button>
                <button
                  type="button"
                  onClick={() => setConfig({ ...config, allowSpeakerOutputWarning: true })}
                  className="px-2.5 py-1 rounded-lg bg-[#d97706] text-white font-semibold hover:bg-[#b45309] cursor-pointer"
                >
                  Continue anyway
                </button>
              </div>
            </div>
          )}

          {showHeadphoneGreen && (
            <div
              data-testid="headphone-green-check"
              className="flex items-center gap-2 p-2.5 rounded-xl bg-[#ecfdf5] border border-[#a7f3d0] text-xs text-[#065f46]"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Headphones detected ({outputClass?.deviceName}) — ready for isolated voice output.</span>
            </div>
          )}

          {validation && (
            <div className="space-y-1.5 text-xs">
              {validation.errors.map((err, idx) => (
                <div key={idx} className="flex items-start gap-2 p-2.5 rounded-xl bg-[#fef2f2] border border-[#fecaca] text-[#991b1b]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{err}</span>
                </div>
              ))}
              {validation.warnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-2 p-2.5 rounded-xl bg-[#fffbeb] border border-[#fde68a] text-[#92400e]">
                  <Volume2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-[#fef2f2] border border-[#fecaca] text-xs text-[#991b1b]">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center gap-2 text-[11px] text-[#6b7280]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#2563eb]" />
            <span>Acoustic echo protection &amp; synthetic audio tagging remain active throughout your session.</span>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 px-6 py-3.5 border-t border-[#e5e7eb] bg-[#f9fafb] flex-none">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-[#e5e7eb] bg-white text-xs font-semibold text-[#374151] hover:bg-[#f3f4f6] transition cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleStart}
            disabled={
              isStarting ||
              Boolean(isDownloadingParakeet) ||
              needsCloudChoiceUnresolved ||
              Boolean(showSpeakerAmber) ||
              (validation !== null && !validation.valid && !isValidating)
            }
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-[#2563eb] to-[#1d4ed8] text-white text-xs font-bold shadow-sm hover:opacity-95 disabled:opacity-50 transition cursor-pointer"
          >
            {isStarting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Start AI Interpreter</span>
          </button>
        </div>
      </div>
    </div>
  );
};
