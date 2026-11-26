import React, { useEffect, useState } from 'react';
import {
  Languages,
  Headphones,
  Mic,
  Cpu,
  ShieldCheck,
  RefreshCw,
  Save,
  RotateCw,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ExternalLink,
} from 'lucide-react';
import {
  DEFAULT_INTERPRETER_CONFIG,
  InterpreterConfig,
  LanguageCapability,
  ProcessingMode,
  TranslationDirection,
  ValidationCheckResult,
  VirtualMicInfo,
  VirtualMicTestResult,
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
  const [outputDevices, setOutputDevices] = useState<string[]>([]);
  const [virtualMicInfo, setVirtualMicInfo] = useState<VirtualMicInfo | null>(null);
  const [incomingVoices, setIncomingVoices] = useState<string[]>([]);
  const [outgoingVoices, setOutgoingVoices] = useState<string[]>([]);
  const [validation, setValidation] = useState<ValidationCheckResult | null>(null);
  const [vmicTestResult, setVmicTestResult] = useState<VirtualMicTestResult | null>(null);
  const [isTestingVmic, setIsTestingVmic] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const loadAll = async () => {
    setIsLoading(true);
    try {
      const [saved, langs, outs, vmic] = await Promise.all([
        interpreterService.getSettings(),
        interpreterService.getSupportedLanguages(),
        interpreterService.listOutputDevices(),
        interpreterService.detectVirtualMics(),
      ]);
      setConfig({
        ...DEFAULT_INTERPRETER_CONFIG,
        ...saved,
        meetingName: '',
      });
      setLanguages(langs);
      setOutputDevices(outs);
      setVirtualMicInfo(vmic);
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
      const [inV, outV, val] = await Promise.all([
        interpreterService.listTtsVoices(config.myLanguage),
        interpreterService.listTtsVoices(config.participantLanguage),
        interpreterService.validateConfig(config),
      ]);
      if (!cancelled) {
        setIncomingVoices(inV);
        setOutgoingVoices(outV);
        setValidation(val);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [config]);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await interpreterService.saveSettings(config);
      showToast('Saved', 'AI Interpreter defaults updated.', 'success');
    } catch (e: any) {
      showToast('Validation Error', e?.message || String(e), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = async () => {
    const defaults = await interpreterService.resetSettings();
    setConfig({ ...DEFAULT_INTERPRETER_CONFIG, ...defaults, meetingName: '' });
    setVmicTestResult(null);
    showToast('Reset', 'Restored AI Interpreter defaults (20% / 100% / 1.0x).', 'info');
  };

  const handleTestVirtualMic = async () => {
    setIsTestingVmic(true);
    setVmicTestResult(null);
    try {
      const res = await interpreterService.runVirtualMicTest(
        config.virtualMicDeviceId,
        config.participantLanguage,
        config.outgoingVoice
      );
      setVmicTestResult(res);
    } finally {
      setIsTestingVmic(false);
    }
  };

  const needsCloudConsent =
    config.processingMode !== 'local' &&
    (CLOUD_PROVIDERS.includes(config.translationProvider.toLowerCase()) ||
      config.ttsProvider === 'openai-tts');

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
            Configure default languages, voice routing, 20%/100% audio mix gains, and translation privacy. Normal Start Recording remains unaffected.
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

      {/* Card 1: Languages & Mode */}
      <div className="border border-[#e5e7eb] rounded-2xl p-5 bg-white shadow-xs space-y-4">
        <h4 className="text-sm font-bold text-[#111827]">Languages &amp; Default Mode</h4>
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
            <span className="block font-semibold text-[#374151]">Default Direction</span>
            <select
              value={config.direction}
              onChange={(e) => {
                const dir = e.target.value as TranslationDirection;
                setConfig({
                  ...config,
                  direction: dir,
                  enableIncomingVoice: dir === 'incoming' || dir === 'both',
                  enableOutgoingVoice: dir === 'outgoing' || dir === 'both',
                });
              }}
              className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-sm focus:outline-none focus:border-[#2563eb]"
            >
              <option value="both">Bidirectional Voice (Incoming + Outgoing)</option>
              <option value="incoming">Incoming Voice + Subtitles (Headphones)</option>
              <option value="outgoing">Outgoing Voice + Subtitles (Virtual Mic)</option>
              <option value="subtitles_only">Subtitles Only</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="block font-semibold text-[#374151]">Speech Cadence (Speed)</span>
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
          <span>Auto-detect spoken language per segment (recommended for code-switching meetings)</span>
        </label>
      </div>

      {/* Card 2: Translation Provider & Privacy Mode */}
      <div className="border border-[#e5e7eb] rounded-2xl p-5 bg-white shadow-xs space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-[#2563eb]" />
            <h4 className="text-sm font-bold text-[#111827]">Translation Engine &amp; Privacy Mode</h4>
          </div>
          <button
            type="button"
            onClick={onOpenAiModelSettings}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563eb] hover:underline cursor-pointer"
          >
            <span>Manage API Keys in Settings &rarr; AI Model</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <label className="space-y-1">
            <span className="block font-semibold text-[#374151]">Processing Mode</span>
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
              className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-sm focus:outline-none focus:border-[#2563eb]"
            >
              <option value="local">Local-Only (100% On-Device)</option>
              <option value="hybrid">Hybrid (Local STT + Cloud Translation)</option>
              <option value="cloud">Cloud-Allowed</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="block font-semibold text-[#374151]">Translation Provider</span>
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
          </label>
        </div>

        {needsCloudConsent && (
          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#eff6ff] border border-[#bfdbfe] text-xs text-[#1e3a8a] cursor-pointer">
            <input
              type="checkbox"
              checked={config.cloudConsentAccepted}
              onChange={(e) => setConfig({ ...config, cloudConsentAccepted: e.target.checked })}
              className="mt-0.5 accent-[#2563eb]"
            />
            <span>
              <strong>Cloud Consent Required:</strong> Authorize sending transcribed speech segments using credentials saved in AI Model settings. Local-Only mode never transmits data externally.
            </span>
          </label>
        )}
      </div>

      {/* Card 3: Audio Devices & Gains */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Incoming Headphones */}
        <div className="border border-[#e5e7eb] rounded-2xl p-5 bg-white shadow-xs space-y-3">
          <div className="flex items-center gap-2">
            <Headphones className="w-4 h-4 text-[#2563eb]" />
            <h4 className="text-sm font-bold text-[#111827]">Incoming Audio (Headphones)</h4>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-[#374151]">Output Device</span>
            <select
              value={config.outputDeviceId || ''}
              onChange={(e) => setConfig({ ...config, outputDeviceId: e.target.value || null })}
              className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-xs focus:outline-none focus:border-[#2563eb]"
            >
              <option value="">Default Headphones / Output</option>
              {outputDevices.map((dev) => (
                <option key={dev} value={dev}>
                  {dev}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-[#374151]">Incoming Voice ({config.myLanguage.toUpperCase()})</span>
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

          <label className="block space-y-1 text-xs">
            <div className="flex justify-between text-[#374151]">
              <span>Incoming Original Gain</span>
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
              <span>Incoming Translated Gain</span>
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

        {/* Outgoing Virtual Mic */}
        <div className="border border-[#e5e7eb] rounded-2xl p-5 bg-white shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Mic className="w-4 h-4 text-[#2563eb]" />
              <h4 className="text-sm font-bold text-[#111827]">Outgoing Audio (Virtual Mic)</h4>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={async () => setVirtualMicInfo(await interpreterService.detectVirtualMics())}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#d6dbe2] bg-white text-[11px] font-medium text-[#374151] hover:bg-[#f3f4f6] cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Scan</span>
              </button>
              <button
                type="button"
                onClick={handleTestVirtualMic}
                disabled={isTestingVmic || !(virtualMicInfo?.detectedDevices.length)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#eff6ff] border border-[#bfdbfe] text-[11px] font-semibold text-[#1d4ed8] disabled:opacity-50 cursor-pointer"
              >
                {isTestingVmic && <Loader2 className="w-3 h-3 animate-spin" />}
                <span>Test</span>
              </button>
            </div>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-[#374151]">Virtual Microphone Device</span>
            <select
              value={config.virtualMicDeviceId || ''}
              onChange={(e) => setConfig({ ...config, virtualMicDeviceId: e.target.value || null })}
              className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-xs focus:outline-none focus:border-[#2563eb]"
            >
              {!(virtualMicInfo?.detectedDevices.length) ? (
                <option value="">No virtual microphone driver detected</option>
              ) : (
                virtualMicInfo.detectedDevices.map((dev) => (
                  <option key={dev} value={dev}>
                    {dev}
                  </option>
                ))
              )}
            </select>
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-[#374151]">
              Outgoing Voice ({config.participantLanguage.toUpperCase()})
            </span>
            <select
              value={config.outgoingVoice || ''}
              onChange={(e) => setConfig({ ...config, outgoingVoice: e.target.value || null })}
              className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-xs focus:outline-none focus:border-[#2563eb]"
            >
              <option value="">System Default Voice</option>
              {outgoingVoices.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>

          {vmicTestResult && (
            <div
              className={`text-[11px] p-2 rounded-lg border ${
                vmicTestResult.ok
                  ? 'bg-[#ecfdf5] border-[#a7f3d0] text-[#065f46]'
                  : 'bg-[#fef2f2] border-[#fecaca] text-[#991b1b]'
              }`}
            >
              {vmicTestResult.message}
            </div>
          )}

          <label className="block space-y-1 text-xs">
            <div className="flex justify-between text-[#374151]">
              <span>Outgoing Original Mic Gain</span>
              <span className="font-semibold text-[#2563eb]">
                {Math.round(config.outgoingOriginalVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(config.outgoingOriginalVolume * 100)}
              onChange={(e) =>
                setConfig({ ...config, outgoingOriginalVolume: Number(e.target.value) / 100 })
              }
              className="w-full accent-[#2563eb]"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <div className="flex justify-between text-[#374151]">
              <span>Outgoing Translated Gain</span>
              <span className="font-semibold text-[#2563eb]">
                {Math.round(config.outgoingTranslatedVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={150}
              value={Math.round(config.outgoingTranslatedVolume * 100)}
              onChange={(e) =>
                setConfig({ ...config, outgoingTranslatedVolume: Number(e.target.value) / 100 })
              }
              className="w-full accent-[#2563eb]"
            />
          </label>
        </div>
      </div>

      {/* Card 4: Audio Safety & Storage */}
      <div className="border border-[#e5e7eb] rounded-2xl p-5 bg-white shadow-xs space-y-2.5 text-xs text-[#374151]">
        <div className="flex items-center gap-2 mb-1">
          <ShieldCheck className="w-4 h-4 text-[#2563eb]" />
          <h4 className="text-sm font-bold text-[#111827]">Audio Safety, Recording &amp; Feedback Guard</h4>
        </div>

        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={config.audioDucking}
            onChange={(e) => setConfig({ ...config, audioDucking: e.target.checked })}
            className="accent-[#2563eb]"
          />
          <span>Duck original audio during translated voice playback</span>
        </label>

        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={config.echoCancellation}
            onChange={(e) => setConfig({ ...config, echoCancellation: e.target.checked })}
            className="accent-[#2563eb]"
          />
          <span>Block acoustic echo leakage from incoming TTS re-entering your mic</span>
        </label>

        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={config.saveOriginalAudio}
            onChange={(e) => setConfig({ ...config, saveOriginalAudio: e.target.checked })}
            className="accent-[#2563eb]"
          />
          <span>Save full-volume original meeting audio &amp; generate bilingual transcript summary</span>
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
              <span>STT ({validation.sttEngine}), translation, and audio routing verified.</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
