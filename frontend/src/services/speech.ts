// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { getErrorMessage } from '@/utils/errors';
import { TranscriptLine, AudioSourceType } from '../types/meeting';
import { invoke } from '@tauri-apps/api/core';
import { listen, UnlistenFn } from '@tauri-apps/api/event';

export type { AudioSourceType };

export interface CaptureOptions {
  sourceType?: AudioSourceType;
  deviceId?: string;
  systemDeviceId?: string;
  noiseSuppression?: boolean;
  echoCancellation?: boolean;
  autoGainControl?: boolean;
  audioFormat?: string;
  audioBitrate?: string;
  sampleRate?: number;
}

export interface TauriSegmentOpen {
  segment_id: string;
  sequence_id: number;
  revision?: number;
  start_ms: number;
  source?: string;
  speaker_tag?: string;
  display_time?: string;
}

export interface TauriTranscriptUpdate {
  text: string;
  timestamp: string;
  source?: string;
  sequence_id?: number;
  revision?: number;
  chunk_start_time?: number;
  is_partial?: boolean;
  confidence?: number;
  audio_start_time?: number;
  audio_end_time?: number;
  duration?: number;
  segment_id?: string;
  speaker_tag?: string;
  start_ms?: number;
  end_ms?: number;
  close_reason?: string;
  latency_ms?: number;
  replaced?: boolean;
  merged_from_segment_id?: string;
}

interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
}

interface SpeechRecognitionResultLike extends ArrayLike<SpeechRecognitionAlternativeLike> {
  readonly isFinal: boolean;
}

interface SpeechRecognitionResultEventLike {
  readonly resultIndex: number;
  readonly results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  start(): void;
  stop(): void;
}

interface SpeechRecognitionConstructorLike {
  new (): SpeechRecognitionLike;
}

interface SpeechRecognitionWindow extends Window {
  SpeechRecognition?: SpeechRecognitionConstructorLike;
  webkitSpeechRecognition?: SpeechRecognitionConstructorLike;
}

type TauriTranscriptEvent = Pick<TauriTranscriptUpdate, 'text'> & Partial<Omit<TauriTranscriptUpdate, 'text'>>;
type TauriSegmentOpenEvent = Pick<TauriSegmentOpen, 'segment_id'> & Partial<Omit<TauriSegmentOpen, 'segment_id'>>;

interface TauriAudioLevels {
  mic_level?: number;
  system_level?: number;
}

