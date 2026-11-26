import React, { useEffect, useState } from 'react';
import { X, Languages, AlertTriangle, CheckCircle2, ShieldCheck, Loader2, Headphones, Volume2, Mic, RefreshCw } from 'lucide-react';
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

interface InterpreterConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStart: (config: InterpreterConfig) => Promise<void>;
}

const CLOUD_PROVIDERS = ['gemini', 'openai', 'groq', 'anthropic', 'openrouter', 'custom-openai'];

export const InterpreterConfigModal: React.FC<InterpreterConfigModalProps> = ({
  isOpen,
  onClose,
  onStart,
}) => {
  const [config, setConfig] = useState<InterpreterConfig>(DEFAULT_INTERPRETER_CONFIG);
  const [languages, setLanguages] = useState<LanguageCapability[]>([]);
  const [outputDevices, setOutputDevices] = useState<string[]>([]);
  const [virtualMicInfo, setVirtualMicInfo] = useState<VirtualMicInfo | null>(null);
  const [vmicTestResult, setVmicTestResult] = useState<VirtualMicTestResult | null>(null);
  const [isTestingVmic, setIsTestingVmic] = useState(false);
  const [validation, setValidation] = useState<ValidationCheckResult | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const refreshVirtualMics = async () => {
    const info = await interpreterService.detectVirtualMics();
    setVirtualMicInfo(info);
    return info;
  };

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setErrorMsg(null);
    setVmicTestResult(null);
    (async () => {
      const [saved, langs, outs, vmic] = await Promise.all([
        interpreterService.getSettings(),
        interpreterService.getSupportedLanguages(),
        interpreterService.listOutputDevices(),
        interpreterService.detectVirtualMics(),
      ]);
      if (cancelled) return;
      const dir = saved.direction || 'incoming';
      setConfig({
        ...saved,
        meetingName: '',
        direction: dir,
        enableIncomingVoice: dir === 'incoming' || dir === 'both',
        enableOutgoingVoice: dir === 'outgoing' || dir === 'both',
        virtualMicDeviceId: saved.virtualMicDeviceId || vmic.recommendedDevice || null,
      });
      setLanguages(langs);
      setOutputDevices(outs);
      setVirtualMicInfo(vmic);
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setIsValidating(true);
    const timer = setTimeout(async () => {
      try {
        const res = await interpreterService.validateConfig(config);
        if (!cancelled) {
          setValidation(res);
          setIsValidating(false);
        }
      } catch {
        if (!cancelled) setIsValidating(false);
      }
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, config]);

  if (!isOpen) return null;

  const wantsIncomingVoice =
    config.direction === 'incoming' || config.direction === 'both';
  const wantsOutgoingVoice =
    config.direction === 'outgoing' || config.direction === 'both';

  const needsCloudConsent =
    config.processingMode !== 'local' &&
    (CLOUD_PROVIDERS.includes(config.translationProvider.toLowerCase()) ||
      ((wantsIncomingVoice || wantsOutgoingVoice) && config.ttsProvider === 'openai-tts'));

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

  const handleStart = async () => {
    setErrorMsg(null);
    setIsStarting(true);
    try {
      await interpreterService.saveSettings(config);
      await onStart(config);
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
                Real-time bilingual transcription, translation &amp; headphone voice playback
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
            <span>Auto-detect spoken language per segment (prevents mislabeling code-switching)</span>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#374151] mb-1">Interpretation Mode</label>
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
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#374151] mb-1">Headphones / Output Device</label>
              <select
                value={config.outputDeviceId || ''}
                disabled={!wantsIncomingVoice}
                onChange={(e) => setConfig({ ...config, outputDeviceId: e.target.value || null })}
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

          {(wantsIncomingVoice || wantsOutgoingVoice) && (
            <div className="p-3.5 rounded-xl border border-[#e5e7eb] bg-[#f9fafb] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
                  <Headphones className="w-3.5 h-3.5 text-[#2563eb]" />
                  <span>Voice Synthesizer &amp; Incoming / Outgoing Mix</span>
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

              {wantsIncomingVoice && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <label className="space-y-1">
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

                  <label className="space-y-1">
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
              )}

              {wantsOutgoingVoice && (
                <div className="pt-2 border-t border-[#e5e7eb] space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
                      <Mic className="w-3.5 h-3.5 text-[#2563eb]" />
                      <span>Outgoing Virtual Microphone (Meet / Zoom / Teams)</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={refreshVirtualMics}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#d6dbe2] bg-white text-[11px] font-medium text-[#374151] hover:bg-[#f3f4f6] cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Refresh</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleTestVirtualMic}
                        disabled={isTestingVmic || !(virtualMicInfo?.detectedDevices.length)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#eff6ff] border border-[#bfdbfe] text-[11px] font-semibold text-[#1d4ed8] hover:bg-[#dbeafe] disabled:opacity-50 cursor-pointer"
                      >
                        {isTestingVmic && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>Test Virtual Mic</span>
                      </button>
                    </div>
                  </div>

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

                  {virtualMicInfo && virtualMicInfo.detectedDevices.length === 0 && (
                    <div className="p-2.5 rounded-xl bg-[#fffbeb] border border-[#fde68a] text-[11px] text-[#92400e]">
                      <strong>External Virtual Audio Driver Required:</strong> {virtualMicInfo.installGuidance}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <label className="space-y-1">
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

                    <label className="space-y-1">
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
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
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
                    checked={config.audioDucking}
                    onChange={(e) => setConfig({ ...config, audioDucking: e.target.checked })}
                    className="accent-[#2563eb]"
                  />
                  <span>Duck original speech during translated playback</span>
                </label>

                {wantsOutgoingVoice && (
                  <label className="flex items-center gap-2 text-xs text-[#374151] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.echoCancellation}
                      onChange={(e) => setConfig({ ...config, echoCancellation: e.target.checked })}
                      className="accent-[#2563eb]"
                    />
                    <span>Feedback prevention (block speaker-to-mic acoustic echo)</span>
                  </label>
                )}
              </div>

              <div className="flex items-start gap-2 text-[11px] text-[#4b5563]">
                <Volume2 className="w-3.5 h-3.5 text-[#2563eb] shrink-0 mt-0.5" />
                <span>
                  Use headphones so translated incoming voice stays isolated from your mic. Meeting recording captures full un-attenuated original audio.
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
                <strong>Cloud Consent Required:</strong> Authorize sending transcribed speech segments to{' '}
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
                  <span>STT ({validation.sttEngine}) and translation configuration verified.</span>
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
            <span>Notice: Meeting audio is recorded locally and AI translations may contain errors.</span>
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
            disabled={isStarting || (validation !== null && !validation.valid)}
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
