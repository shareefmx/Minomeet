import React, { useEffect, useState } from 'react';
import {
  Languages,
  Headphones,
  Cpu,
  ShieldCheck,
  Save,
  RotateCw,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ExternalLink,
  Download,
  Activity,
} from 'lucide-react';
import {
  DEFAULT_INTERPRETER_CONFIG,
  InterpreterConfig,
  InterpreterDiagnostics,
  LanguageCapability,
  ModelCompatibilityResult,
  ProcessingMode,
  TranscriptionModelCapability,
  TranslationDirection,
  ValidationCheckResult,
} from '../../types/interpreter';
import { interpreterService } from '../../services/interpreter';
import { useMeeting } from '../../context/MeetingContext';

interface InterpreterSettingsTabProps {
  onOpenAiModelSettings: () => void;
}

const CLOUD_PROVIDERS = ['gemini', 'openai', 'groq', 'anthropic', 'openrouter', 'custom-openai'];

export const InterpreterSettingsTab: React.FC<InterpreterSettingsTabProps> = ({
  onOpenAiModelSettings,
}) => {
  const { showToast } = useMeeting();
  const [config, setConfig] = useState<InterpreterConfig>(DEFAULT_INTERPRETER_CONFIG);
  const [languages, setLanguages] = useState<LanguageCapability[]>([]);
  const [models, setModels] = useState<TranscriptionModelCapability[]>([]);
  const [compatibility, setCompatibility] = useState<ModelCompatibilityResult | null>(null);
  const [inputDevices, setInputDevices] = useState<string[]>([]);
  const [outputDevices, setOutputDevices] = useState<string[]>([]);
  const [incomingVoices, setIncomingVoices] = useState<string[]>([]);
  const [validation, setValidation] = useState<ValidationCheckResult | null>(null);
  const [diagnostics, setDiagnostics] = useState<InterpreterDiagnostics | null>(null);
  const [isDownloadingModel, setIsDownloadingModel] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const loadAll = async () => {
    setIsLoading(true);
    try {
      const [saved, langs, ins, outs, diag] = await Promise.all([
        interpreterService.getSettings(),
        interpreterService.getSupportedLanguages(),
        interpreterService.listInputDevices(),
        interpreterService.listOutputDevices(),
        interpreterService.getDiagnostics(),
      ]);
      const dir: TranslationDirection =
        saved.direction === 'subtitles_only' ? 'subtitles_only' : 'incoming';
      const eng = saved.transcriptionEngine || 'whisper';
      const nextCfg: InterpreterConfig = {
        ...DEFAULT_INTERPRETER_CONFIG,
        ...saved,
        meetingName: '',
        transcriptionEngine: eng,
        transcriptionModelId: saved.transcriptionModelId || 'small',
        direction: dir,
        enableIncomingVoice: dir !== 'subtitles_only',
        enableOutgoingVoice: false,
      };
      setConfig(nextCfg);
      setLanguages(langs);
      setInputDevices(ins);
      setOutputDevices(outs);
      setDiagnostics(diag);
      setModels(await interpreterService.listModels(eng));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [inV, val, compat, mods] = await Promise.all([
        interpreterService.listTtsVoices(config.myLanguage),
        interpreterService.validateConfig(config),
        interpreterService.checkModelLanguageSupport(
          config.transcriptionEngine,
          config.transcriptionModelId,
          config.myLanguage,
          config.participantLanguage
        ),
        interpreterService.listModels(config.transcriptionEngine),
      ]);
      if (!cancelled) {
        setIncomingVoices(inV);
        setValidation(val);
        setCompatibility(compat);
        setModels(mods);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [config]);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await interpreterService.saveSettings({
        ...config,
        enableOutgoingVoice: false,
        direction: config.direction === 'subtitles_only' ? 'subtitles_only' : 'incoming',
      });
      showToast('Saved', 'AI Interpreter defaults updated.', 'success');
    } catch (e: any) {
      showToast('Validation Error', e?.message || String(e), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = async () => {
    const defaults = await interpreterService.resetSettings();
    setConfig({
      ...DEFAULT_INTERPRETER_CONFIG,
      ...defaults,
      meetingName: '',
      enableOutgoingVoice: false,
    });
    showToast('Reset', 'Restored AI Interpreter defaults (20% / 100% / 1.0x).', 'info');
  };

  const handleDownloadModel = async () => {
    setIsDownloadingModel(true);
    try {
      await interpreterService.downloadModel(
        config.transcriptionEngine,
        config.transcriptionModelId
      );
      setModels(await interpreterService.listModels(config.transcriptionEngine));
      showToast('Model Ready', `${config.transcriptionModelId} downloaded and verified.`, 'success');
    } catch (e: any) {
      showToast('Download Error', e?.message || String(e), 'error');
    } finally {
      setIsDownloadingModel(false);
    }
  };

  const needsCloudConsent =
    config.processingMode !== 'local' &&
    (CLOUD_PROVIDERS.includes(config.translationProvider.toLowerCase()) ||
      config.ttsProvider === 'openai-tts');

  const selectedModelMeta = models.find(
    (m) => m.engine === config.transcriptionEngine && m.id === config.transcriptionModelId
  );

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 py-8 text-xs text-[#6b7280]">
        <Loader2 className="w-4 h-4 animate-spin text-[#2563eb]" />
        <span>Loading AI Interpreter settings...</span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="border border-[#bfdbfe] bg-[#eff6ff] rounded-2xl p-4 flex items-start justify-between gap-3 flex-wrap">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Languages className="w-4 h-4 text-[#2563eb]" />
            <h4 className="text-sm font-bold text-[#111827]">AI Interpreter (Beta)</h4>
            <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-white text-[#2563eb] border border-[#bfdbfe]">
              BETA
            </span>
          </div>
          <p className="text-xs text-[#374151]">
            Incoming-only participant translation with original bilingual transcription. Independent from global Start Recording model preferences.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#d6dbe2] bg-white text-xs font-semibold text-[#374151] hover:bg-[#f3f4f6] cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving || (validation !== null && !validation.valid)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#2563eb] to-[#1d4ed8] text-white text-xs font-bold shadow-xs hover:opacity-95 disabled:opacity-50 cursor-pointer"
          >
            {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>Save Defaults</span>
          </button>
        </div>
      </div>

      {/* General & Languages */}
      <div className="border border-[#e5e7eb] rounded-2xl p-5 bg-white shadow-xs space-y-4">
        <h4 className="text-sm font-bold text-[#111827]">General &amp; Default Mode</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <label className="space-y-1">
            <span className="block font-semibold text-[#374151]">My Language</span>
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
          </label>

          <label className="space-y-1">
            <span className="block font-semibold text-[#374151]">Participant Language</span>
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
          </label>

          <label className="space-y-1">
            <span className="block font-semibold text-[#374151]">Default Interpretation Mode</span>
            <select
              value={config.direction === 'subtitles_only' ? 'subtitles_only' : 'incoming'}
              onChange={(e) => {
                const dir = e.target.value as TranslationDirection;
                setConfig({
                  ...config,
                  direction: dir,
                  enableIncomingVoice: dir !== 'subtitles_only',
                  enableOutgoingVoice: false,
                });
              }}
              className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-sm focus:outline-none focus:border-[#2563eb]"
            >
              <option value="incoming">Subtitles + Voice (Incoming Participant Audio)</option>
              <option value="subtitles_only">Subtitles Only</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="block font-semibold text-[#374151]">Voice Speed (Natural 1.0x)</span>
            <div className="flex items-center gap-3 pt-1">
              <input
                type="range"
                min={75}
                max={135}
                step={5}
                value={Math.round(config.voiceSpeed * 100)}
                onChange={(e) => setConfig({ ...config, voiceSpeed: Number(e.target.value) / 100 })}
                className="flex-1 accent-[#2563eb]"
              />
              <span className="font-semibold text-[#2563eb] w-12 text-right">
                {config.voiceSpeed.toFixed(2)}x
              </span>
            </div>
          </label>
        </div>

        <label className="flex items-center gap-2 text-xs text-[#374151] cursor-pointer">
          <input
            type="checkbox"
            checked={config.autoDetectSourceLanguage}
            onChange={(e) => setConfig({ ...config, autoDetectSourceLanguage: e.target.checked })}
            className="accent-[#2563eb]"
          />
          <span>Auto-detect spoken language per segment (when multilingual model is selected)</span>
        </label>
      </div>

      {/* Speech Recognition Engine & Independent Model Manager */}
      <div className="border border-[#e5e7eb] rounded-2xl p-5 bg-white shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-[#2563eb]" />
            <h4 className="text-sm font-bold text-[#111827]">Speech Recognition (Interpreter Only)</h4>
          </div>
          {selectedModelMeta && !selectedModelMeta.installed && (
            <button
              type="button"
              onClick={handleDownloadModel}
              disabled={isDownloadingModel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#eff6ff] border border-[#bfdbfe] text-xs font-semibold text-[#1d4ed8] disabled:opacity-50 cursor-pointer"
            >
              {isDownloadingModel ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>Download Model</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <label className="space-y-1">
            <span className="block font-semibold text-[#374151]">Transcription Engine</span>
            <select
              value={config.transcriptionEngine}
              onChange={(e) => {
                const eng = e.target.value;
                setConfig({
                  ...config,
                  transcriptionEngine: eng,
                  transcriptionModelId: eng === 'parakeet' ? 'parakeet-tdt-0.6b-v3-int8' : 'small',
                });
              }}
              className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-sm focus:outline-none focus:border-[#2563eb]"
            >
              <option value="whisper">Whisper (Multilingual)</option>
              <option value="parakeet">Parakeet (Fast EU)</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="block font-semibold text-[#374151]">Transcription Model</span>
            <select
              value={config.transcriptionModelId}
              onChange={(e) => setConfig({ ...config, transcriptionModelId: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-sm focus:outline-none focus:border-[#2563eb]"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.installed ? 'Installed' : 'Not Downloaded'})
                </option>
              ))}
            </select>
          </label>
        </div>

        {compatibility && !compatibility.compatible && (
          <div className="p-3 rounded-xl bg-[#fef2f2] border border-[#fecaca] text-xs text-[#991b1b]">
            {compatibility.reason}{' '}
            {compatibility.compatibleInstalled[0]
              ? `Try ${compatibility.compatibleInstalled[0].name}.`
              : compatibility.compatibleDownloadable[0]
              ? `Try downloading ${compatibility.compatibleDownloadable[0].name}.`
              : ''}
          </div>
        )}
      </div>

      {/* Audio Devices, Incoming Mix & Translation Provider */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="border border-[#e5e7eb] rounded-2xl p-5 bg-white shadow-xs space-y-3">
          <div className="flex items-center gap-2">
            <Headphones className="w-4 h-4 text-[#2563eb]" />
            <h4 className="text-sm font-bold text-[#111827]">Audio Routing &amp; Mix</h4>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-[#374151]">Physical Microphone</span>
            <select
              value={config.micDeviceId || ''}
              onChange={(e) => setConfig({ ...config, micDeviceId: e.target.value || null })}
              className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-xs focus:outline-none focus:border-[#2563eb]"
            >
              <option value="">Default Microphone</option>
              {inputDevices.map((dev) => (
                <option key={dev} value={dev}>
                  {dev}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-[#374151]">Playback Device</span>
            <select
              value={config.outputDeviceId || ''}
              onChange={(e) => setConfig({ ...config, outputDeviceId: e.target.value || null })}
              className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-xs focus:outline-none focus:border-[#2563eb]"
            >
              <option value="">Default Headphones / Speakers</option>
              {outputDevices.map((dev) => (
                <option key={dev} value={dev}>
                  {dev}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1 text-xs">
            <div className="flex justify-between text-[#374151]">
              <span>Original Participant Audio Gain</span>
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

          <label className="block space-y-1 text-xs">
            <div className="flex justify-between text-[#374151]">
              <span>Translated Audio Gain</span>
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
        </div>

        <div className="border border-[#e5e7eb] rounded-2xl p-5 bg-white shadow-xs space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h4 className="text-sm font-bold text-[#111827]">Translation &amp; Voice Synthesis</h4>
            <button
              type="button"
              onClick={onOpenAiModelSettings}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563eb] hover:underline cursor-pointer"
            >
              <span>Manage API Keys in Settings &rarr; AI Model</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-[#374151]">Processing Mode</span>
            <select
              value={config.processingMode}
              onChange={(e) => {
                const mode = e.target.value as ProcessingMode;
                setConfig({
                  ...config,
                  processingMode: mode,
                  translationProvider:
                    mode === 'local' && CLOUD_PROVIDERS.includes(config.translationProvider)
                      ? 'builtin-ai'
                      : config.translationProvider,
                  ttsProvider: mode === 'local' ? 'native' : config.ttsProvider,
                });
              }}
              className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-xs focus:outline-none focus:border-[#2563eb]"
            >
              <option value="local">Local-Only (100% On-Device)</option>
              <option value="hybrid">Hybrid (Local STT + Cloud Translation)</option>
              <option value="cloud">Cloud-Allowed</option>
            </select>
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-[#374151]">Translation Provider</span>
            <select
              value={config.translationProvider}
              onChange={(e) => setConfig({ ...config, translationProvider: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-xs focus:outline-none focus:border-[#2563eb]"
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
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-[#374151]">
              Voice ({config.myLanguage.toUpperCase()})
            </span>
            <select
              value={config.incomingVoice || ''}
              onChange={(e) => setConfig({ ...config, incomingVoice: e.target.value || null })}
              className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-xs focus:outline-none focus:border-[#2563eb]"
            >
              <option value="">System Default Voice</option>
              {incomingVoices.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>

          {needsCloudConsent && (
            <label className="flex items-start gap-2 p-2.5 rounded-xl bg-[#eff6ff] border border-[#bfdbfe] text-[11px] text-[#1e3a8a] cursor-pointer">
              <input
                type="checkbox"
                checked={config.cloudConsentAccepted}
                onChange={(e) => setConfig({ ...config, cloudConsentAccepted: e.target.checked })}
                className="mt-0.5 accent-[#2563eb]"
              />
              <span>Authorize sending participant speech segments to configured cloud provider.</span>
            </label>
          )}
        </div>
      </div>

      {/* Audio Safety & Diagnostics */}
      <div className="border border-[#e5e7eb] rounded-2xl p-5 bg-white shadow-xs space-y-3 text-xs text-[#374151]">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#2563eb]" />
            <h4 className="text-sm font-bold text-[#111827]">Audio Safety, Recording &amp; Diagnostics</h4>
          </div>
          {diagnostics && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6b7280]">
              <Activity className="w-3.5 h-3.5 text-[#2563eb]" />
              <span>
                State: {diagnostics.state} · Queue: {diagnostics.ttsQueueDepth} · Deduped: {diagnostics.duplicateEventsPrevented} · Last Trans: {diagnostics.lastTranslationLatencyMs}ms
              </span>
            </span>
          )}
        </div>

        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={config.echoCancellation}
            onChange={(e) => setConfig({ ...config, echoCancellation: e.target.checked })}
            className="accent-[#2563eb]"
          />
          <span>Acoustic Echo Cancellation (feeds playback mix reference into microphone AEC)</span>
        </label>

        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={config.audioDucking}
            onChange={(e) => setConfig({ ...config, audioDucking: e.target.checked })}
            className="accent-[#2563eb]"
          />
          <span>Duck original participant audio while translated TTS plays</span>
        </label>

        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={config.saveOriginalAudio}
            onChange={(e) => setConfig({ ...config, saveOriginalAudio: e.target.checked })}
            className="accent-[#2563eb]"
          />
          <span>Preserve full-volume original audio &amp; generate MOM summary in My Language</span>
        </label>
      </div>

      {/* Live Validation Summary */}
      {validation && (
        <div className="space-y-1.5 text-xs">
          {validation.errors.map((err, i) => (
            <div key={i} className="flex items-start gap-2 p-3 rounded-xl bg-[#fef2f2] border border-[#fecaca] text-[#991b1b]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{err}</span>
            </div>
          ))}
          {validation.warnings.map((w, i) => (
            <div key={i} className="flex items-start gap-2 p-3 rounded-xl bg-[#fffbeb] border border-[#fde68a] text-[#92400e]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{w}</span>
            </div>
          ))}
          {validation.valid && validation.warnings.length === 0 && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-[#ecfdf5] border border-[#a7f3d0] text-[#065f46]">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>STT ({validation.sttEngine}), language compatibility, and audio routing verified.</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