interface RecordingSavedEvent {
  meeting_folder: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOptionalFieldOfType(
  value: Record<string, unknown>,
  key: string,
  type: 'string' | 'number' | 'boolean'
): boolean {
  const field = value[key];
  return field === undefined || field === null || typeof field === type;
}

function isTauriTranscriptEvent(value: unknown): value is TauriTranscriptEvent {
  if (!isRecord(value) || typeof value.text !== 'string') return false;

  const stringFields = ['timestamp', 'source', 'segment_id', 'speaker_tag', 'close_reason', 'merged_from_segment_id'];
  const numberFields = [
    'sequence_id', 'revision', 'chunk_start_time', 'confidence', 'audio_start_time', 'audio_end_time',
    'duration', 'start_ms', 'end_ms', 'latency_ms',
  ];
  const booleanFields = ['is_partial', 'replaced'];

  return stringFields.every(key => isOptionalFieldOfType(value, key, 'string')) &&
    numberFields.every(key => isOptionalFieldOfType(value, key, 'number')) &&
    booleanFields.every(key => isOptionalFieldOfType(value, key, 'boolean'));
}

function isTauriSegmentOpenEvent(value: unknown): value is TauriSegmentOpenEvent {
  return isRecord(value) &&
    typeof value.segment_id === 'string' &&
    value.segment_id.length > 0 &&
    isOptionalFieldOfType(value, 'sequence_id', 'number') &&
    isOptionalFieldOfType(value, 'revision', 'number') &&
    isOptionalFieldOfType(value, 'start_ms', 'number') &&
    isOptionalFieldOfType(value, 'source', 'string') &&
    isOptionalFieldOfType(value, 'speaker_tag', 'string') &&
    isOptionalFieldOfType(value, 'display_time', 'string');
}

function isTauriAudioLevels(value: unknown): value is TauriAudioLevels {
  return isRecord(value) &&
    isOptionalFieldOfType(value, 'mic_level', 'number') &&
    isOptionalFieldOfType(value, 'system_level', 'number');
}

function isRecordingSavedEvent(value: unknown): value is RecordingSavedEvent {
  return isRecord(value) && typeof value.meeting_folder === 'string';
}

function isSpeechRecognitionResultEvent(value: unknown): value is SpeechRecognitionResultEventLike {
  if (!isRecord(value) || typeof value.resultIndex !== 'number' ||
    !Number.isInteger(value.resultIndex) || value.resultIndex < 0) {
    return false;
  }

  const results = value.results;
  if (typeof results !== 'object' || results === null || !('length' in results)) return false;
  const resultCount = Reflect.get(results, 'length') as unknown;
  if (typeof resultCount !== 'number' || !Number.isInteger(resultCount) || resultCount < 0) return false;

  for (let i = 0; i < resultCount; i++) {
    const result: unknown = Reflect.get(results, i);
    if (typeof result !== 'object' || result === null) return false;
    const isFinal: unknown = Reflect.get(result, 'isFinal');
    const alternativeCount: unknown = Reflect.get(result, 'length');
    if (typeof isFinal !== 'boolean' || typeof alternativeCount !== 'number' ||
      !Number.isInteger(alternativeCount) || alternativeCount < 1) {
      return false;
    }

    for (let j = 0; j < alternativeCount; j++) {
      const alternative: unknown = Reflect.get(result, j);
      if (typeof alternative !== 'object' || alternative === null ||
        typeof Reflect.get(alternative, 'transcript') !== 'string') {
        return false;
      }
    }
  }

  return true;
}

function isTauriEnvironment(): boolean {
  return typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
}

function formatAudioTime(seconds?: number): string {
  if (seconds === undefined || isNaN(seconds)) {
    const now = new Date();
    return now.toTimeString().slice(3, 8);
  }
  const m = Math.floor(seconds / 60).toString().padStart(2, '0');
  const s = Math.floor(seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

export class SpeechCaptureService {
  private mediaRecorder: MediaRecorder | null = null;
  private audioStream: MediaStream | null = null;
  private displayStream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private animFrameId: number | null = null;
  private captureSessionId = 0;
  private unlistenTranscript: UnlistenFn | null = null;
  private unlistenSegmentOpen: UnlistenFn | null = null;
  private unlistenSegmentPartial: UnlistenFn | null = null;
  private unlistenSegmentFinal: UnlistenFn | null = null;
  private unlistenLevels: UnlistenFn | null = null;
  private unlistenStopped: UnlistenFn | null = null;
  private activeSourceType: AudioSourceType = 'mixed';
  private hasSystemAudioTrack = false;
  private isPaused = false;
  private isTauri = false;
  private audioChunks: Blob[] = [];
  private recognition: SpeechRecognitionLike | null = null;
  public lastRecordingFolder: string | null = null;

  constructor() {
    this.isTauri = isTauriEnvironment();
    if (this.isTauri) {
      listen('recording-paused', () => { this.isPaused = true; }).catch(() => {});
      listen('recording-resumed', () => { this.isPaused = false; }).catch(() => {});
    }
  }

  public getIsPaused(): boolean {
    return this.isPaused;
  }

  public getIsSimulationActive(): boolean {
    return false;
  }

  public getActiveSourceType(): AudioSourceType {
    return this.activeSourceType;
  }

  public getHasSystemAudio(): boolean {
    return this.hasSystemAudioTrack;
  }

  public async setAudioSource(sourceType: AudioSourceType): Promise<void> {
    this.activeSourceType = sourceType;
    if (this.isTauri) {
      try {
        await invoke('switch_audio_source', { mode: sourceType });
      } catch (err) {
        console.warn('[SpeechService] switch_audio_source warning:', err);
      }
    }
    // WebAudio fallback track routing
    if (this.audioStream) {
      const isMic = sourceType !== 'system';
      this.audioStream.getAudioTracks().forEach(track => {
        track.enabled = isMic;
      });
    }
  }

  private cleanupListeners(): void {
    const fns = [
      this.unlistenLevels,
      this.unlistenTranscript,
      this.unlistenSegmentOpen,
      this.unlistenSegmentPartial,
      this.unlistenSegmentFinal,
    ];
    this.unlistenLevels = null;
    this.unlistenTranscript = null;
    this.unlistenSegmentOpen = null;
    this.unlistenSegmentPartial = null;
    this.unlistenSegmentFinal = null;
    for (const fn of fns) {
      if (!fn) continue;
      try {
        Promise.resolve(fn()).catch(() => {});
      } catch {}
    }
  }

  private cleanupWebAudio(): void {
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {}
      this.recognition = null;
    }
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.stop();
      } catch (e) {}
    }
    this.mediaRecorder = null;

    if (this.audioStream) {
      this.audioStream.getTracks().forEach(t => t.stop());
      this.audioStream = null;
    }
    if (this.displayStream) {
      this.displayStream.getTracks().forEach(t => t.stop());
      this.displayStream = null;
    }
    if (this.audioContext && this.audioContext.state !== 'closed') {
      try {
        this.audioContext.close();
      } catch (e) {}
    }
    this.audioContext = null;
    this.analyser = null;
  }

