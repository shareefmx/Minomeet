import React, { useEffect, useState, useCallback } from 'react';
import {
  X,
  Languages,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  Loader2,
  Headphones,
  Volume2,
  Mic,
  Download,
  Cpu,
  RotateCw,
} from 'lucide-react';
import { listen } from '@tauri-apps/api/event';
import {
  DEFAULT_INTERPRETER_CONFIG,
  InterpreterConfig,
  InterpreterModelDownloadStatus,
  LanguageCapability,
  ModelCompatibilityResult,
  ProcessingMode,
  TranscriptionModelCapability,
  TranslationDirection,
  ValidationCheckResult,
} from '../../types/interpreter';
import { interpreterService } from '../../services/interpreter';

interface InterpreterConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStart: (config: InterpreterConfig) => Promise<void>;
}

const CLOUD_PROVIDERS = ['gemini', 'openai', 'groq', 'anthropic', 'openrouter', 'custom-openai'];

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '—';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${Math.round(mb)} MB`;
}

function modelStatusLabel(status: string): string {
  switch (status) {
    case 'ready':
      return 'Ready';
    case 'installed':
      return 'Installed';
    case 'not_downloaded':
      return 'Not Downloaded';
    case 'downloading':
      return 'Downloading';
    case 'verifying':
      return 'Verifying';
    case 'incompatible':
      return 'Incompatible';
    case 'insufficient_storage':
      return 'Insufficient Storage';
    case 'download_failed':
      return 'Download Failed';
    default:
      return status;
  }
}

export const InterpreterConfigModal: React.FC<InterpreterConfigModalProps> = ({
  isOpen,
  onClose,
  onStart,
}) => {
  const [config, setConfig] = useState<InterpreterConfig>(DEFAULT_INTERPRETER_CONFIG);
  const [languages, setLanguages] = useState<LanguageCapability[]>([]);
  const [models, setModels] = useState<TranscriptionModelCapability[]>([]);
  const [compatibility, setCompatibility] = useState<ModelCompatibilityResult | null>(null);
  const [downloadStatus, setDownloadStatus] = useState<InterpreterModelDownloadStatus | null>(null);
  const [inputDevices, setInputDevices] = useState<string[]>([]);
  const [outputDevices, setOutputDevices] = useState<string[]>([]);
  const [validation, setValidation] = useState<ValidationCheckResult | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const refreshModels = useCallback(async (engine?: string) => {
    const list = await interpreterService.listModels(engine);
    setModels(list);
    return list;
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setErrorMsg(null);
    (async () => {
      const [saved, langs, ins, outs] = await Promise.all([
        interpreterService.getSettings(),
        interpreterService.getSupportedLanguages(),
        interpreterService.listInputDevices(),
        interpreterService.listOutputDevices(),
      ]);
      if (cancelled) return;
      const dir: TranslationDirection =
        saved.direction === 'subtitles_only' ? 'subtitles_only' : 'incoming';
      const eng = saved.transcriptionEngine || 'whisper';
      const mod = saved.transcriptionModelId || (eng === 'parakeet' ? 'parakeet-tdt-0.6b-v3-int8' : 'small');
      const nextCfg: InterpreterConfig = {
        ...DEFAULT_INTERPRETER_CONFIG,
        ...saved,
        meetingName: '',
        transcriptionEngine: eng,
        transcriptionModelId: mod,
        direction: dir,
        enableIncomingVoice: dir !== 'subtitles_only',
        enableOutgoingVoice: false,
      };
      setConfig(nextCfg);
      setLanguages(langs);
      setInputDevices(ins);
      setOutputDevices(outs);
      await refreshModels(eng);
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, refreshModels]);

  // Listen for real-time download progress events inside the popup
  useEffect(() => {
    if (!isOpen) return;
    let unlisten: (() => void) | undefined;
    const isTauri =
      typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
    if (!isTauri) return;

    listen<InterpreterModelDownloadStatus>('interpreter-model-download-progress', async (ev) => {
      const st = ev.payload;
      setDownloadStatus(st);
      if (st.status === 'completed' || st.status === 'cancelled' || st.status === 'failed' || st.status === 'insufficient_storage') {
        await refreshModels(config.transcriptionEngine);
        const compat = await interpreterService.checkModelLanguageSupport(
          config.transcriptionEngine,
          config.transcriptionModelId,
          config.myLanguage,
          config.participantLanguage
        );
        setCompatibility(compat);
      }
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});

    return () => {
      if (unlisten) unlisten();
    };
  }, [isOpen, config.transcriptionEngine, config.transcriptionModelId, config.myLanguage, config.participantLanguage, refreshModels]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setIsValidating(true);
    const timer = setTimeout(async () => {
      try {
        const [compat, val, dl] = await Promise.all([
          interpreterService.checkModelLanguageSupport(
            config.transcriptionEngine,
            config.transcriptionModelId,
            config.myLanguage,
            config.participantLanguage
          ),
          interpreterService.validateConfig(config),
          interpreterService.getModelDownloadStatus(
            config.transcriptionEngine,
            config.transcriptionModelId
          ),
        ]);
        if (!cancelled) {
          setCompatibility(compat);
          setValidation(val);
          if (dl.status !== 'idle') {
            setDownloadStatus(dl);
          }
          setIsValidating(false);
        }
      } catch {
        if (!cancelled) setIsValidating(false);
      }
    }, 100);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, config]);

  if (!isOpen) return null;

  const isSubtitlesOnly = config.direction === 'subtitles_only';
  const wantsVoice = !isSubtitlesOnly;

  const needsCloudConsent =
    config.processingMode !== 'local' &&
    (CLOUD_PROVIDERS.includes(config.translationProvider.toLowerCase()) ||
      (wantsVoice && config.ttsProvider === 'openai-tts'));

  const selectedModelMeta = models.find(
    (m) => m.engine === config.transcriptionEngine && m.id === config.transcriptionModelId
  );

  const isDownloadingSelected =
    downloadStatus &&
    downloadStatus.modelId === config.transcriptionModelId &&
    (downloadStatus.status === 'downloading' || downloadStatus.status === 'verifying');

  const handleEngineChange = async (newEngine: string) => {
    const list = await refreshModels(newEngine);
    const preferred =
      list.find(
        (m) =>
          m.installed &&
          m.supportedLanguages.includes(config.myLanguage) &&
          m.supportedLanguages.includes(config.participantLanguage)
      ) || list[0];
    setDownloadStatus(null);
    setConfig({
      ...config,
      transcriptionEngine: newEngine,
      transcriptionModelId: preferred?.id || (newEngine === 'parakeet' ? 'parakeet-tdt-0.6b-v3-int8' : 'small'),
    });
  };

  const handleSelectAndMaybeDownload = async (
    targetEngine: string,
    targetModelId: string,
    shouldDownload: boolean
  ) => {
    setErrorMsg(null);
    await refreshModels(targetEngine);
    setConfig((prev) => ({
      ...prev,
      transcriptionEngine: targetEngine,
      transcriptionModelId: targetModelId,
    }));
    if (shouldDownload) {
      await handleDownloadModel(targetEngine, targetModelId);
    }
  };

  const handleDownloadModel = async (eng = config.transcriptionEngine, mod = config.transcriptionModelId) => {
    setErrorMsg(null);
    try {
      await interpreterService.downloadModel(eng, mod);
      await refreshModels(eng);
    } catch (e: any) {
      setErrorMsg(e?.message || String(e));
    }
  };

  const handleCancelDownload = async () => {
    await interpreterService.cancelModelDownload(
      config.transcriptionEngine,
      config.transcriptionModelId
    );
    await refreshModels(config.transcriptionEngine);
  };

  const handleStart = async () => {
    setErrorMsg(null);
    setIsStarting(true);
    const sanitized: InterpreterConfig = {
      ...config,
      direction: isSubtitlesOnly ? 'subtitles_only' : 'incoming',
      enableIncomingVoice: wantsVoice,
      enableOutgoingVoice: false,
    };
    try {
      await interpreterService.saveSettings(sanitized);
      await onStart(sanitized);
      onClose();
    } catch (e: any) {
      setErrorMsg(e?.message || String(e));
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
                Incoming participant translation with original bilingual transcription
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
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4 text-sm">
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#374151] mb-1">My Language</label>
              <select
                value={config.myLanguage}
                onChange={(e) => setConfig({ ...config, myLanguage: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-sm focus:outline-none focus:border-[#2563eb]"
              >
                {languages.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name} ({l.nativeName})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#374151] mb-1">Participant Language</label>
              <select
                value={config.participantLanguage}
                onChange={(e) => setConfig({ ...config, participantLanguage: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-sm focus:outline-none focus:border-[#2563eb]"
              >
                {languages.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name} ({l.nativeName})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#374151] cursor-pointer">
            <input
              type="checkbox"
              checked={config.autoDetectSourceLanguage}
              onChange={(e) => setConfig({ ...config, autoDetectSourceLanguage: e.target.checked })}
              className="accent-[#2563eb]"
            />
            <span>Auto-detect spoken language per segment (uses multilingual model when supported)</span>
          </label>

          {/* Transcription Engine & Model Selection (Independent from Global Settings) */}
          <div className="p-3.5 rounded-xl border border-[#e5e7eb] bg-[#f9fafb] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
                <Cpu className="w-3.5 h-3.5 text-[#2563eb]" />
                <span>Transcription Engine &amp; Model (Session Independent)</span>
              </div>
              {selectedModelMeta && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    compatibility && !compatibility.compatible
                      ? 'bg-[#fef2f2] text-[#991b1b] border-[#fecaca]'
                      : selectedModelMeta.installed
                      ? 'bg-[#ecfdf5] text-[#065f46] border-[#a7f3d0]'
                      : 'bg-[#fffbeb] text-[#92400e] border-[#fde68a]'
                  }`}
                >
                  {compatibility && !compatibility.compatible
                    ? 'Incompatible'
                    : modelStatusLabel(selectedModelMeta.status)}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#374151] mb-1">Transcription Engine</label>
                <select
                  value={config.transcriptionEngine}
                  onChange={(e) => handleEngineChange(e.target.value)}
                  aria-label="Transcription Engine"
                  className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-sm focus:outline-none focus:border-[#2563eb]"
                >
                  <option value="whisper">Whisper (Multilingual 99 Langs)</option>
                  <option value="parakeet">Parakeet (Fast Streaming EU)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#374151] mb-1">Transcription Model</label>
                <select
                  value={config.transcriptionModelId}
                  onChange={(e) =>
                    setConfig({ ...config, transcriptionModelId: e.target.value })
                  }
                  aria-label="Transcription Model"
                  className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-sm focus:outline-none focus:border-[#2563eb]"
                >
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} — {modelStatusLabel(m.status)} ({formatBytes(m.downloadSizeBytes)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* In-Popup Incompatible Alternatives */}
            {compatibility && !compatibility.compatible && (
              <div className="p-3 rounded-xl bg-[#fef2f2] border border-[#fecaca] text-xs space-y-2">
                <div className="font-semibold text-[#991b1b]">
                  {compatibility.reason}
                </div>
                <div className="text-[#374151] font-medium">Compatible alternatives:</div>
                <div className="flex flex-wrap gap-1.5">
                  {compatibility.compatibleInstalled.slice(0, 3).map((alt) => (
                    <button
                      key={`inst-${alt.id}`}
                      type="button"
                      onClick={() => handleSelectAndMaybeDownload(alt.engine, alt.id, false)}
                      className="px-2.5 py-1 rounded-lg bg-[#ecfdf5] border border-[#a7f3d0] text-[#065f46] font-semibold hover:bg-[#d1fae5] cursor-pointer"
                    >
                      Select {alt.name} (Installed)
                    </button>
                  ))}
                  {compatibility.compatibleDownloadable.slice(0, 3).map((alt) => (
                    <button
                      key={`dl-${alt.id}`}
                      type="button"
                      onClick={() => handleSelectAndMaybeDownload(alt.engine, alt.id, true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#eff6ff] border border-[#bfdbfe] text-[#1d4ed8] font-semibold hover:bg-[#dbeafe] cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>Download {alt.name} ({formatBytes(alt.downloadSizeBytes)})</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Direct Download / Progress UI */}
            {compatibility?.compatible &&
              selectedModelMeta &&
              !selectedModelMeta.installed &&
              !isDownloadingSelected && (
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white border border-[#bfdbfe] text-xs">
                  <div>
                    <div className="font-semibold text-[#111827]">{selectedModelMeta.name}</div>
                    <div className="text-[#6b7280]">
                      Required download size: {formatBytes(selectedModelMeta.downloadSizeBytes)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownloadModel()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#2563eb] to-[#1d4ed8] text-white font-bold shadow-xs hover:opacity-95 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Model</span>
                  </button>
                </div>
              )}

            {isDownloadingSelected && downloadStatus && (
              <div className="p-3 rounded-xl bg-white border border-[#bfdbfe] space-y-2 text-xs">
                <div className="flex items-center justify-between font-semibold text-[#111827]">
                  <span>
                    {downloadStatus.status === 'verifying'
                      ? `Verifying ${selectedModelMeta?.name || downloadStatus.modelId}...`
                      : `Downloading ${selectedModelMeta?.name || downloadStatus.modelId}...`}
                  </span>
                  <span className="text-[#2563eb]">{Math.round(downloadStatus.progressPercent)}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-[#e5e7eb] overflow-hidden">
                  <div
                    className="h-full bg-[#2563eb] transition-all"
                    style={{ width: `${Math.min(100, Math.round(downloadStatus.progressPercent))}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#6b7280]">
                  <span>
                    {formatBytes(downloadStatus.downloadedBytes)} / {formatBytes(downloadStatus.totalBytes)}
                    {downloadStatus.speedBytesPerSec > 0
                      ? ` · ${(downloadStatus.speedBytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`
                      : ''}
                    {downloadStatus.etaSeconds != null ? ` · ~${downloadStatus.etaSeconds}s left` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={handleCancelDownload}
                    className="px-2 py-0.5 rounded border border-[#fecaca] bg-[#fef2f2] text-[#991b1b] font-semibold cursor-pointer"
                  >
                    Cancel Download
                  </button>
                </div>
              </div>
            )}

            {downloadStatus &&
              downloadStatus.modelId === config.transcriptionModelId &&
              (downloadStatus.status === 'failed' || downloadStatus.status === 'insufficient_storage') && (
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#fef2f2] border border-[#fecaca] text-xs text-[#991b1b]">
                  <span>{downloadStatus.error || 'Model download failed.'}</span>
                  <button
                    type="button"
                    onClick={() => handleDownloadModel()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[#fecaca] text-[#991b1b] font-semibold cursor-pointer shrink-0"
                  >
                    <RotateCw className="w-3 h-3" />
                    <span>Retry</span>
                  </button>
                </div>
              )}
          </div>

          {/* Mode & Audio Devices */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#374151] mb-1">Interpretation Mode</label>
              <select
                value={isSubtitlesOnly ? 'subtitles_only' : 'incoming'}
                onChange={(e) => {
                  const dir = e.target.value as TranslationDirection;
                  setConfig({
                    ...config,
                    direction: dir,
                    enableIncomingVoice: dir !== 'subtitles_only',
                    enableOutgoingVoice: false,
                  });
                }}
                aria-label="Interpretation Mode"
                className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-sm focus:outline-none focus:border-[#2563eb]"
              >
                <option value="incoming">Subtitles + Voice</option>
                <option value="subtitles_only">Subtitles Only</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#374151] mb-1">Physical Microphone</label>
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
              <label className="block text-xs font-semibold text-[#374151] mb-1">Output (Headphones / Speakers)</label>
              <select
                value={config.outputDeviceId || ''}
                disabled={isSubtitlesOnly}
                onChange={(e) => setConfig({ ...config, outputDeviceId: e.target.value || null })}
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#374151] mb-1">Processing Mode</label>
              <select
                value={config.processingMode}
                onChange={(e) => {
                  const mode = e.target.value as ProcessingMode;
                  setConfig({
                    ...config,
                    processingMode: mode,
                    translationProvider:
                      mode === 'local'
                        ? CLOUD_PROVIDERS.includes(config.translationProvider)
                          ? 'builtin-ai'
                          : config.translationProvider
                        : config.translationProvider,
                    ttsProvider: mode === 'local' ? 'native' : config.ttsProvider,
                  });
                }}
                className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-sm focus:outline-none focus:border-[#2563eb]"
              >
                <option value="local">Local-Only (100% On-Device)</option>
                <option value="hybrid">Hybrid (Local STT + Cloud Translation)</option>
                <option value="cloud">Cloud-Allowed</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#374151] mb-1">Translation Provider</label>
              <select
                value={config.translationProvider}
                onChange={(e) => setConfig({ ...config, translationProvider: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-sm focus:outline-none focus:border-[#2563eb]"
              >
                <option value="builtin-ai">Built-in Local AI (Qwen3.5)</option>
                <option value="ollama">Ollama (Local)</option>
                {config.processingMode !== 'local' && (
                  <>
                    <option value="gemini">Google Gemini (Cloud)</option>
                    <option value="openai">OpenAI (Cloud)</option>
                    <option value="groq">Groq (Cloud)</option>
                    <option value="anthropic">Anthropic Claude (Cloud)</option>
                    <option value="openrouter">OpenRouter (Cloud)</option>
                    <option value="custom-openai">Custom OpenAI Endpoint</option>
                  </>
                )}
              </select>
            </div>
          </div>

          {wantsVoice && (
            <div className="p-3.5 rounded-xl border border-[#e5e7eb] bg-[#f9fafb] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
                  <Headphones className="w-3.5 h-3.5 text-[#2563eb]" />
                  <span>Incoming Participant Voice Mix (TTS in {config.myLanguage.toUpperCase()})</span>
                </div>
                <select
                  value={config.ttsProvider}
                  onChange={(e) => setConfig({ ...config, ttsProvider: e.target.value })}
                  aria-label="TTS Provider"
                  className="px-2.5 py-1 rounded-lg border border-[#d6dbe2] bg-white text-xs focus:outline-none focus:border-[#2563eb]"
                >
                  <option value="native">macOS System Voice (Local)</option>
                  {config.processingMode !== 'local' && (
                    <option value="openai-tts">OpenAI TTS (Cloud)</option>
                  )}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <div className="flex justify-between text-[#374151]">
                    <span>Original Participant Gain</span>
                    <span className="font-semibold text-[#2563eb]">
                      {Math.round(config.incomingOriginalVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(config.incomingOriginalVolume * 100)}
                    onChange={(e) =>
                      setConfig({ ...config, incomingOriginalVolume: Number(e.target.value) / 100 })
                    }
                    className="w-full accent-[#2563eb]"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-[#374151]">
                    <span>Translated Voice Gain</span>
                    <span className="font-semibold text-[#2563eb]">
                      {Math.round(config.incomingTranslatedVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={150}
                    value={Math.round(config.incomingTranslatedVolume * 100)}
                    onChange={(e) =>
                      setConfig({ ...config, incomingTranslatedVolume: Number(e.target.value) / 100 })
                    }
                    className="w-full accent-[#2563eb]"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-[#374151]">
                    <span>Voice Speed</span>
                    <span className="font-semibold">{config.voiceSpeed.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={75}
                    max={135}
                    step={5}
                    value={Math.round(config.voiceSpeed * 100)}
                    onChange={(e) =>
                      setConfig({ ...config, voiceSpeed: Number(e.target.value) / 100 })
                    }
                    className="w-full accent-[#2563eb]"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-[#374151]">
                    <span>Voice Pitch</span>
                    <span className="font-semibold">{config.voicePitch.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={80}
                    max={120}
                    step={5}
                    value={Math.round(config.voicePitch * 100)}
                    onChange={(e) =>
                      setConfig({ ...config, voicePitch: Number(e.target.value) / 100 })
                    }
                    className="w-full accent-[#2563eb]"
                  />
                </label>
              </div>

              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-xs text-[#374151] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.echoCancellation}
                    onChange={(e) => setConfig({ ...config, echoCancellation: e.target.checked })}
                    className="accent-[#2563eb]"
                  />
                  <span>Acoustic Echo Cancellation (uses live playback mix reference)</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-[#374151] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.audioDucking}
                    onChange={(e) => setConfig({ ...config, audioDucking: e.target.checked })}
                    className="accent-[#2563eb]"
                  />
                  <span>Duck original participant audio while translated TTS plays</span>
                </label>
              </div>

              <div className="flex items-start gap-2 text-[11px] text-[#4b5563]">
                <Volume2 className="w-3.5 h-3.5 text-[#2563eb] shrink-0 mt-0.5" />
                <span>
                  Use headphones so translated voice never leaks back into your mic. Remote participants keep hearing your real microphone directly; your speech is never translated.
                </span>
              </div>
            </div>
          )}

          {needsCloudConsent && (
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#eff6ff] border border-[#bfdbfe] text-xs text-[#1e3a8a] cursor-pointer">
              <input
                type="checkbox"
                checked={config.cloudConsentAccepted}
                onChange={(e) => setConfig({ ...config, cloudConsentAccepted: e.target.checked })}
                className="mt-0.5 accent-[#2563eb]"
              />
              <span>
                <strong>Cloud Consent Required:</strong> Authorize sending participant speech segments to{' '}
                <strong>{config.translationProvider}</strong> for translation. Local-only mode never transmits data externally.
              </span>
            </label>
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
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
              {validation.valid && validation.warnings.length === 0 && !isValidating && (
                <div className="flex items-center gap-2 p-2.5 rounded-xl bg-[#ecfdf5] border border-[#a7f3d0] text-[#065f46]">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    {selectedModelMeta?.name || config.transcriptionModelId} verified for{' '}
                    {config.myLanguage.toUpperCase()} &larr; {config.participantLanguage.toUpperCase()}.
                  </span>
                </div>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-[#fef2f2] border border-[#fecaca] text-xs text-[#991b1b]">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center gap-2 text-[11px] text-[#6b7280]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#2563eb]" />
            <span>
              Your microphone audio is saved cleanly at full quality without virtual mic routing.
            </span>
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
            disabled={isStarting || Boolean(isDownloadingSelected) || (validation !== null && !validation.valid)}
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
