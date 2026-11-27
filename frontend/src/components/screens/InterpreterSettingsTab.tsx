import React, { useEffect, useState } from 'react';
import {
  Languages,
  Headphones,
  ShieldCheck,
  Save,
  RotateCw,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ExternalLink,
  Activity,
  Volume2,
  Mic,
  Play,
} from 'lucide-react';
import {
  AudioDeviceTestResult,
  DEFAULT_INTERPRETER_CONFIG,
  FIXED_SPEECH_RECOGNITION_LABEL,
  INTERPRETER_BETA_NOTICES,
  InterpreterConfig,
  InterpreterDefaultAiStatus,
  InterpreterDiagnostics,
  LanguageCapability,
  TranslationDirection,
  ValidationCheckResult,
  VirtualMicInfo,
  VirtualMicTestResult,
} from '../../types/interpreter';
import { interpreterService, sanitizePersistedConfig } from '../../services/interpreter';
import { useMeeting } from '../../context/MeetingContext';

interface InterpreterSettingsTabProps {
  onOpenAiModelSettings?: () => void;
}

export const InterpreterSettingsTab: React.FC<InterpreterSettingsTabProps> = () => {
  const { showToast } = useMeeting();
  const [config, setConfig] = useState<InterpreterConfig>(DEFAULT_INTERPRETER_CONFIG);
  const [languages, setLanguages] = useState<LanguageCapability[]>([]);
  const [defaultAi, setDefaultAi] = useState<InterpreterDefaultAiStatus | null>(null);
  const [inputDevices, setInputDevices] = useState<string[]>([]);
  const [outputDevices, setOutputDevices] = useState<string[]>([]);
  const [virtualMicInfo, setVirtualMicInfo] = useState<VirtualMicInfo | null>(null);
  const [incomingVoices, setIncomingVoices] = useState<string[]>([]);
  const [outgoingVoices, setOutgoingVoices] = useState<string[]>([]);
  const [validation, setValidation] = useState<ValidationCheckResult | null>(null);
  const [diagnostics, setDiagnostics] = useState<InterpreterDiagnostics | null>(null);
  const [testResult, setTestResult] = useState<AudioDeviceTestResult | VirtualMicTestResult | null>(null);
  const [activeTest, setActiveTest] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const loadAll = async () => {
    setIsLoading(true);
    try {
      const [saved, langs, ai, ins, outs, vmic, diag] = await Promise.all([
        interpreterService.getSettings(),
        interpreterService.getSupportedLanguages(),
        interpreterService.getDefaultAiStatus(),
        interpreterService.listInputDevices(),
        interpreterService.listOutputDevices(),
        interpreterService.detectVirtualMics(),
        interpreterService.getDiagnostics(),
      ]);
      const validCodes = new Set(langs.map((l) => l.code));
      const safeMy = validCodes.has(saved.myLanguage) ? saved.myLanguage : 'en';
      const safePart =
        validCodes.has(saved.participantLanguage) && saved.participantLanguage !== safeMy
          ? saved.participantLanguage
          : safeMy === 'es'
          ? 'en'
          : 'es';

      setConfig({
        ...DEFAULT_INTERPRETER_CONFIG,
        ...sanitizePersistedConfig(saved),
        meetingName: '',
        myLanguage: safeMy,
        participantLanguage: safePart,
      });
      setLanguages(langs);
      setDefaultAi(ai);
      setInputDevices(ins);
      setOutputDevices(outs);
      setVirtualMicInfo(vmic);
      setDiagnostics(diag);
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
      await interpreterService.saveSettings(sanitizePersistedConfig(config));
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
    });
    setTestResult(null);
    showToast('Reset', 'Restored AI Interpreter defaults (20% / 100% / 1.0x).', 'info');
  };

  const runTest = async (label: string, fn: () => Promise<AudioDeviceTestResult | VirtualMicTestResult>) => {
    setActiveTest(label);
    setTestResult(null);
    try {
      const res = await fn();
      setTestResult(res);
    } catch (e: any) {
      setTestResult({
        ok: false,
        deviceName: null,
        durationMs: 0,
        peakRms: 0,
        message: e?.message || String(e),
      });
    } finally {
      setActiveTest(null);
    }
  };

  const myLangCap = languages.find((l) => l.code === config.myLanguage);
  const participantLangCap = languages.find((l) => l.code === config.participantLanguage);
  const selectedVoiceDisplay =
    config.incomingVoice || incomingVoices[0] || defaultAi?.localTtsSummary || 'System Voice';
  const defaultAiDisplay = defaultAi
    ? `${defaultAi.providerName} (${defaultAi.modelDisplayName})`
    : 'Default AI';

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
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <Languages className="w-4 h-4 text-[#2563eb]" />
            <h4 className="text-sm font-bold text-[#111827]">AI Interpreter (Beta)</h4>
            <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-white text-[#2563eb] border border-[#bfdbfe]">
              BETA
            </span>
          </div>
          <p className="text-xs text-[#374151]">
            Configure default languages, direction, local voices, mix gains, audio devices, and diagnostics.
          </p>
          <p className="text-[11px] font-medium text-[#1e3a8a]" data-testid="interpreter-engines-line">
            Engines &mdash; Speech recognition: {FIXED_SPEECH_RECOGNITION_LABEL} &middot; Translation: {defaultAiDisplay} &middot; Voice: {selectedVoiceDisplay}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#d6dbe2] bg-white text-xs font-semibold text-[#374151] hover:bg-[#f3f4f6] cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#2563eb] to-[#1d4ed8] text-white text-xs font-bold shadow-xs hover:opacity-95 disabled:opacity-50 cursor-pointer"
          >
            {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>Save Defaults</span>
          </button>
        </div>
      </div>

      {/* Languages & Translation Direction */}
      <div className="border border-[#e5e7eb] rounded-2xl p-5 bg-white shadow-xs space-y-4">
        <h4 className="text-sm font-bold text-[#111827]">Languages &amp; Translation Direction</h4>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <label className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#374151]">My Language</span>
              {myLangCap && !myLangCap.ttsLocalAvailable && (
                <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-[#fffbeb] text-[#92400e] border border-[#fde68a]">
                  Subtitles only
                </span>
              )}
            </div>
            <select
              value={config.myLanguage}
              onChange={(e) => setConfig({ ...config, myLanguage: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-sm focus:outline-none focus:border-[#2563eb]"
            >
              {languages.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name} ({l.nativeName}){!l.ttsLocalAvailable ? ' — Subtitles only' : ''}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#374151]">Participant Language</span>
              {participantLangCap && !participantLangCap.ttsLocalAvailable && (
                <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-[#fffbeb] text-[#92400e] border border-[#fde68a]">
                  Subtitles only
                </span>
              )}
            </div>
            <select
              value={config.participantLanguage}
              onChange={(e) => setConfig({ ...config, participantLanguage: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-sm focus:outline-none focus:border-[#2563eb]"
            >
              {languages.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name} ({l.nativeName}){!l.ttsLocalAvailable ? ' — Subtitles only' : ''}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="block font-semibold text-[#374151]">Translation Direction</span>
            <select
              value={config.direction}
              onChange={(e) => {
                const dir = e.target.value as TranslationDirection;
                setConfig({
                  ...config,
                  direction: dir,
                  enableIncomingVoice: dir === 'both' || dir === 'incoming',
                  enableOutgoingVoice: dir === 'both' || dir === 'outgoing',
                });
              }}
              className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-sm focus:outline-none focus:border-[#2563eb]"
            >
              <option value="both">Both (Two-Way Voice + Subtitles)</option>
              <option value="incoming">Incoming Only</option>
              <option value="outgoing">Outgoing Only</option>
              <option value="subtitles_only">Subtitles Only</option>
            </select>
          </label>
        </div>

        {(myLangCap?.subtitlesOnlyFallback || participantLangCap?.subtitlesOnlyFallback) && (
          <button
            type="button"
            onClick={() => interpreterService.openVoiceInstallSettings()}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563eb] hover:underline cursor-pointer"
          >
            <span>Missing local voice for a selected language — Install system voice</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        )}

        <p className="text-[11px] text-[#6b7280] leading-relaxed">
          {INTERPRETER_BETA_NOTICES.languagesFooter}
        </p>
      </div>

      {/* Voices & Audio Mix Controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="border border-[#e5e7eb] rounded-2xl p-5 bg-white shadow-xs space-y-3">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-[#2563eb]" />
            <h4 className="text-sm font-bold text-[#111827]">Local Voices, Pitch, Speed &amp; Gains</h4>
          </div>

          {/* Local Voice per Language with Preview */}
          <div className="space-y-2 text-xs">
            <div className="flex items-end gap-2">
              <label className="flex-1 space-y-1">
                <span className="font-semibold text-[#374151]">
                  Incoming Voice ({config.myLanguage.toUpperCase()})
                </span>
                <select
                  value={config.incomingVoice || ''}
                  disabled={Boolean(myLangCap?.subtitlesOnlyFallback)}
                  onChange={(e) => setConfig({ ...config, incomingVoice: e.target.value || null })}
                  className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-xs disabled:bg-[#f9fafb]"
                >
                  <option value="">System Default Local Voice</option>
                  {incomingVoices.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={Boolean(myLangCap?.subtitlesOnlyFallback) || activeTest !== null}
                onClick={() =>
                  runTest('preview-in', () =>
                    interpreterService.testTranslatedAudio({
                      language: config.myLanguage,
                      voice: config.incomingVoice,
                      outputDeviceId: config.outputDeviceId,
                      speed: config.voiceSpeed,
                      pitch: config.voicePitch,
                    })
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8] font-semibold hover:bg-[#dbeafe] disabled:opacity-50 cursor-pointer"
              >
                <Play className="w-3 h-3" />
                <span>Preview</span>
              </button>
            </div>

            <div className="flex items-end gap-2">
              <label className="flex-1 space-y-1">
                <span className="font-semibold text-[#374151]">
                  Outgoing Voice ({config.participantLanguage.toUpperCase()})
                </span>
                <select
                  value={config.outgoingVoice || ''}
                  disabled={Boolean(participantLangCap?.subtitlesOnlyFallback)}
                  onChange={(e) => setConfig({ ...config, outgoingVoice: e.target.value || null })}
                  className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-xs disabled:bg-[#f9fafb]"
                >
                  <option value="">System Default Local Voice</option>
                  {outgoingVoices.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={Boolean(participantLangCap?.subtitlesOnlyFallback) || activeTest !== null}
                onClick={() =>
                  runTest('preview-out', () =>
                    interpreterService.testTranslatedAudio({
                      language: config.participantLanguage,
                      voice: config.outgoingVoice,
                      outputDeviceId: config.outputDeviceId,
                      speed: config.voiceSpeed,
                      pitch: config.voicePitch,
                    })
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8] font-semibold hover:bg-[#dbeafe] disabled:opacity-50 cursor-pointer"
              >
                <Play className="w-3 h-3" />
                <span>Preview</span>
              </button>
            </div>
          </div>

          {/* 4 Gains + Master */}
          <div className="space-y-2 text-xs pt-1">
            {[
              { key: 'incomingOriginalVolume' as const, label: 'Incoming Original Gain', max: 150 },
              { key: 'incomingTranslatedVolume' as const, label: 'Incoming Translated Gain', max: 150 },
              { key: 'outgoingOriginalVolume' as const, label: 'Outgoing Original Gain', max: 150 },
              { key: 'outgoingTranslatedVolume' as const, label: 'Outgoing Translated Gain', max: 150 },
              { key: 'masterVolume' as const, label: 'Master Volume', max: 150 },
            ].map((item) => (
              <label key={item.key} className="block space-y-0.5">
                <div className="flex justify-between text-[#374151]">
                  <span>{item.label}</span>
                  <span className="font-semibold text-[#2563eb]">{Math.round(config[item.key] * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={item.max}
                  value={Math.round(config[item.key] * 100)}
                  onChange={(e) => setConfig({ ...config, [item.key]: Number(e.target.value) / 100 })}
                  className="w-full accent-[#2563eb]"
                />
              </label>
            ))}

            <div className="grid grid-cols-2 gap-3 pt-1">
              <label className="space-y-0.5">
                <div className="flex justify-between text-[#374151]">
                  <span>Pitch</span>
                  <span className="font-semibold text-[#2563eb]">{config.voicePitch.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={200}
                  step={5}
                  value={Math.round(config.voicePitch * 100)}
                  onChange={(e) => setConfig({ ...config, voicePitch: Number(e.target.value) / 100 })}
                  className="w-full accent-[#2563eb]"
                />
              </label>

              <label className="space-y-0.5">
                <div className="flex justify-between text-[#374151]">
                  <span>Speed</span>
                  <span className="font-semibold text-[#2563eb]">{config.voiceSpeed.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={200}
                  step={5}
                  value={Math.round(config.voiceSpeed * 100)}
                  onChange={(e) => setConfig({ ...config, voiceSpeed: Number(e.target.value) / 100 })}
                  className="w-full accent-[#2563eb]"
                />
              </label>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#374151] cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={config.audioDucking}
              onChange={(e) => setConfig({ ...config, audioDucking: e.target.checked })}
              className="accent-[#2563eb]"
            />
            <span>Duck original audio while translated voice plays</span>
          </label>
        </div>

        {/* Device Pickers & Device Tests */}
        <div className="border border-[#e5e7eb] rounded-2xl p-5 bg-white shadow-xs space-y-3">
          <div className="flex items-center gap-2">
            <Headphones className="w-4 h-4 text-[#2563eb]" />
            <h4 className="text-sm font-bold text-[#111827]">Audio Devices &amp; Hardware Tests</h4>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-[#374151]">Microphone</span>
            <select
              value={config.micDeviceId || ''}
              onChange={(e) => setConfig({ ...config, micDeviceId: e.target.value || null })}
              className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-xs"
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
            <span className="font-semibold text-[#374151]">Output Device (Headphones / Speakers)</span>
            <select
              value={config.outputDeviceId || ''}
              onChange={(e) => setConfig({ ...config, outputDeviceId: e.target.value || null })}
              className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-xs"
            >
              <option value="">Default Output Device</option>
              {outputDevices.map((dev) => (
                <option key={dev} value={dev}>
                  {dev}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-[#374151]">Virtual Microphone</span>
            <select
              value={config.virtualMicDeviceId || ''}
              onChange={(e) => setConfig({ ...config, virtualMicDeviceId: e.target.value || null })}
              className="w-full px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-xs"
            >
              <option value="">Auto-detect Virtual Microphone</option>
              {(virtualMicInfo?.detectedDevices || []).map((dev) => (
                <option key={dev} value={dev}>
                  {dev}
                </option>
              ))}
            </select>
          </label>

          {/* 4 Hardware Device Tests */}
          <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
            <button
              type="button"
              disabled={activeTest !== null}
              onClick={() => runTest('mic', () => interpreterService.testMicrophone(config.micDeviceId))}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border border-[#d6dbe2] bg-white font-semibold text-[#374151] hover:bg-[#f3f4f6] disabled:opacity-50 cursor-pointer"
            >
              <Mic className="w-3.5 h-3.5 text-[#2563eb]" />
              <span>{activeTest === 'mic' ? 'Testing Mic…' : 'Test Microphone'}</span>
            </button>

            <button
              type="button"
              disabled={activeTest !== null}
              onClick={() =>
                runTest('speaker', () => interpreterService.testOutputDevice(config.outputDeviceId))
              }
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border border-[#d6dbe2] bg-white font-semibold text-[#374151] hover:bg-[#f3f4f6] disabled:opacity-50 cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5 text-[#2563eb]" />
              <span>{activeTest === 'speaker' ? 'Playing…' : 'Test Speaker'}</span>
            </button>

            <button
              type="button"
              disabled={activeTest !== null}
              onClick={() =>
                runTest('vmic', () =>
                  interpreterService.runVirtualMicTest(
                    config.virtualMicDeviceId,
                    config.participantLanguage,
                    config.outgoingVoice
                  )
                )
              }
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border border-[#d6dbe2] bg-white font-semibold text-[#374151] hover:bg-[#f3f4f6] disabled:opacity-50 cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5 text-[#2563eb]" />
              <span>{activeTest === 'vmic' ? 'Testing…' : 'Test Virtual Mic'}</span>
            </button>

            <button
              type="button"
              disabled={activeTest !== null || Boolean(myLangCap?.subtitlesOnlyFallback)}
              onClick={() =>
                runTest('translated', () =>
                  interpreterService.testTranslatedAudio({
                    language: config.myLanguage,
                    voice: config.incomingVoice,
                    outputDeviceId: config.outputDeviceId,
                    speed: config.voiceSpeed,
                    pitch: config.voicePitch,
                  })
                )
              }
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border border-[#bfdbfe] bg-[#eff6ff] font-semibold text-[#1d4ed8] hover:bg-[#dbeafe] disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{activeTest === 'translated' ? 'Synthesizing…' : 'Test Translated Audio'}</span>
            </button>
          </div>

          {testResult && (
            <div
              className={`p-2.5 rounded-xl border text-xs ${
                testResult.ok
                  ? 'bg-[#ecfdf5] border-[#a7f3d0] text-[#065f46]'
                  : 'bg-[#fffbeb] border-[#fde68a] text-[#92400e]'
              }`}
            >
              {testResult.message}
            </div>
          )}
        </div>
      </div>

      {/* Storage Toggles & Latency Diagnostics */}
      <div className="border border-[#e5e7eb] rounded-2xl p-5 bg-white shadow-xs space-y-3 text-xs text-[#374151]">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#2563eb]" />
            <h4 className="text-sm font-bold text-[#111827]">Storage, Echo Protection &amp; Latency Diagnostics</h4>
          </div>
          {diagnostics && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#6b7280]">
              <Activity className="w-3.5 h-3.5 text-[#2563eb]" />
              <span>
                State: {diagnostics.state} · Target: about 2 to 5 s · P50: {diagnostics.p50E2eLatencyMs}ms · P95: {diagnostics.p95E2eLatencyMs}ms · P99: {diagnostics.p99E2eLatencyMs}ms · Echo Suppressed: {diagnostics.echoSuppressed}
              </span>
            </span>
          )}
        </div>

        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={config.saveOriginalAudio}
            onChange={(e) => setConfig({ ...config, saveOriginalAudio: e.target.checked })}
            className="accent-[#2563eb]"
          />
          <span>Save original audio</span>
        </label>

        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={config.saveTranslatedAudio}
            onChange={(e) => setConfig({ ...config, saveTranslatedAudio: e.target.checked })}
            className="accent-[#2563eb]"
          />
          <span>Save translated audio</span>
        </label>

        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={config.echoCancellation}
            onChange={(e) => setConfig({ ...config, echoCancellation: e.target.checked })}
            className="accent-[#2563eb]"
          />
          <span>Enable echo protection (NLMS playback reference + synthetic audio guard)</span>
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
              <span>Parakeet TDT 0.6B v3, selected languages, and local audio routing ready.</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