  /**
   * Starts live audio capture (Native Tauri engine with Parakeet/Whisper STT or WebAudio fallback)
   */
  public async startCapture(
    onTranscriptLine: (
      line: TranscriptLine,
      meta?: { replaced?: boolean; revision?: number; source?: string; mergedFromSegmentId?: string }
    ) => void,
    sourceType: AudioSourceType = 'mixed',
    onVolumeChange?: (volume: number) => void,
    onInterimText?: (
      interim: string,
      meta?: {
        segmentId?: string;
        sequenceId?: number;
        revision?: number;
        source?: string;
        time?: string;
        opened?: boolean;
      }
    ) => void,
    options?: CaptureOptions
  ): Promise<{ success: boolean; hasSystemAudio: boolean }> {
    const sessionId = ++this.captureSessionId;
    this.cleanupWebAudio();
    this.activeSourceType = options?.sourceType || sourceType;
    this.isPaused = false;
    this.audioChunks = [];
    this.hasSystemAudioTrack = true;

    // 1. Desktop Tauri Native Recording Pipeline
    if (this.isTauri) {
      try {
        console.log('[SpeechService] Launching native desktop recording pipeline...');

        this.cleanupListeners();

        const seenEvents = new Set<string>();
        const rememberEvent = (kind: string, segId: string, rev: number | undefined, seq: number, text: string): boolean => {
          const key = `${kind}:${segId}:${rev ?? ''}:${seq}:${text}`;
          if (seenEvents.has(key)) return false;
          if (seenEvents.size > 512) seenEvents.clear();
          seenEvents.add(key);
          return true;
        };

        const dispatchFinal = (update: TauriTranscriptEvent) => {
          if (!update.text || !update.text.trim()) return;
          const seq = update.sequence_id ?? 0;
          const segId = update.segment_id || `seg_${seq || Date.now()}`;
          const cleanText = update.text.trim();
          if (!rememberEvent('final', segId, update.revision, seq, cleanText)) return;
          const startMs =
            typeof update.start_ms === 'number'
              ? update.start_ms
              : Math.round((update.audio_start_time ?? 0) * 1000);
          const endMs =
            typeof update.end_ms === 'number'
              ? update.end_ms
              : Math.round((update.audio_end_time ?? update.audio_start_time ?? 0) * 1000);
          const timeStr = formatAudioTime(startMs / 1000);
          const source = update.source || update.speaker_tag;

          onTranscriptLine(
            {
              id: segId,
              time: timeStr,
              speaker: '',
              text: cleanText,
              sequenceId: seq,
              startMs,
              endMs,
              ...(update.revision !== undefined ? { revision: update.revision } : {}),
              ...(source ? { source } : {}),
            },
            {
              replaced: Boolean(update.replaced),
              ...(update.revision !== undefined ? { revision: update.revision } : {}),
              ...(source ? { source } : {}),
              ...(update.merged_from_segment_id
                ? { mergedFromSegmentId: update.merged_from_segment_id }
                : {}),
            }
          );
          onInterimText?.('');
        };

        const dispatchPartial = (update: TauriTranscriptEvent) => {
          if (!update.text || !update.text.trim()) return;
          const seq = update.sequence_id ?? 0;
          const segId = update.segment_id || `seg_${seq}`;
          const cleanText = update.text.trim();
          if (!rememberEvent('partial', segId, update.revision, seq, cleanText)) return;
          const startMs =
            typeof update.start_ms === 'number'
              ? update.start_ms
              : Math.round((update.audio_start_time ?? 0) * 1000);
          const source = update.source || update.speaker_tag;
          onInterimText?.(cleanText, {
            segmentId: segId,
            sequenceId: seq,
            time: formatAudioTime(startMs / 1000),
            opened: false,
            ...(update.revision !== undefined ? { revision: update.revision } : {}),
            ...(source ? { source } : {}),
          });
        };

        this.unlistenSegmentOpen = await listen<unknown>('segment-open', (event) => {
          const payload = event.payload;
          if (!isTauriSegmentOpenEvent(payload)) return;
          const source = payload.source || payload.speaker_tag;
          onInterimText?.('...', {
            segmentId: payload.segment_id,
            sequenceId: payload.sequence_id,
            time: formatAudioTime((payload.start_ms ?? 0) / 1000),
            opened: true,
            ...(payload.revision !== undefined ? { revision: payload.revision } : {}),
            ...(source ? { source } : {}),
          });
        });

        this.unlistenSegmentPartial = await listen<unknown>('segment-partial', (event) => {
          const update = event.payload;
          if (!isTauriTranscriptEvent(update) || !update.text.trim()) return;
          dispatchPartial(update);
        });

        this.unlistenSegmentFinal = await listen<unknown>('segment-final', (event) => {
          if (isTauriTranscriptEvent(event.payload)) dispatchFinal(event.payload);
        });

        // Compatibility fallback listener for transcript-update events (dedupes segment-* pairs cleanly)
        this.unlistenTranscript = await listen<unknown>('transcript-update', (event) => {
          const update = event.payload;
          if (!isTauriTranscriptEvent(update) || !update.text.trim()) return;
          if (update.is_partial) {
            dispatchPartial(update);
          } else {
            dispatchFinal(update);
          }
        });

        // Listen to native audio levels from Rust audio engine
        if (this.unlistenLevels) this.unlistenLevels();
        if (onVolumeChange) {
          this.unlistenLevels = await listen<unknown>('audio-levels', (event) => {
            if (isTauriAudioLevels(event.payload)) {
              const mic = event.payload.mic_level || 0;
              const sys = event.payload.system_level || 0;
              const level = Math.max(mic, sys);
              onVolumeChange(Math.min(100, Math.round(level * 100)));
            }
          });
        }

        // Trigger native start recording command
        const micDev = (options?.deviceId && options.deviceId !== 'default') ? options.deviceId : null;
        const sysDev = (options?.systemDeviceId && options.systemDeviceId !== 'default') ? options.systemDeviceId : null;

        if (micDev || sysDev) {
          await invoke('start_recording_with_devices_and_meeting', {
            micDeviceName: micDev,
            systemDeviceName: sysDev,
            meetingName: null,
            captureMode: this.activeSourceType
          });
        } else {
          await invoke('start_recording', {
            micDeviceName: null,
            systemDeviceName: null,
            meetingName: null,
            captureMode: this.activeSourceType
          });
        }

        // Setup local audio level monitoring fallback for visual feedback
        this.setupAudioLevelMeter(onVolumeChange);

        if (sessionId !== this.captureSessionId) {
          await invoke('stop_recording', { args: { save_path: '' } }).catch(() => {});
          this.cleanupListeners();
          this.cleanupWebAudio();
          return { success: false, hasSystemAudio: false };
        }

        return { success: true, hasSystemAudio: true };
      } catch (err: unknown) {
        this.cleanupListeners();
        this.cleanupWebAudio();
        console.error('[SpeechService] Tauri native recording call failed:', err);
        throw new Error(typeof err === 'string' ? err : getErrorMessage(err) || 'Could not start native audio capture');
      }
    }

    // 2. WebAudio Browser Fallback (development or browser runtime)
    try {
      const constraints: MediaStreamConstraints = {
        audio: {
          deviceId: options?.deviceId && options.deviceId !== 'default' ? { exact: options.deviceId } : undefined,
          noiseSuppression: options?.noiseSuppression ?? true,
          echoCancellation: options?.echoCancellation ?? true,
          autoGainControl: options?.autoGainControl ?? true,
          sampleRate: options?.sampleRate || 16000
        },
        video: false
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      if (sessionId !== this.captureSessionId) {
        stream.getTracks().forEach(t => t.stop());
        return { success: false, hasSystemAudio: false };
      }
      this.audioStream = stream;
      this.setupAudioLevelMeter(onVolumeChange);

      // Setup MediaRecorder
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';

      this.mediaRecorder = new MediaRecorder(this.audioStream, { mimeType });
      this.mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          this.audioChunks.push(e.data);
        }
      };
      this.mediaRecorder.start(1000);

      // Web Speech API fallback if available in browser
      const speechWindow = window as SpeechRecognitionWindow;
      const SpeechRecognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
      if (typeof SpeechRecognition === 'function') {
        const recognition = new SpeechRecognition();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = 'en-US';

        recognition.onresult = (event) => {
          if (!isSpeechRecognitionResultEvent(event)) return;
          let interim = '';
          for (let i = event.resultIndex; i < event.results.length; ++i) {
            const transcript = event.results[i][0].transcript;
            if (event.results[i].isFinal) {
              onTranscriptLine({
                id: 'line-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7),
                time: new Date().toTimeString().slice(3, 8),
                speaker: '',
                text: transcript.trim()
              });
            } else {
              interim += transcript;
            }
          }
          if (onInterimText) {
            onInterimText(interim);
          }
        };

        try {
          recognition.start();
          this.recognition = recognition;
        } catch (e) {
          console.warn('[SpeechService] WebSpeech recognition start warning:', e);
        }
      }

      return { success: true, hasSystemAudio: false };
    } catch (err: unknown) {
      console.error('[SpeechService] Failed to start microphone capture:', err);
      throw new Error(`Microphone permission or hardware error: ${getErrorMessage(err) || 'Could not access audio device'}`);
    }
  }

  /**
   * Sets up local audio analyzer for UI level meter
   */
  private setupAudioLevelMeter(onVolumeChange?: (volume: number) => void) {
    if (!onVolumeChange) return;

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (typeof AudioCtx !== 'function') return;

      this.audioContext = new AudioCtx();
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 256;

      if (this.audioStream) {
        const source = this.audioContext.createMediaStreamSource(this.audioStream);
        source.connect(this.analyser);
      }

      const dataArray = new Uint8Array(this.analyser.frequencyBinCount);
      const updateVolume = () => {
        if (!this.analyser) return;
        this.analyser.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          sum += dataArray[i];
        }
        const avg = sum / dataArray.length;
        const normalized = Math.min(100, Math.round((avg / 128) * 100));
        onVolumeChange(normalized);
        this.animFrameId = requestAnimationFrame(updateVolume);
      };
      this.animFrameId = requestAnimationFrame(updateVolume);
    } catch (e) {
      console.warn('[SpeechService] Audio visualizer setup warning:', e);
    }
  }

  public async attachSystemAudioTab(): Promise<boolean> {
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) {
        if (this.displayStream) {
          this.displayStream.getTracks().forEach(t => t.stop());
          this.displayStream = null;
        }
        const stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true
        });
        const audioTracks = stream.getAudioTracks();
        if (audioTracks.length > 0) {
          this.displayStream = stream;
          this.hasSystemAudioTrack = true;
          return true;
        }
        stream.getTracks().forEach(t => t.stop());
      }
    } catch (e) {
      console.warn('[SpeechService] Tab audio capture canceled or unavailable:', e);
    }
    return false;
  }

  public async pauseCapture(): Promise<void> {
    this.isPaused = true;
    if (this.isTauri) {
      try {
        await invoke('pause_recording');
      } catch (e) {
        console.warn('[SpeechService] pause_recording error:', e);
      }
    }
    if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
      try {
        this.mediaRecorder.pause();
      } catch (e) {}
    }
  }

  public async resumeCapture(): Promise<void> {
    this.isPaused = false;
    if (this.isTauri) {
      try {
        await invoke('resume_recording');
      } catch (e) {
        console.warn('[SpeechService] resume_recording error:', e);
      }
    }
    if (this.mediaRecorder && this.mediaRecorder.state === 'paused') {
      try {
        this.mediaRecorder.resume();
      } catch (e) {}
    }
  }

  public async stopCapture(): Promise<Blob | null> {
    this.captureSessionId++;
    this.isPaused = false;

    if (this.unlistenLevels) {
      this.unlistenLevels();
      this.unlistenLevels = null;
    }

    // Stop native Tauri recording while keeping transcript listeners active until drain completes
    this.lastRecordingFolder = null;
    if (this.isTauri) {
      let unlistenSaved: (() => void) | null = null;
      try {
        const { listen } = await import('@tauri-apps/api/event');
        unlistenSaved = await listen<unknown>('recording-saved', (event) => {
          if (isRecordingSavedEvent(event.payload) && event.payload.meeting_folder.trim()) {
            this.lastRecordingFolder = event.payload.meeting_folder.trim();
          }
        });
      } catch {}

      try {
        await invoke('stop_recording', {
          args: { save_path: '' }
        });
        // Yield briefly so trailing segment-final and recording-saved events deliver before unlisten
        await new Promise(r => setTimeout(r, 150));
      } catch (e) {
        console.warn('[SpeechService] stop_recording error:', e);
      } finally {
        if (unlistenSaved) unlistenSaved();
      }
    }

    // Now safe to tear down transcript listeners and any WebAudio/display tracks
    if (this.unlistenSegmentFinal) {
      try {
        Promise.resolve(this.unlistenSegmentFinal()).catch(() => {});
      } catch {}
      this.unlistenSegmentFinal = null;
    }
    this.cleanupListeners();
    this.cleanupWebAudio();

    if (this.audioChunks.length > 0) {
      return new Blob(this.audioChunks, { type: 'audio/webm' });
    }
    return null;
  }
}

export const speechService = new SpeechCaptureService();
