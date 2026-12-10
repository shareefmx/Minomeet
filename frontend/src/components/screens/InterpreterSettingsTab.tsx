// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { getErrorMessage, isAbortError } from '@/utils/errors';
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
  coerceSelectableDirection,
  DEFAULT_INTERPRETER_CONFIG,
  FIXED_SPEECH_RECOGNITION_LABEL,
  INTERPRETER_BETA_NOTICES,
  InterpreterConfig,
  InterpreterDefaultAiStatus,
  InterpreterDiagnostics,
  LanguageCapability,
  ValidationCheckResult,
} from '../../types/interpreter';
import { interpreterService, sanitizePersistedConfig } from '../../services/interpreter';
import { useMeeting } from '../../context/MeetingContext';
import { ModePortalDropdown } from '../interpreter/ModePortalDropdown';
import { AudioLevelsCard } from '../interpreter/AudioLevelsCard';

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
  const [incomingVoices, setIncomingVoices] = useState<string[]>([]);
  const [originalMuted, setOriginalMuted] = useState(false);
  const [translatedMuted, setTranslatedMuted] = useState(false);
  const [savedOriginalBeforeMute, setSavedOriginalBeforeMute] = useState(0.2);
  const [savedTranslatedBeforeMute, setSavedTranslatedBeforeMute] = useState(1.0);
  const [validation, setValidation] = useState<ValidationCheckResult | null>(null);
  const [diagnostics, setDiagnostics] = useState<InterpreterDiagnostics | null>(null);
  const [testResult, setTestResult] = useState<AudioDeviceTestResult | null>(null);
  const [activeTest, setActiveTest] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const loadAll = async () => {
    setIsLoading(true);
    try {
      const [saved, langs, ai, ins, outs, diag] = await Promise.all([
        interpreterService.getSettings(),
        interpreterService.getSupportedLanguages(),
        interpreterService.getDefaultAiStatus(),
        interpreterService.listInputDevices(),
        interpreterService.listOutputDevices(),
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

      const nextCfg: InterpreterConfig = {
        ...DEFAULT_INTERPRETER_CONFIG,
        ...sanitizePersistedConfig(saved),
        meetingName: '',
        myLanguage: safeMy,
        participantLanguage: safePart,
      };
      setConfig(nextCfg);
      setOriginalMuted(false);
      setTranslatedMuted(false);
      setSavedOriginalBeforeMute(nextCfg.incomingOriginalVolume > 0 ? nextCfg.incomingOriginalVolume : 0.2);
      setSavedTranslatedBeforeMute(nextCfg.incomingTranslatedVolume > 0 ? nextCfg.incomingTranslatedVolume : 1.0);
      setLanguages(langs);
      setDefaultAi(ai);
      setInputDevices(ins);
      setOutputDevices(outs);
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
      const [inV, val] = await Promise.all([
        interpreterService.listTtsVoices(config.myLanguage),
        interpreterService.validateConfig(config),
      ]);
      if (!cancelled) {
        setIncomingVoices(inV);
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
    } catch (e: unknown) {
      showToast('Validation Error', getErrorMessage(e) || String(e), 'error');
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

  const runTest = async (label: string, fn: () => Promise<AudioDeviceTestResult>) => {
    setActiveTest(label);
    setTestResult(null);
    try {
      const res = await fn();
      setTestResult(res);
    } catch (e: unknown) {
      setTestResult({
        ok: false,
        deviceName: null,
        durationMs: 0,
        peakRms: 0,
        message: getErrorMessage(e) || String(e),
      });
    } finally {
      setActiveTest(null);
    }
  };

  const activeMode = coerceSelectableDirection(config.direction);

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

          <div className="space-y-1">
            <span className="block font-semibold text-[#374151]">Mode</span>
            <ModePortalDropdown
              value={activeMode}
              ariaLabel="Translation Direction"
              onChange={(dir) => {
                setConfig({
                  ...config,
                  direction: dir,
                  enableIncomingVoice: dir === 'incoming',
                  enableOutgoingVoice: false,
                });
              }}
            />
          </div>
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

      {/* Voices & Audio Levels */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="border border-[#e5e7eb] rounded-2xl p-5 bg-white shadow-xs space-y-3">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-[#2563eb]" />
            <h4 className="text-sm font-bold text-[#111827]">Audio Levels &amp; Local Voice</h4>
          </div>

          <AudioLevelsCard
            direction={activeMode}
            originalLevel={config.incomingOriginalVolume}
            translatedLevel={config.incomingTranslatedVolume}
            originalMuted={originalMuted}
            translatedMuted={translatedMuted}
            controlledRoutingReady={Boolean(validation?.controlledRoutingReady)}
            previewDisabled={Boolean(myLangCap?.subtitlesOnlyFallback) || activeTest !== null}
            isPreviewing={activeTest === 'preview-in'}
            onPreviewTranslated={() =>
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
            onChangeOriginalLevel={(next) => {
              setOriginalMuted(false);
              if (next > 0) setSavedOriginalBeforeMute(next);
              setConfig({ ...config, incomingOriginalVolume: next });
            }}
            onChangeTranslatedLevel={(next) => {
              setTranslatedMuted(false);
              if (next > 0) setSavedTranslatedBeforeMute(next);
              setConfig({ ...config, incomingTranslatedVolume: next });
            }}
            onToggleOriginalMute={() => {
              const nextMuted = !originalMuted;
              setOriginalMuted(nextMuted);
              setConfig({
                ...config,
                incomingOriginalVolume: nextMuted ? 0 : savedOriginalBeforeMute || 0.2,
              });
            }}
            onToggleTranslatedMute={() => {
              const nextMuted = !translatedMuted;
              setTranslatedMuted(nextMuted);
              setConfig({
                ...config,
                incomingTranslatedVolume: nextMuted ? 0 : savedTranslatedBeforeMute || 1.0,
              });
            }}
          />

          {/* Local Voice Selector + Pitch / Speed */}
          <div className="space-y-2 text-xs pt-1">
            <label className="block space-y-1">
              <span className="font-semibold text-[#374151]">
                Incoming Voice ({config.myLanguage.toUpperCase()})
              </span>
              <select
                value={config.incomingVoice || ''}
                disabled={Boolean(myLangCap?.subtitlesOnlyFallback) || activeMode === 'subtitles_only'}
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

          {/* Hardware Device Tests */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-xs">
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
              disabled={activeTest !== null || Boolean(myLangCap?.subtitlesOnlyFallback) || activeMode === 'subtitles_only'}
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
