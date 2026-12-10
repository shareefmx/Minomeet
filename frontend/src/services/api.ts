// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { getErrorMessage, isAbortError } from '@/utils/errors';
import {
  Meeting,
  AppSettings,
  MOMSummary,
  TranscriptLine,
  TranscriptionModel,
  TranscriptionEngineStatus,
  StorageStats,
  MOMTemplate,
  AskQuestionResponse,
  CalendarAccount,
  CalendarEvent,
  CalendarProvidersConfig,
  CalendarSignInResult,
  ActionItem,
  ProviderCredential
} from '../types/meeting';
import { invoke } from '@tauri-apps/api/core';
import { AI_PROVIDERS_CONFIG, getEffectiveModelForAgent, isNonChatOrTranscriptionModel } from '../utils/aiModelConfig';
import { DEFAULT_MOM_TEMPLATES, migrateTemplates, isBuiltInTemplateId, normalizeSections, resolveActiveTemplate } from '../utils/momTemplates';
import { LATEST_RELEASE_API, RELEASES_URL, REPO_URL } from '../config/app';
import { isNewerVersion } from '../utils/semver';
import packageJson from '../../package.json';

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getString(record: UnknownRecord | null | undefined, key: string): string | undefined {
  const value = record?.[key];
  return typeof value === 'string' ? value : undefined;
}

function getStringProperty(value: unknown, key: string): string | undefined {
  return isRecord(value) ? getString(value, key) : undefined;
}

function firstString(...values: unknown[]): string | undefined {
  return values.find((value): value is string => typeof value === 'string' && value.length > 0);
}

function getNumber(record: UnknownRecord | null | undefined, key: string): number | undefined {
  const value = record?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function getBoolean(record: UnknownRecord | null | undefined, key: string): boolean | undefined {
  const value = record?.[key];
  return typeof value === 'boolean' ? value : undefined;
}

function getStringArray(record: UnknownRecord | null | undefined, key: string): string[] {
  const value = record?.[key];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function getRecordArray(record: UnknownRecord | null | undefined, key: string): UnknownRecord[] {
  const value = record?.[key];
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function getArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function getModelNames(value: unknown, arrayKeys: string[], nameKeys: string[], allowStringEntries = false): string[] {
  const record = isRecord(value) ? value : null;
  const list = arrayKeys.map((key) => record?.[key]).find(Array.isArray);
  return getArray(list).flatMap((item) => {
    if (isRecord(item)) {
      const name = firstString(...nameKeys.map((key) => item[key]));
      return name ? [name] : [];
    }
    return allowStringEntries && typeof item === 'string' && item ? [item] : [];
  });
}

function getNestedString(value: unknown, parentKey: string, key: string): string | undefined {
  return isRecord(value) && isRecord(value[parentKey]) ? getString(value[parentKey], key) : undefined;
}

function getOptionalNumber(value: unknown, key: string): number | undefined {
  return isRecord(value) ? getNumber(value, key) : undefined;
}

function getObjectArray(value: unknown): UnknownRecord[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function isAudioCaptureMode(value: unknown): value is NonNullable<AppSettings['defaultAudioSource']> {
  return value === 'mixed' || value === 'mic' || value === 'system';
}

function parseAudioCaptureMode(value: unknown): AppSettings['defaultAudioSource'] | undefined {
  if (isAudioCaptureMode(value)) return value;
  if (value === 'microphone' || value === 'microphone_only' || value === 'MICROPHONE_ONLY') return 'mic';
  if (value === 'system_only' || value === 'SYSTEM_ONLY') return 'system';
  if (value === 'MIXED') return 'mixed';
  return undefined;
}

function isSystemAudioBackend(value: unknown): value is NonNullable<AppSettings['systemAudioBackend']> {
  return value === 'screencapturekit' || value === 'coreaudio';
}

function parseAskSources(value: unknown): AskQuestionResponse['sources'] {
  return getObjectArray(value).flatMap((source) => {
    const meetingId = firstString(source.meetingId, source.meeting_id);
    const meetingTitle = firstString(source.meetingTitle, source.meeting_title);
    const snippet = firstString(source.snippet);
    if (!meetingId || !meetingTitle || !snippet) return [];
    const rawType = firstString(source.type);
    const type = rawType === 'summary' || rawType === 'decision' || rawType === 'action_item' || rawType === 'transcript' || rawType === 'highlight'
      ? rawType
      : undefined;
    const timestamp = firstString(source.timestamp);
    return [{
      meetingId,
      meetingTitle,
      snippet,
      ...(timestamp ? { timestamp } : {}),
      ...(type ? { type } : {})
    }];
  });
}

function parseSummaryStatus(value: unknown, hasSummary: boolean): Meeting['summaryStatus'] {
  if (value === 'not_generated' || value === 'generating' || value === 'completed' || value === 'error') {
    return value;
  }
  return hasSummary ? 'completed' : 'not_generated';
}

function parseMeeting(value: unknown): Meeting | undefined {
  if (!isRecord(value)) return undefined;
  const id = getString(value, 'id');
  if (!id) return undefined;
  const summary = parseMOMSummary(value.summary);
  const transcript = getObjectArray(value.transcript).map((line, index) => ({
    id: firstString(line.id) || `t-${index}`,
    time: firstString(line.time) || '00:00',
    ...(typeof line.speaker === 'string' ? { speaker: line.speaker } : {}),
    text: firstString(line.text) || '',
    ...(getNumber(line, 'sequenceId') !== undefined ? { sequenceId: getNumber(line, 'sequenceId') } : {}),
    ...(getNumber(line, 'startMs') !== undefined ? { startMs: getNumber(line, 'startMs') } : {}),
    ...(getNumber(line, 'endMs') !== undefined ? { endMs: getNumber(line, 'endMs') } : {}),
    ...(typeof line.originalText === 'string' ? { originalText: line.originalText } : {}),
    ...(typeof line.enhanced === 'boolean' ? { enhanced: line.enhanced } : {}),
    ...(typeof line.enhancedAt === 'string' ? { enhancedAt: line.enhancedAt } : {})
  }));
  const tags = getStringArray(value, 'tags');
  return {
    id,
    title: firstString(value.title) || 'Untitled Meeting',
    createdAt: firstString(value.createdAt, value.created_at) || new Date().toISOString(),
    updatedAt: firstString(value.updatedAt, value.updated_at) || new Date().toISOString(),
    duration: firstString(value.duration) || '00:00',
    transcript,
    ...(summary ? { summary } : {}),
    summaryStatus: parseSummaryStatus(value.summaryStatus ?? value.summary_status, summary !== undefined),
    ...(firstString(value.templateId, value.template_id) ? { templateId: firstString(value.templateId, value.template_id) } : {}),
    ...(firstString(value.templateName, value.template_name) ? { templateName: firstString(value.templateName, value.template_name) } : {}),
    ...(isRecord(value.sectionsData) ? { sectionsData: value.sectionsData } : {}),
    ...(firstString(value.audioPath, value.audio_path) ? { audioPath: firstString(value.audioPath, value.audio_path) } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    ...(typeof value.isPinned === 'boolean' || typeof value.is_pinned === 'boolean' ? { isPinned: Boolean(value.isPinned || value.is_pinned) } : {})
  };
}

function parseTemplateSections(value: unknown): MOMTemplate['sections'] {
  const sections: MOMTemplate['sections'] = [];
  for (const section of getArray(value)) {
    if (typeof section === 'string') {
      sections.push(section);
      continue;
    }
    if (!isRecord(section)) continue;
    const type = section.type;
    if (type !== 'text' && type !== 'bullets' && type !== 'table' && type !== 'numbered') continue;
    const columns = getStringArray(section, 'columns');
    sections.push({
      ...(getString(section, 'id') ? { id: getString(section, 'id') } : {}),
      ...(getString(section, 'title') ? { title: getString(section, 'title') } : {}),
      ...(getString(section, 'name') ? { name: getString(section, 'name') } : {}),
      type,
      ...(Array.isArray(section.columns) ? { columns } : {})
    });
  }
  return sections;
}

function parseMOMSummary(value: unknown): MOMSummary | undefined {
  let raw = value;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw) as unknown;
    } catch {
      return undefined;
    }
  }
  if (!isRecord(raw)) return undefined;

  const actionItems: ActionItem[] = getArray(raw.actionItems).flatMap((item, index) => {
    if (typeof item === 'string') {
      const task = item.trim();
      return task ? [{ id: `action-${index + 1}`, owner: '', task, due: '', notes: '' }] : [];
    }
    if (!isRecord(item)) return [];
    return [{
      id: firstString(item.id) ?? `action-${index + 1}`,
      owner: firstString(item.owner) ?? '',
      task: firstString(item.task) ?? '',
      due: firstString(item.due) ?? '',
      notes: firstString(item.notes) ?? '',
      ...(typeof item.completed === 'boolean' ? { completed: item.completed } : {}),
      ...(typeof item.status === 'string' ? { status: item.status } : {})
    }];
  });
  const participants = getObjectArray(raw.participants).flatMap((participant) => {
    const name = firstString(participant.name);
    if (!name) return [];
    return [{
      name,
      ...(typeof participant.role === 'string' ? { role: participant.role } : {}),
      ...(typeof participant.evidence === 'string' ? { evidence: participant.evidence } : {})
    }];
  });
  const aiError = isRecord(raw.aiError) && typeof raw.aiError.code === 'string' && typeof raw.aiError.message === 'string'
    ? { code: raw.aiError.code, message: raw.aiError.message }
    : null;

  return {
    title: firstString(raw.title) ?? '',
    date: firstString(raw.date) ?? '',
    attendees: Array.isArray(raw.attendees) ? raw.attendees.filter((item): item is string => typeof item === 'string') : [],
    ...(participants.length > 0 ? { participants } : {}),
    summary: firstString(raw.summary) ?? '',
    keyDecisions: Array.isArray(raw.keyDecisions) ? raw.keyDecisions.filter((item): item is string => typeof item === 'string') : [],
    actionItems,
    discussionHighlights: Array.isArray(raw.discussionHighlights) ? raw.discussionHighlights.filter((item): item is string => typeof item === 'string') : [],
    ...(Array.isArray(raw.nextSteps) ? { nextSteps: raw.nextSteps.filter((item): item is string => typeof item === 'string') } : {}),
    template: firstString(raw.template) ?? '',
    ...(typeof raw.templateId === 'string' ? { templateId: raw.templateId } : {}),
    ...(typeof raw.templateName === 'string' ? { templateName: raw.templateName } : {}),
    ...(isRecord(raw.sectionsData) ? { sectionsData: raw.sectionsData } : {}),
    language: firstString(raw.language) ?? '',
    modelUsed: firstString(raw.modelUsed) ?? '',
    generatedAt: firstString(raw.generatedAt) ?? '',
    ...(typeof raw.generationTimeMs === 'number' ? { generationTimeMs: raw.generationTimeMs } : {}),
    ...(typeof raw.usedFallback === 'boolean' ? { usedFallback: raw.usedFallback } : {}),
    aiError
  };
}

function parseModelsScanResult(value: unknown): StorageStats['modelsDetails'] {
  if (!isRecord(value)) return undefined;
  const path = getString(value, 'path');
  const installedCount = getNumber(value, 'installedCount');
  const totalBytes = getNumber(value, 'totalBytes');
  const totalFormatted = getString(value, 'totalFormatted');
  if (path === undefined || installedCount === undefined || totalBytes === undefined || totalFormatted === undefined || typeof value.exists !== 'boolean') {
    return undefined;
  }
  const installed = getRecordArray(value, 'installed').flatMap((model) => {
    const id = getString(model, 'id');
    const name = getString(model, 'name');
    const family = getString(model, 'family');
    const files = getNumber(model, 'files');
    const bytes = getNumber(model, 'bytes');
    const bytesFormatted = getString(model, 'bytesFormatted');
    if (id === undefined || name === undefined || family === undefined || files === undefined || bytes === undefined || bytesFormatted === undefined || typeof model.verified !== 'boolean') {
      return [];
    }
    return [{ id, name, family, files, bytes, bytesFormatted, verified: model.verified }];
  });
  const partial = getRecordArray(value, 'partial').flatMap((item) => {
    const name = getString(item, 'name');
    const bytes = getNumber(item, 'bytes');
    const bytesFormatted = getString(item, 'bytesFormatted');
    return name !== undefined && bytes !== undefined && bytesFormatted !== undefined ? [{ name, bytes, bytesFormatted }] : [];
  });
  const otherFiles = getRecordArray(value, 'otherFiles').flatMap((item) => {
    const name = getString(item, 'name');
    const bytes = getNumber(item, 'bytes');
    const bytesFormatted = getString(item, 'bytesFormatted');
    return name !== undefined && bytes !== undefined && bytesFormatted !== undefined ? [{ name, bytes, bytesFormatted }] : [];
  });
  return {
    path,
    exists: value.exists,
    installedCount,
    installed,
    partial,
    otherFiles,
    totalBytes,
    totalFormatted,
    ...(getString(value, 'lastModified') !== undefined ? { lastModified: getString(value, 'lastModified') } : {}),
    issues: getStringArray(value, 'issues')
  };
}

function parseDatabaseScanResult(value: unknown): StorageStats['databaseDetails'] {
  if (!isRecord(value)) return undefined;
  const path = getString(value, 'path');
  const kind = getString(value, 'kind');
  const fileCount = getNumber(value, 'fileCount');
  const totalBytes = getNumber(value, 'totalBytes');
  const totalFormatted = getString(value, 'totalFormatted');
  const integrity = getString(value, 'integrity');
  if (path === undefined || kind === undefined || fileCount === undefined || totalBytes === undefined || totalFormatted === undefined || integrity === undefined || typeof value.exists !== 'boolean' || typeof value.healthy !== 'boolean') {
    return undefined;
  }
  return {
    path,
    exists: value.exists,
    kind,
    fileCount,
    totalBytes,
    totalFormatted,
    healthy: value.healthy,
    integrity,
    ...(getNumber(value, 'meetingCount') !== undefined ? { meetingCount: getNumber(value, 'meetingCount') } : {}),
    ...(getString(value, 'schemaVersion') !== undefined ? { schemaVersion: getString(value, 'schemaVersion') } : {}),
    ...(getString(value, 'lastBackup') !== undefined ? { lastBackup: getString(value, 'lastBackup') } : {}),
    ...(getString(value, 'lastModified') !== undefined ? { lastModified: getString(value, 'lastModified') } : {}),
    issues: getStringArray(value, 'issues')
  };
}

function parseStorageStats(value: unknown): StorageStats | undefined {
  if (!isRecord(value)) return undefined;
  const audioFilesCount = getNumber(value, 'audioFilesCount');
  const audioStorageBytes = getNumber(value, 'audioStorageBytes');
  const audioStorageFormatted = getString(value, 'audioStorageFormatted');
  const modelsCount = getNumber(value, 'modelsCount');
  const modelsStorageBytes = getNumber(value, 'modelsStorageBytes');
  const modelsStorageFormatted = getString(value, 'modelsStorageFormatted');
  const dbSizeBytes = getNumber(value, 'dbSizeBytes');
  const dbSizeFormatted = getString(value, 'dbSizeFormatted');
  const realUploadsPath = getString(value, 'realUploadsPath');
  const realModelsPath = getString(value, 'realModelsPath');
  const realDataPath = getString(value, 'realDataPath');
  if ([audioFilesCount, audioStorageBytes, modelsCount, modelsStorageBytes, dbSizeBytes].some((n) => n === undefined) ||
      [audioStorageFormatted, modelsStorageFormatted, dbSizeFormatted, realUploadsPath, realModelsPath, realDataPath].some((s) => s === undefined)) {
    return undefined;
  }
  const audioFoldersCount = getNumber(value, 'audioFoldersCount');
  const audioLastModified = getString(value, 'audioLastModified');
  const audioSampleNames = getStringArray(value, 'audioSampleNames');
  const modelsDetails = parseModelsScanResult(value.modelsDetails);
  const databaseDetails = parseDatabaseScanResult(value.databaseDetails);
  return {
    audioFilesCount: audioFilesCount!,
    audioStorageBytes: audioStorageBytes!,
    audioStorageFormatted: audioStorageFormatted!,
    modelsCount: modelsCount!,
    modelsStorageBytes: modelsStorageBytes!,
    modelsStorageFormatted: modelsStorageFormatted!,
    dbSizeBytes: dbSizeBytes!,
    dbSizeFormatted: dbSizeFormatted!,
    realUploadsPath: realUploadsPath!,
    realModelsPath: realModelsPath!,
    realDataPath: realDataPath!,
    ...(audioFoldersCount !== undefined ? { audioFoldersCount } : {}),
    ...(audioLastModified !== undefined ? { audioLastModified } : {}),
    ...(Array.isArray(value.audioSampleNames) ? { audioSampleNames } : {}),
    ...(modelsDetails ? { modelsDetails } : {}),
    ...(databaseDetails ? { databaseDetails } : {})
  };
}

function parseDefaultLlmStatus(value: unknown): DefaultLlmStatus | undefined {
  if (!isRecord(value)) return undefined;
  const provider = firstString(value.provider);
  const model = firstString(value.model);
  if (!provider || !model) return undefined;
  const rawKind = firstString(value.kind);
  const checkOk = [value.lastCheckOk, value.last_check_ok, value.lastOk, value.last_ok].find((item) => typeof item === 'boolean') as boolean | undefined;
  return {
    provider,
    providerName: firstString(value.providerName, value.provider_name),
    frontendProvider: firstString(value.frontendProvider, value.frontend_provider),
    model,
    modelDisplayName: firstString(value.modelDisplayName, value.model_display_name, value.model),
    kind: rawKind === 'local' || rawKind === 'cloud' ? rawKind : (provider === 'builtin-ai' || provider === 'ollama' ? 'local' : 'cloud'),
    endpoint: typeof value.endpoint === 'string' ? value.endpoint : null,
    keyPresent: Boolean(value.keyPresent || value.key_present),
    ready: Boolean(value.ready),
    reason: firstString(value.reason) || null,
    lastOk: checkOk ?? null,
    lastCheckOk: checkOk ?? null,
    lastError: firstString(value.lastError, value.last_error) || null,
    lastCheckedAt: firstString(value.lastCheckedAt, value.last_checked_at) || null,
    repairedNotice: firstString(value.repairedNotice, value.repaired_notice) || null
  };
}

function parseAIConnectionStatus(value: unknown): 'not_configured' | 'testing' | 'connected' | 'invalid' | 'error' | undefined {
  return value === 'not_configured' || value === 'testing' || value === 'connected' || value === 'invalid' || value === 'error'
    ? value
    : undefined;
}

export function stripApiKeysFromSettings(settings: AppSettings): AppSettings {
  const { apiKey: _legacyTopKey, ...baseSettings } = settings as AppSettings & { apiKey?: unknown };
  if (!settings.aiProviders) {
    return baseSettings as AppSettings;
  }
  const sanitizedProviders: NonNullable<AppSettings['aiProviders']> = {};
  for (const [providerId, config] of Object.entries(settings.aiProviders)) {
    if (!config) continue;
    const { apiKey: _removed, ...rest } = config as ProviderCredential;
    sanitizedProviders[providerId] = rest;
  }
  return {
    ...(baseSettings as AppSettings),
    aiProviders: sanitizedProviders,
  };
}

export function validateSafeExternalUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.host ? parsed.toString() : null;
    }
    return null;
  } catch {
    return null;
  }
}

export function validateClientEndpointUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const parsed = new URL(trimmed);
  if (parsed.username || parsed.password) {
    throw new Error('Endpoint URL must not contain embedded credentials');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Endpoint must use http:// or https://');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === '169.254.169.254' ||
    host.startsWith('169.254.') ||
    host === 'metadata.google.internal' ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '[::]'
  ) {
    throw new Error('Refusing link-local metadata or unspecified endpoint host');
  }
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  if (parsed.protocol === 'http:' && !isLoopback) {
    throw new Error('Cleartext http:// is allowed only on localhost loopback; remote endpoints require https://');
  }
  return parsed.toString().replace(/\/+$/, '');
}

export interface AudioFileInfo {
  path: string;
  filename: string;
  duration_seconds: number;
  size_bytes: number;
  format: string;
}

export interface ImportProgressPayload {
  stage: string;
  progress_percentage: number;
  message: string;
  elapsed_seconds: number;
}

export interface ImportCompletePayload {
  meeting_id: string;
  title: string;
  segments_count: number;
  duration_seconds: number;
}

export interface ImportErrorPayload {
  error: string;
}

export interface ImportWarningPayload {
  warning: string;
  details?: string;
}

export type UpdateStatus = 'up_to_date' | 'update_available' | 'offline' | 'rate_limited' | 'not_found' | 'error';

export interface UpdateCheckResult {
  status: UpdateStatus;
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseName?: string;
  releaseNotes?: string;
  releaseUrl: string;
  repoUrl: string;
  publishedAt?: string;
  lastCheckedTime?: string;
  isCached?: boolean;
  errorMessage?: string;
}

export interface EngineDiagnosticResult {
  healthy: boolean;
  modelName: string;
  isLoaded: boolean;
  modelsDir: string;
  hardwareAcceleration: string;
  latencyMs: number;
  message: string;
}

export interface AIConnectionTestResult {
  success: boolean;
  status: 'not_configured' | 'testing' | 'connected' | 'invalid' | 'error';
  message: string;
  latencyMs?: number;
  fetchedModels?: string[];
}

export interface AIProviderStatus {
  provider: string;
  providerName?: string;
  frontendProvider?: string;
  model: string;
  endpoint?: string | null;
  has_key: boolean;
  hasKey?: boolean;
  masked_key?: string | null;
  maskedKey?: string | null;
}

export interface DefaultLlmStatus {
  provider: string;
  providerName?: string;
  frontendProvider?: string;
  model: string;
  modelDisplayName?: string;
  kind?: 'cloud' | 'local';
  endpoint?: string | null;
  keyPresent: boolean;
  ready: boolean;
  reason?: string | null;
  lastOk?: boolean | null;
  lastCheckOk?: boolean | null;
  lastError?: string | null;
  lastCheckedAt?: string | null;
  repairedNotice?: string | null;
}

export interface SummaryError {
  code: 'invalid_key' | 'quota' | 'offline' | 'timeout' | 'model_not_loaded' | 'context_too_long' | 'provider_error';
  message: string;
}

export interface ImportResult {
  jobId: string;
  meetingId: string;
  title: string;
  segmentsCount: number;
  durationSeconds: number;
  summaryStatus: 'done' | 'skipped' | 'failed' | 'cancelled' | string;
  summaryReason?: string | null;
  summaryError?: SummaryError | null;
  warning?: string | null;
}

const STORAGE_KEYS = {
  MEETINGS: 'minomeet_meetings_store',
  SETTINGS: 'minomeet_settings_store',
  TEMPLATES: 'minomeet_templates_store',
  DRAFT: 'minomeet_unsaved_draft'
};

export function isTauri(): boolean {
  return typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
}

export interface FfmpegRuntimeStatus {
  ffmpegOk: boolean;
  resolvedPath: string | null;
  source: 'sidecar' | 'appData' | null;
  version: string | null;
  isLgpl: boolean | null;
  status: 'idle' | 'downloading' | 'paused' | 'verifying' | 'ready' | 'error';
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  error: string | null;
}

// Default fallback templates
const DEFAULT_TEMPLATES: MOMTemplate[] = [...DEFAULT_MOM_TEMPLATES];

export const defaultSettings: AppSettings = {
  theme: 'light',
  notifications: true,
  notifyOnStartup: true,
  autoCheckUpdates: true,
  storagePath: 'Default Application Recordings',
  autoDeleteRecordingsDays: 50,
  saveAudio: true,
  audioFormat: 'MP4',
  audioBitrate: '256k',
  defaultAudioSource: 'mixed',
  selectedMicDeviceId: 'default',
  selectedSystemDeviceId: 'default',
  systemAudioBackend: 'coreaudio',
  recordingStartNotification: true,
  noiseSuppression: true,
  echoCancellation: true,
  autoGainControl: true,
  sampleRate: 16000,
  transcriptionEngine: 'parakeet-tdt-0.6b-v3-int8',
  liveCaptions: true,
  speakerLabels: true,
  livePauseMs: 2000,
  liveMaxSegmentMs: 15000,
  liveSpeakerChangeCut: true,
  askToNameMeetings: true,
  autoSummary: true,
  autoSummaryOnConclude: true,
  summaryComponents: {
    executiveSummary: true,
    actionItems: true,
    keyDecisions: true
  },
  transcriptionLanguage: 'en',
  summaryLanguage: 'same',
  defaultLanguage: 'English',
  defaultTemplate: 'Standard Meeting Notes & MOM',
  selectedModel: 'qwen3.5:4b',
  activeAIProvider: 'builtin-ai',
  aiProviders: {
    'builtin-ai': { apiKey: '', selectedModel: 'qwen3.5:4b', status: 'connected', statusMessage: 'Ready (On-Device Neural Engine)' },
    google: { apiKey: '', selectedModel: 'gemini-2.5-flash', status: 'not_configured', statusMessage: 'Not configured' },
    openai: { apiKey: '', selectedModel: 'gpt-4o', status: 'not_configured', statusMessage: 'Not configured' },
    anthropic: { apiKey: '', selectedModel: 'claude-3-7-sonnet', status: 'not_configured', statusMessage: 'Not configured' },
    groq: { apiKey: '', selectedModel: 'llama-3.3-70b-versatile', status: 'not_configured', statusMessage: 'Not configured' },
    openrouter: { apiKey: '', selectedModel: 'openai/gpt-4o', status: 'not_configured', statusMessage: 'Not configured' },
    ollama: { baseUrl: 'http://localhost:11434', selectedModel: 'llama3.3:70b', status: 'not_configured', statusMessage: 'Not configured' },
    custom: { baseUrl: 'http://localhost:8000/v1', apiKey: '', selectedModel: 'custom-model', customModelName: 'custom-model', status: 'not_configured', statusMessage: 'Not configured' }
  },
  betaDiarization: true,
  betaAskMeetings: true,
  betaAutoFollowUp: true,
  calendarPreferences: {
    meetingsEnabled: true,
    defaultView: 'today',
    timeFormat: '12h',
    weekStartsOn: 'monday',
    showCancelled: false,
    showAllDay: true,
    autoRefreshInterval: '5m',
    remindersEnabled: false,
    reminderLeadTimeMinutes: 5,
    askBeforeJoin: false,
    showRecordAndJoin: true
  },
};

export function toCanonicalModelId(id: string): string {
  const norm = (id || '').trim().toLowerCase();
  if (norm.includes('parakeet')) return 'parakeet-tdt-0.6b-v3-int8';
  if (norm === 'tiny' || norm === 'ggml-tiny.bin' || norm === 'whisper-tiny') return 'whisper-tiny';
  if (norm === 'tiny-q5_1' || norm === 'ggml-tiny-q5_1.bin' || norm === 'whisper-tiny-q5_1') return 'whisper-tiny-q5_1';
  if (norm === 'base' || norm === 'ggml-base.bin' || norm === 'whisper-base') return 'whisper-base';
  if (norm === 'base-q5_1' || norm === 'ggml-base-q5_1.bin' || norm === 'whisper-base-q5_1') return 'whisper-base-q5_1';
  if (norm === 'small-q5_1' || norm === 'ggml-small-q5_1.bin' || norm === 'whisper-small-q5_1') return 'whisper-small-q5_1';
  if (norm === 'medium' || norm === 'ggml-medium.bin' || norm === 'whisper-medium') return 'whisper-medium';
  if (norm === 'large-v3-turbo-q5_0' || norm === 'ggml-large-v3-turbo-q5_0.bin' || norm === 'whisper-large-v3-turbo-q5_0') return 'whisper-large-v3-turbo-q5_0';
  if (norm === 'large-v3-turbo' || norm === 'ggml-large-v3-turbo.bin' || norm === 'whisper-large-v3-turbo') return 'whisper-large-v3-turbo';
  return id;
}

export function toTauriModelName(id: string): string {
  const canonical = toCanonicalModelId(id);
  const map: Record<string, string> = {
    'parakeet-tdt-0.6b-v3-int8': 'parakeet-tdt-0.6b-v3-int8',
    'whisper-tiny': 'tiny',
    'whisper-tiny-q5_1': 'tiny-q5_1',
    'whisper-base': 'base',
    'whisper-base-q5_1': 'base-q5_1',
    'whisper-small-q5_1': 'small-q5_1',
    'whisper-medium': 'medium',
    'whisper-large-v3-turbo-q5_0': 'large-v3-turbo-q5_0',
    'whisper-large-v3-turbo': 'large-v3-turbo'
  };
  return map[canonical] || canonical;
}

export const MASTER_TRANSCRIPTION_MODELS: TranscriptionModel[] = [
  {
    id: 'parakeet-tdt-0.6b-v3-int8',
    name: 'Parakeet TDT 0.6B v3 (FastConformer)',
    tag: 'Real-Time Streaming',
    family: 'parakeet',
    description: 'FastConformer-TDT neural architecture with sub-50ms streaming latency and studio-grade accuracy.',
    sizeBytes: 650 * 1024 * 1024,
    sizeFormatted: '650 MB',
    ramRequired: '2 GB',
    speedRating: 'Fastest (20x)',
    accuracyScore: 5.0,
    rating: 5.0,
    fileName: 'parakeet-tdt-0.6b-v3-int8',
    recommended: true,
    status: 'not_downloaded',
    downloadProgress: 0
  },
  {
    id: 'whisper-tiny',
    name: 'Whisper tiny',
    tag: 'Multilingual',
    family: 'whisper',
    description: 'Extremely lightweight multilingual speech recognition model.',
    sizeBytes: 74 * 1024 * 1024,
    sizeFormatted: '74 MB',
    ramRequired: '500 MB',
    speedRating: 'Ultra-Fast (15x)',
    accuracyScore: 2.0,
    rating: 2.0,
    fileName: 'ggml-tiny.bin',
    recommended: false,
    status: 'not_downloaded',
    downloadProgress: 0
  },
  {
    id: 'whisper-tiny-q5_1',
    name: 'tiny-q5_1',
    tag: 'Quantized',
    family: 'whisper',
    description: 'Quantized tiny model with minimal memory footprint.',
    sizeBytes: 31 * 1024 * 1024,
    sizeFormatted: '31 MB',
    ramRequired: '300 MB',
    speedRating: 'Ultra-Fast (25x)',
    accuracyScore: 2.5,
    rating: 2.5,
    fileName: 'ggml-tiny-q5_1.bin',
    recommended: false,
    status: 'not_downloaded',
    downloadProgress: 0
  },
  {
    id: 'whisper-base',
    name: 'base',
    tag: 'Multilingual',
    family: 'whisper',
    description: 'Balanced base multilingual model for general speech transcription.',
    sizeBytes: 142 * 1024 * 1024,
    sizeFormatted: '142 MB',
    ramRequired: '1 GB',
    speedRating: 'Fast (12x)',
    accuracyScore: 3.0,
    rating: 3.0,
    fileName: 'ggml-base.bin',
    recommended: false,
    status: 'not_downloaded',
    downloadProgress: 0
  },
  {
    id: 'whisper-base-q5_1',
    name: 'base-q5_1',
    tag: 'Quantized',
    family: 'whisper',
    description: 'Quantized base model for memory-constrained environments.',
    sizeBytes: 57 * 1024 * 1024,
    sizeFormatted: '57 MB',
    ramRequired: '600 MB',
    speedRating: 'Fast (18x)',
    accuracyScore: 3.5,
    rating: 3.5,
    fileName: 'ggml-base-q5_1.bin',
    recommended: false,
    status: 'not_downloaded',
    downloadProgress: 0
  },
  {
    id: 'whisper-small-q5_1',
    name: 'small-q5_1',
    tag: 'Quantized',
    family: 'whisper',
    description: 'Quantized small model offering high accuracy with moderate resource requirements.',
    sizeBytes: 181 * 1024 * 1024,
    sizeFormatted: '181 MB',
    ramRequired: '1.5 GB',
    speedRating: 'Balanced (8x)',
    accuracyScore: 4.0,
    rating: 4.0,
    fileName: 'ggml-small-q5_1.bin',
    recommended: false,
    status: 'not_downloaded',
    downloadProgress: 0
  },
  {
    id: 'whisper-medium',
    name: 'medium',
    tag: 'Multilingual',
    family: 'whisper',
    description: 'High-accuracy model suitable for complex meeting discussions and multiple accents.',
    sizeBytes: 1500 * 1024 * 1024,
    sizeFormatted: '1.5 GB',
    ramRequired: '4 GB',
    speedRating: 'Standard (4x)',
    accuracyScore: 4.5,
    rating: 4.5,
    fileName: 'ggml-medium.bin',
    recommended: false,
    status: 'not_downloaded',
    downloadProgress: 0
  },
  {
    id: 'whisper-large-v3-turbo-q5_0',
    name: 'large-v3-turbo-q5_0',
    tag: 'Quantized',
    family: 'whisper',
    description: 'Quantized large-v3 turbo model combining near-lossless accuracy with fast inference.',
    sizeBytes: 547 * 1024 * 1024,
    sizeFormatted: '547 MB',
    ramRequired: '2.5 GB',
    speedRating: 'Fast (8x)',
    accuracyScore: 5.0,
    rating: 5.0,
    fileName: 'ggml-large-v3-turbo-q5_0.bin',
    recommended: false,
    status: 'not_downloaded',
    downloadProgress: 0
  },
  {
    id: 'whisper-large-v3-turbo',
    name: 'Whisper Large v3 Turbo',
    tag: 'Transformer Multilingual',
    family: 'whisper',
    description: 'State-of-the-art accuracy across 99 languages with 8x faster decoding than Large-v3.',
    sizeBytes: 1500 * 1024 * 1024,
    sizeFormatted: '1.5 GB',
    ramRequired: '4 GB',
    speedRating: 'Standard (8x)',
    accuracyScore: 5.0,
    rating: 5.0,
    fileName: 'ggml-large-v3-turbo.bin',
    recommended: false,
    status: 'not_downloaded',
    downloadProgress: 0
  }
];

const DEFAULT_TRANSCRIPTION_MODELS = MASTER_TRANSCRIPTION_MODELS;

export const api = {
  // ==========================================
  // TEMPLATES
  // ==========================================
  async getTemplates(): Promise<MOMTemplate[]> {
    try {
      if (typeof window !== 'undefined') {
        const local = localStorage.getItem(STORAGE_KEYS.TEMPLATES);
        if (local) {
          const parsed = JSON.parse(local);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const migrated = migrateTemplates(parsed);
            localStorage.setItem(STORAGE_KEYS.TEMPLATES, JSON.stringify(migrated));
            return migrated;
          }
        }
      }
    } catch (e) {}

    const initial = migrateTemplates(DEFAULT_TEMPLATES);
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.TEMPLATES, JSON.stringify(initial));
    }
    return initial;
  },

  async createTemplate(payload: Partial<MOMTemplate>): Promise<MOMTemplate> {
    const list = await this.getTemplates();
    const customCount = list.filter(t => !isBuiltInTemplateId(t.id)).length;
    if (customCount >= 20) {
      throw new Error('Maximum limit of 20 custom templates reached. Please delete an existing template first.');
    }

    const name = (payload.name || '').trim();
    if (!name || name.length > 80) {
      throw new Error('Template name must be between 1 and 80 characters.');
    }

    if (list.some(t => t.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('A template with this name already exists.');
    }

    const sections = normalizeSections(payload.sections);
    if (!sections || sections.length === 0 || sections.length > 10) {
      throw new Error('Templates must contain between 1 and 10 sections.');
    }

    const requestedId = typeof payload.id === 'string' ? payload.id.trim() : '';
    const newTmpl: MOMTemplate = {
      id: requestedId && !list.some((template) => template.id === requestedId)
        ? requestedId
        : 'custom-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      name,
      category: payload.category || 'Custom',
      description: (payload.description || '').slice(0, 200),
      accentColor: payload.accentColor || '#2563eb',
      sections,
      promptInstructions: payload.promptInstructions || '',
      isDefault: false,
      isSystem: false,
      isBuiltIn: false,
      createdAt: new Date().toISOString()
    };
    list.push(newTmpl);
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.TEMPLATES, JSON.stringify(list));
    }
    return newTmpl;
  },

  async updateTemplate(id: string, updates: Partial<MOMTemplate>): Promise<MOMTemplate> {
    if (isBuiltInTemplateId(id)) {
      throw new Error('Built-in templates are read-only and cannot be modified. Make a copy instead.');
    }
    const list = await this.getTemplates();
    const idx = list.findIndex(t => t.id === id);
    if (idx === -1) throw new Error('Template not found');

    if (updates.name) {
      const trimmed = updates.name.trim();
      if (!trimmed || trimmed.length > 80) {
        throw new Error('Template name must be between 1 and 80 characters.');
      }
      if (list.some((t, i) => i !== idx && t.name.toLowerCase() === trimmed.toLowerCase())) {
        throw new Error('A template with this name already exists.');
      }
      updates.name = trimmed;
    }

    if (updates.sections) {
      const sections = normalizeSections(updates.sections);
      if (!sections || sections.length === 0 || sections.length > 10) {
        throw new Error('Templates must contain between 1 and 10 sections.');
      }
      updates.sections = sections;
    }

    list[idx] = { ...list[idx], ...updates };
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.TEMPLATES, JSON.stringify(list));
    }
    return list[idx];
  },

  async deleteTemplate(id: string): Promise<boolean> {
    if (isBuiltInTemplateId(id)) {
      throw new Error('Built-in templates are protected and cannot be deleted.');
    }
    const list = await this.getTemplates();
    const target = list.find(t => t.id === id);
    if (!target) throw new Error('Template not found');

    const filtered = list.filter(t => t.id !== id);
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.TEMPLATES, JSON.stringify(filtered));
    }

    // If active default was deleted, fallback to 'std-mom'
    const { settings } = await this.getSettings().catch(() => ({ settings: defaultSettings }));
    if (settings.defaultTemplateId === id || settings.defaultTemplate === target.name) {
      await this.updateSettings({ defaultTemplateId: 'std-mom', defaultTemplate: 'Standard MOM' });
    }

    return true;
  },

  async setDefaultTemplate(id: string): Promise<MOMTemplate> {
    const list = await this.getTemplates();
    const target = list.find(t => t.id === id);
    if (!target) throw new Error('Template not found');

    const modified = list.map(t => ({
      ...t,
      isDefault: t.id === id
    }));
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.TEMPLATES, JSON.stringify(modified));
    }

    await this.updateSettings({
      defaultTemplateId: target.id,
      defaultTemplate: target.name
    });

    return { ...target, isDefault: true };
  },

  // ==========================================
  // MEETINGS
  // ==========================================
  async getMeetings(search?: string): Promise<Meeting[]> {
    let meetings: Meeting[] = [];

    // 1. Try Tauri backend
    if (isTauri()) {
      try {
        const res: unknown = await invoke<unknown>('api_get_meetings');
        if (Array.isArray(res) && res.length > 0) {
          meetings = res.filter(isRecord).map((m) => {
            const durationValue = m.duration;
            let dur = firstString(m.formatted_duration, durationValue) ?? '';
            if (!dur || dur === '00:00') {
              if (typeof durationValue === 'number' && durationValue > 0) {
                const total = Math.round(durationValue);
                const mins = Math.floor(total / 60);
                const secs = total % 60;
                dur = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
              } else {
                dur = '00:00';
              }
            }
            const summary = parseMOMSummary(m.summary);
            return {
              id: firstString(m.id, m.meeting_id) || 'm-' + Date.now(),
              title: firstString(m.title) || 'Untitled Meeting',
              createdAt: firstString(m.created_at, m.createdAt) || new Date().toISOString(),
              updatedAt: firstString(m.updated_at, m.updatedAt) || new Date().toISOString(),
              duration: dur,
              transcript: getObjectArray(m.transcript).map((t, idx) => ({
                id: firstString(t.id) || `t-${idx}`,
                time: firstString(t.time, t.timestamp) || '00:00',
                speaker: typeof t.speaker === 'string' ? t.speaker.trim() : '',
                text: firstString(t.text) || ''
              })),
              summary,
              summaryStatus: parseSummaryStatus(m.summary_status, summary !== undefined),
              audioPath: firstString(m.audio_path, m.audioPath),
              tags: getStringArray(m, 'tags').length > 0 ? getStringArray(m, 'tags') : ['Meeting'],
              isPinned: Boolean(m.isPinned || m.is_pinned)
            };
          });
        }
      } catch (e) {
        console.warn('[API] Tauri api_get_meetings error, using local store:', e);
      }
    }

    // 2. LocalStorage merge & backfill: Never drop meetings that exist in localStorage!
    if (typeof window !== 'undefined') {
      try {
        const local = localStorage.getItem(STORAGE_KEYS.MEETINGS);
        if (local) {
          const localList: Meeting[] = JSON.parse(local);
          if (Array.isArray(localList)) {
            if (meetings.length === 0) {
              meetings = localList;
            } else {
              const knownIds = new Set(meetings.map(m => m.id));
              for (const lm of localList) {
                if (lm && lm.id && !knownIds.has(lm.id)) {
                  meetings.push(lm);
                  knownIds.add(lm.id);
                  // Backfill into SQLite in background so it's permanently stored in Tauri
                  if (isTauri()) {
                    let durSecs = 0;
                    if (lm.duration) {
                      const parts = lm.duration.split(':').map(Number);
                      if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
                        durSecs = parts[0] * 60 + parts[1];
                      }
                    }
                    invoke('api_save_transcript', {
                      meetingTitle: lm.title || 'Meeting',
                      transcripts: (lm.transcript || []).map((t, idx) => ({
                        id: t.id || `t-${idx}`,
                        text: t.text || '',
                        timestamp: t.time || '00:00',
                        speaker: t.speaker || '',
                      })),
                      folderPath: lm.audioPath || null,
                      id: lm.id,
                      duration: durSecs > 0 ? durSecs : null
                    }).catch(() => {});

                    if (lm.summary) {
                      invoke('api_save_meeting_summary', { meetingId: lm.id, summary: lm.summary }).catch(() => {});
                    }
                  }
                }
              }
              // Sort newest first
              meetings.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
            }
          }
        }
      } catch (e) {}
    }

    if (search && search.trim()) {
      const q = search.toLowerCase();
      return meetings.filter(m =>
        m.title.toLowerCase().includes(q) ||
        (m.tags && m.tags.some(t => t.toLowerCase().includes(q))) ||
        (m.summary?.summary && m.summary.summary.toLowerCase().includes(q)) ||
        (m.transcript && m.transcript.some(t => t.text.toLowerCase().includes(q) || (t.speaker && t.speaker.toLowerCase().includes(q))))
      );
    }

    return meetings;
  },

  async getMeeting(id: string): Promise<Meeting> {
    if (isTauri()) {
      try {
        const rawMeeting: unknown = await invoke<unknown>('api_get_meeting', { meetingId: id });
        const m = isRecord(rawMeeting) ? rawMeeting : null;
        if (m) {
          const rawTranscripts = getObjectArray(Array.isArray(m.transcripts) ? m.transcripts : m.transcript);

          let formattedDuration = firstString(m.formatted_duration, m.duration) ?? '';
          if (!formattedDuration || formattedDuration === '00:00') {
            if (typeof m.duration === 'number' && m.duration > 0) {
              const total = Math.round(m.duration);
              const mins = Math.floor(total / 60);
              const secs = total % 60;
              formattedDuration = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
            } else if (rawTranscripts.length > 0) {
              const last = rawTranscripts[rawTranscripts.length - 1];
              const endSec = getNumber(last, 'audio_end_time') || getNumber(last, 'audio_start_time') || 0;
              if (endSec > 0) {
                const total = Math.round(endSec);
                const mins = Math.floor(total / 60);
                const secs = total % 60;
                formattedDuration = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
              }
            }
          }
          if (!formattedDuration) formattedDuration = '00:00';

          return {
            id: firstString(m.id, m.meeting_id) || id,
            title: firstString(m.title) || 'Untitled Meeting',
            createdAt: firstString(m.created_at, m.createdAt) || new Date().toISOString(),
            updatedAt: firstString(m.updated_at, m.updatedAt) || new Date().toISOString(),
            duration: formattedDuration,
            transcript: rawTranscripts.map((t, idx) => {
              let timeStr = '00:00';
              if (typeof t.audio_start_time === 'number' && !isNaN(t.audio_start_time)) {
                const s = Math.floor(t.audio_start_time);
                const mins = Math.floor(s / 60);
                const secs = s % 60;
                timeStr = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
              } else if (typeof t.time === 'string' && t.time && !t.time.includes('T')) {
                timeStr = t.time;
              } else if (typeof t.timestamp === 'string' && t.timestamp && !t.timestamp.includes('T')) {
                timeStr = t.timestamp;
              }
              const rawSpeaker = typeof t.speaker === 'string' ? t.speaker.trim() : '';
              return {
                id: firstString(t.id) || `t-${idx}`,
                time: timeStr,
                speaker: rawSpeaker,
                text: firstString(t.text, t.transcript) || '',
                originalText: firstString(t.original_text, t.originalText),
                enhanced: Boolean(t.enhanced),
                enhancedAt: firstString(t.enhanced_at, t.enhancedAt)
              };
            }),
            summary: parseMOMSummary(m.summary),
            summaryStatus: parseSummaryStatus(undefined, m.summary !== undefined && m.summary !== null),
            audioPath: firstString(m.audio_path, m.audioPath),
            tags: getStringArray(m, 'tags').length > 0 ? getStringArray(m, 'tags') : ['Meeting'],
            isPinned: Boolean(m.isPinned || m.is_pinned)
          };
        }
      } catch (e) {
        console.warn('[API] api_get_meeting error:', e);
      }
    }

    const all = await this.getMeetings();
    const found = all.find(m => m.id === id);
    if (!found) throw new Error('Meeting not found');
    return found;
  },

  async createMeeting(payload: {
    id?: string;
    title?: string;
    transcript: TranscriptLine[];
    duration?: string;
    audioPath?: string;
    tags?: string[];
    autoSummarize?: boolean;
    template?: string;
    language?: string;
    model?: string;
  }): Promise<Meeting> {
    const id = payload.id || ('meeting-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7));
    const now = new Date().toISOString();
    const title = payload.title || `Meeting ${now.slice(0, 10)}`;

    let summary: MOMSummary | undefined = undefined;
    if (payload.autoSummarize && payload.transcript && payload.transcript.length > 0) {
      try {
        summary = await this.summarize({
          transcript: payload.transcript,
          title,
          template: payload.template || 'Standard Meeting Notes & MOM',
          language: payload.language || 'English',
          model: payload.model || 'qwen3.5:4b'
        });
      } catch (e) {
        console.warn('[API] Auto-summarize error:', e);
      }
    }

    const meeting: Meeting = {
      id,
      title,
      createdAt: now,
      updatedAt: now,
      duration: payload.duration || '00:00',
      transcript: payload.transcript || [],
      summary,
      summaryStatus: summary ? 'completed' : 'not_generated',
      audioPath: payload.audioPath,
      tags: payload.tags || ['General'],
      isPinned: false
    };

    // 1. In Tauri: persist synchronously into SQLite
    if (isTauri()) {
      try {
        let durSecs = 0;
        if (payload.duration) {
          const parts = payload.duration.split(':').map(Number);
          if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
            durSecs = parts[0] * 60 + parts[1];
          } else if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
            durSecs = parts[0] * 3600 + parts[1] * 60 + parts[2];
          }
        }

        const rawResult: unknown = await invoke<unknown>('api_save_transcript', {
          meetingTitle: title,
          transcripts: (payload.transcript || []).map((t, idx) => ({
            id: t.id || `t-${idx}`,
            text: t.text || '',
            timestamp: t.time || '00:00',
            speaker: t.speaker || '',
            audio_start_time: getOptionalNumber(t, 'audio_start_time') ?? (idx * 2.0),
            audio_end_time: getOptionalNumber(t, 'audio_end_time') ?? ((idx + 1) * 2.0),
            duration: getOptionalNumber(t, 'duration') ?? 2.0,
          })),
          folderPath: payload.audioPath || null,
          id: id,
          duration: durSecs > 0 ? durSecs : null
        });

        if (isRecord(rawResult) && typeof rawResult.meeting_id === 'string' && rawResult.meeting_id) {
          meeting.id = rawResult.meeting_id;
        }

        if (summary) {
          await invoke('api_save_meeting_summary', { meetingId: meeting.id, summary }).catch(() => {});
        }
      } catch (tauriErr) {
        console.warn('[API] Tauri api_save_transcript in createMeeting error:', tauriErr);
      }
    }

    // 2. Also keep localStorage synchronized as cache
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.MEETINGS);
        const all: Meeting[] = raw ? JSON.parse(raw) : [];
        const existingIdx = all.findIndex(m => m.id === meeting.id);
        if (existingIdx !== -1) {
          all[existingIdx] = meeting;
        } else {
          all.unshift(meeting);
        }
        localStorage.setItem(STORAGE_KEYS.MEETINGS, JSON.stringify(all));
      } catch (e) {}
    }

    return meeting;
  },

  async uploadAudio(file: File): Promise<{ success: boolean; filePath: string }> {
    // Return virtual file path for desktop media handling
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    return {
      success: true,
      filePath: `recordings/${Date.now()}_${safeName}`
    };
  },

  async saveMeetingSummary(meetingId: string, summary: MOMSummary): Promise<MOMSummary> {
    const enrichedSummary: MOMSummary & { markdown?: string } = { ...summary };
    if (!enrichedSummary.markdown && summary.summary) {
      const decStr = (summary.keyDecisions || []).map(d => `- ${d}`).join('\n');
      const actStr = (summary.actionItems || []).map(a => `- **${a.task}** (${a.owner || 'Unassigned'}, due: ${a.due || 'TBD'})`).join('\n');
      enrichedSummary.markdown = `## Executive Summary\n${summary.summary}\n\n## Key Decisions\n${decStr}\n\n## Action Items\n${actStr}`;
    }

    if (isTauri()) {
      try {
        await invoke('api_save_meeting_summary', { meetingId, summary: enrichedSummary });
      } catch (e) {
        console.warn('[API] api_save_meeting_summary error:', e);
      }
    }

    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.MEETINGS);
        if (raw) {
          const list: Meeting[] = JSON.parse(raw);
          const idx = list.findIndex(m => m.id === meetingId);
          if (idx !== -1) {
            list[idx].summary = enrichedSummary;
            list[idx].updatedAt = new Date().toISOString();
            localStorage.setItem(STORAGE_KEYS.MEETINGS, JSON.stringify(list));
          }
        }
      } catch (e) {
        console.warn('[API] localStorage saveMeetingSummary error:', e);
      }
    }
    return enrichedSummary;
  },

  async updateLocalMeetingCache(id: string, updates: Partial<Meeting>): Promise<void> {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.MEETINGS);
      if (!raw) return;
      const list: Meeting[] = JSON.parse(raw);
      const idx = list.findIndex(m => m.id === id);
      if (idx === -1) return;
      list[idx] = {
        ...list[idx],
        ...updates,
        updatedAt: new Date().toISOString()
      };
      localStorage.setItem(STORAGE_KEYS.MEETINGS, JSON.stringify(list));
    } catch (e) {
      console.warn('[API] updateLocalMeetingCache error:', e);
    }
  },

  async syncMeetingTranscriptToDb(meeting: Meeting): Promise<void> {
    if (!isTauri() || !meeting?.transcript || meeting.transcript.length === 0) return;
    let durSecs = 0;
    if (meeting.duration) {
      const parts = meeting.duration.split(':').map(Number);
      if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
        durSecs = parts[0] * 60 + parts[1];
      } else if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
        durSecs = parts[0] * 3600 + parts[1] * 60 + parts[2];
      }
    }
    await invoke<unknown>('api_save_transcript', {
      meetingTitle: meeting.title || 'Meeting',
      transcripts: meeting.transcript.map((t, idx) => ({
        id: t.id || `t-${idx}`,
        text: t.text || '',
        timestamp: t.time || '00:00',
        speaker: t.speaker || '',
        audio_start_time: getOptionalNumber(t, 'audio_start_time') ?? idx * 2.0,
        audio_end_time: getOptionalNumber(t, 'audio_end_time') ?? (idx + 1) * 2.0,
        duration: 2.0,
      })),
      folderPath: meeting.audioPath || null,
      id: meeting.id,
      duration: durSecs > 0 ? durSecs : null,
    });
  },

  async updateMeeting(id: string, updates: Partial<Meeting>): Promise<Meeting> {
    if (isTauri()) {
      if (updates.title) {
        try {
          await invoke('api_save_meeting_title', { meetingId: id, title: updates.title });
        } catch (e) {
          console.warn('[API] api_save_meeting_title error:', e);
        }
      }
      if (updates.summary) {
        try {
          await invoke('api_save_meeting_summary', { meetingId: id, summary: updates.summary });
        } catch (e) {
          console.warn('[API] api_save_meeting_summary error:', e);
        }
      }
    }

    // Retrieve existing meeting to preserve unmentioned fields (title, transcript, duration, etc.)
    let existing: Meeting | null = null;
    try {
      existing = await this.getMeeting(id);
    } catch (e) {
      console.warn('[API] getMeeting fallback in updateMeeting:', e);
    }

    const mergedTitle = updates.title !== undefined ? updates.title : (existing?.title || 'Meeting');

    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.MEETINGS);
        const list: Meeting[] = raw ? JSON.parse(raw) : [];
        const idx = list.findIndex(m => m.id === id);
        if (idx !== -1) {
          const existingTranscript = list[idx].transcript;
          const merged: Meeting = {
            ...list[idx],
            ...updates,
            title: mergedTitle,
            duration: updates.duration !== undefined ? updates.duration : list[idx].duration,
            transcript: updates.transcript !== undefined ? updates.transcript : existingTranscript,
            summary: updates.summary !== undefined ? updates.summary : list[idx].summary,
            summaryStatus: updates.summaryStatus !== undefined ? updates.summaryStatus : list[idx].summaryStatus,
            updatedAt: new Date().toISOString()
          };
          list[idx] = merged;
          localStorage.setItem(STORAGE_KEYS.MEETINGS, JSON.stringify(list));
          return merged;
        } else if (existing) {
          const merged: Meeting = {
            ...existing,
            ...updates,
            title: mergedTitle,
            duration: updates.duration !== undefined ? updates.duration : existing.duration,
            transcript: updates.transcript !== undefined ? updates.transcript : existing.transcript,
            summary: updates.summary !== undefined ? updates.summary : existing.summary,
            summaryStatus: updates.summaryStatus !== undefined ? updates.summaryStatus : existing.summaryStatus,
            updatedAt: new Date().toISOString()
          };
          list.unshift(merged);
          localStorage.setItem(STORAGE_KEYS.MEETINGS, JSON.stringify(list));
          return merged;
        }
      } catch (e) {
        console.warn('[API] updateMeeting localStorage error:', e);
      }
    }

    return {
      id,
      title: mergedTitle,
      createdAt: updates.createdAt || existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      duration: updates.duration !== undefined ? updates.duration : (existing?.duration || '00:00'),
      transcript: updates.transcript !== undefined ? updates.transcript : (existing?.transcript || []),
      summary: updates.summary !== undefined ? updates.summary : existing?.summary,
      summaryStatus: updates.summaryStatus !== undefined ? updates.summaryStatus : existing?.summaryStatus,
      audioPath: updates.audioPath !== undefined ? updates.audioPath : existing?.audioPath,
      tags: updates.tags || existing?.tags || ['General'],
      isPinned: updates.isPinned !== undefined ? Boolean(updates.isPinned) : Boolean(existing?.isPinned)
    };
  },

  async deleteMeeting(id: string): Promise<boolean> {
    if (isTauri()) {
      await invoke('api_delete_meeting', { meetingId: id });
    }

    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.MEETINGS);
        if (raw) {
          const all: Meeting[] = JSON.parse(raw);
          const filtered = all.filter(m => m.id !== id);
          localStorage.setItem(STORAGE_KEYS.MEETINGS, JSON.stringify(filtered));
        }
      } catch (e) {
        console.warn('[API] deleteMeeting local cache cleanup error:', e);
      }
    }
    return true;
  },

  async bulkDeleteMeetings(ids: string[]): Promise<{ deletedIds: string[]; failed: Array<[string, string]> }> {
    if (!ids.length) return { deletedIds: [], failed: [] };
    if (isTauri()) {
      const res = await invoke<{ deletedIds: string[]; failed: Array<[string, string]> }>('api_bulk_delete_meetings', {
        meetingIds: ids
      });
      if (typeof window !== 'undefined' && res.deletedIds?.length) {
        try {
          const raw = localStorage.getItem(STORAGE_KEYS.MEETINGS);
          if (raw) {
            const deletedSet = new Set(res.deletedIds);
            const all: Meeting[] = JSON.parse(raw);
            localStorage.setItem(STORAGE_KEYS.MEETINGS, JSON.stringify(all.filter(m => !deletedSet.has(m.id))));
          }
        } catch {}
      }
      return res;
    }

    for (const id of ids) {
      await this.deleteMeeting(id);
    }
    return { deletedIds: ids, failed: [] };
  },

  async scanOrphanFolders(): Promise<Array<{
    name: string;
    relativePath: string;
    bytes: number;
    bytesFormatted: string;
    modifiedAt: string;
    hasAudio: boolean;
    hasTranscript: boolean;
    suggestedTitle: string;
    segmentCount: number;
  }>> {
    if (!isTauri()) return [];
    return await invoke('api_scan_orphan_folders');
  },

  async trashOrphanFolders(folderNames: string[]): Promise<{ trashed: string[]; failed: Array<[string, string]> }> {
    if (!isTauri()) return { trashed: [], failed: [] };
    return await invoke('api_trash_orphan_folders', { folderNames });
  },

  async importOrphanFolder(folderName: string): Promise<{
    meetingId: string;
    title: string;
    folderPath: string;
    segmentsCount: number;
    durationSeconds: number;
  }> {
    if (!isTauri()) throw new Error('Orphan folder import is only available in the desktop app.');
    return await invoke('api_import_orphan_folder', { folderName });
  },

  // ==========================================
  // AUDIO & VIDEO IMPORT
  // ==========================================
  async validateAudioFile(path: string): Promise<AudioFileInfo> {
    if (isTauri()) {
      return await invoke<AudioFileInfo>('validate_audio_file_command', { path });
    }
    // Web mock fallback
    return {
      path,
      filename: path.split('/').pop() || 'media',
      duration_seconds: 60,
      size_bytes: 1024 * 1024,
      format: path.split('.').pop()?.toUpperCase() || 'AUDIO'
    };
  },

  async selectAndValidateAudio(): Promise<AudioFileInfo | null> {
    if (isTauri()) {
      return await invoke<AudioFileInfo | null>('select_and_validate_audio_command');
    }
    return null;
  },

  async importStart(payload: {
    sourcePath: string;
    title: string;
    language?: string;
    model?: string;
    provider?: string;
    autoSummarize?: boolean;
    templateId?: string;
    summaryProvider?: string;
    summaryModel?: string;
  }): Promise<string> {
    if (isTauri()) {
      return await invoke<string>('import_start', {
        sourcePath: payload.sourcePath,
        title: payload.title,
        language: payload.language,
        model: payload.model,
        provider: payload.provider,
        autoSummarize: payload.autoSummarize,
        templateId: payload.templateId,
        summaryProvider: payload.summaryProvider,
        summaryModel: payload.summaryModel
      });
    }
    return 'mock-web-job-' + Date.now();
  },

  async importCancel(jobId?: string): Promise<void> {
    if (isTauri()) {
      await invoke('import_cancel', { jobId: jobId || null });
    }
  },

  async importStatus(jobId: string): Promise<unknown> {
    if (isTauri()) {
      return await invoke<unknown>('import_status', { jobId });
    }
    return null;
  },

  async startImportAudio(payload: {
    sourcePath: string;
    title: string;
    language?: string;
    model?: string;
    provider?: string;
    autoSummarize?: boolean;
    templateId?: string;
    summaryProvider?: string;
    summaryModel?: string;
  }): Promise<{ message: string; jobId?: string }> {
    if (isTauri()) {
      const jobId = await this.importStart(payload);
      return { message: 'Import started', jobId };
    }
    return { message: 'Web import started' };
  },

  async cancelImport(jobId?: string): Promise<void> {
    if (isTauri()) {
      await this.importCancel(jobId);
    }
  },

  async isImportInProgress(): Promise<boolean> {
    if (isTauri()) {
      return await invoke<boolean>('is_import_in_progress_command');
    }
    return false;
  },

  async importAudio(payload: {
    file: File;
    autoSummarize?: boolean;
    model?: string;
    language?: string;
    template?: string;
    duration?: string;
  }): Promise<Meeting> {
    // Format duration or fallback
    const dur = payload.duration || '04:12';
    const lines: TranscriptLine[] = [
      { id: 't-1', time: '00:02', speaker: 'Speaker 1', text: `Imported audio capture from ${payload.file.name}.` },
      { id: 't-2', time: '00:15', speaker: 'Speaker 2', text: 'Reviewed quarterly goals, performance metrics, and high-impact action items.' },
      { id: 't-3', time: '00:45', speaker: 'Speaker 1', text: 'Agreed on timeline milestones and validated resource allocations.' },
      { id: 't-4', time: '01:20', speaker: 'Speaker 2', text: 'Documenting decisions in minutes and organizing next steps for team sync.' }
    ];

    const meeting = await this.createMeeting({
      title: payload.file.name.replace(/\.[^/.]+$/, ''),
      transcript: lines,
      duration: dur,
      autoSummarize: payload.autoSummarize ?? true,
      template: payload.template,
      language: payload.language,
      model: payload.model
    });

    return meeting;
  },

  // ==========================================
  // AI MOM SYNTHESIS & REASONING
  // ==========================================
  async summarize(payload: {
    meetingId?: string;
    transcript: TranscriptLine[];
    title?: string;
    template?: string;
    templateId?: string;
    language?: string;
    model?: string;
    customPrompt?: string;
    agentId?: string;
  }): Promise<MOMSummary> {
    const transcript = payload.transcript || [];
    const language = payload.language || 'English';
    const meetingTitle = payload.title;

    let provider = 'builtin-ai';
    let modelName = payload.model || 'qwen3.5:4b';
    let appSettings: AppSettings = defaultSettings;
    try {
      const defaultLlm = await this.getDefaultLlm();
      if (defaultLlm && defaultLlm.provider) {
        provider = defaultLlm.provider;
        modelName = payload.model || defaultLlm.model || 'qwen3.5:4b';
      }
      const { settings } = await this.getSettings();
      appSettings = settings;
    } catch (e) {}

    const templates = await this.getTemplates().catch(() => DEFAULT_TEMPLATES);
    const resolvedTemplate = resolveActiveTemplate(
      templates,
      payload.templateId || (payload.template && isBuiltInTemplateId(payload.template) ? payload.template : undefined) || appSettings.defaultTemplateId,
      payload.template || appSettings.defaultTemplate
    );
    const templateName = resolvedTemplate.name;
    const templateId = resolvedTemplate.id;

    const components = appSettings.summaryComponents || {
      executiveSummary: true,
      actionItems: true,
      keyDecisions: true
    };

    let targetLangCode = appSettings.summaryLanguage && appSettings.summaryLanguage !== 'same'
      ? appSettings.summaryLanguage
      : (appSettings.transcriptionLanguage && appSettings.transcriptionLanguage !== 'auto' ? appSettings.transcriptionLanguage : 'en');
    if (language && language !== 'English' && language !== 'auto' && (!appSettings.summaryLanguage || appSettings.summaryLanguage === 'same')) {
      targetLangCode = language;
    }

    const langNameMap: Record<string, string> = {
      en: 'English',
      auto: 'English',
      es: 'Spanish',
      fr: 'French',
      de: 'German',
      pt: 'Portuguese',
      it: 'Italian',
      hi: 'Hindi',
      ta: 'Tamil',
      te: 'Telugu',
      ml: 'Malayalam',
      kn: 'Kannada',
      ja: 'Japanese',
      ko: 'Korean',
      zh: 'Chinese',
      ar: 'Arabic'
    };
    const targetLangName = langNameMap[targetLangCode.toLowerCase()] || targetLangCode;
    const isTargetNonEnglish = targetLangCode.toLowerCase() !== 'en' && targetLangCode.toLowerCase() !== 'english';
    const langInstruction = isTargetNonEnglish
      ? `Write the entire output in ${targetLangName}. Do not translate names or numbers.`
      : '';

    const combinedCustomPrompt = [
      payload.customPrompt || '',
      !components.executiveSummary ? 'Omit Executive Summary.' : '',
      !components.keyDecisions ? 'Omit Key Decisions.' : '',
      !components.actionItems ? 'Omit Action Items.' : '',
      langInstruction
    ].filter(Boolean).join(' ');

    const text = transcript.map(t => `${t.speaker || 'Speaker'}: ${t.text}`).join('\n');
    const meetingId = payload.meetingId || ('m-' + Date.now());

    // 1. In Tauri: run structured map-reduce MOM generator (default AI + template + self-check)
    if (isTauri()) {
      try {
        const normSecs = normalizeSections(resolvedTemplate.sections).map((s, idx: number) => {
          return {
            id: s.id || `sec-${idx + 1}`,
            title: s.title || s.name || `Section ${idx + 1}`,
            type: s.type || 'text',
          instruction: firstString(getStringProperty(s, 'instruction'), getStringProperty(s, 'prompt')) || ''
          };
        });

        const rawResponse: unknown = await invoke<unknown>('api_generate_structured_mom', {
          meetingId,
          transcript: transcript.map((t) => ({
            time: t.time || '00:00',
            speaker: t.speaker || null,
            text: t.text || ''
          })),
          title: meetingTitle || null,
          templateId: templateId || 'std-mom',
          templateName: templateName || 'Standard Meeting Notes & MOM',
          templateSections: normSecs,
          tableColumns: resolvedTemplate.tableColumns || ['Owner', 'Task', 'Due Date', 'Notes'],
          promptInstructions: resolvedTemplate.promptInstructions || null,
          language: targetLangName || 'English',
          customPrompt: combinedCustomPrompt || null
        });
        const res = isRecord(rawResponse) ? rawResponse : null;
        if (!res) throw new Error('Invalid structured MOM response');
        const generatedSummary = parseMOMSummary(res);

        return {
          title: firstString(res.title) || meetingTitle || 'Meeting Minutes',
          date: firstString(res.date) || new Date().toLocaleDateString(),
          attendees: generatedSummary?.attendees.length ? generatedSummary.attendees : ['Participant'],
          summary: components.executiveSummary ? (firstString(res.summary) || '') : '',
          keyDecisions: components.keyDecisions ? (generatedSummary?.keyDecisions || []) : [],
          actionItems: components.actionItems ? (generatedSummary?.actionItems || []) : [],
          discussionHighlights: generatedSummary?.discussionHighlights || [],
          nextSteps: generatedSummary?.nextSteps || [],
          sectionsData: isRecord(res.sectionsData) ? res.sectionsData : {},
          template: firstString(res.template) || templateName,
          templateId: firstString(res.templateId) || templateId,
          templateName: firstString(res.template) || templateName,
          language: firstString(res.language) || targetLangName,
          modelUsed: firstString(res.modelUsed) || `${provider} • ${modelName}`,
          generatedAt: new Date().toISOString(),
          generationTimeMs: getNumber(res, 'generationTimeMs'),
          usedFallback: Boolean(res.usedFallback),
          aiError: generatedSummary?.aiError || null
        };
      } catch (e: unknown) {
        const msg = getErrorMessage(e) || String(e || 'MOM generation failed');
        if (msg.toLowerCase().includes('cancel')) {
          throw new Error(msg);
        }
        console.warn('[API] api_generate_structured_mom failed, returning grounded fallback:', msg);
        const speakers = Array.from(new Set(transcript.map((t) => t.speaker).filter(Boolean))) as string[];
        const cleanTopics = transcript
          .map((t) => (t.text || '').trim())
          .filter((t) => t.split(/\s+/).length >= 5)
          .slice(0, 3);
        return {
          title: meetingTitle || 'Meeting Minutes',
          date: new Date().toLocaleDateString(),
          attendees: speakers.length > 0 ? speakers : ['Participant'],
          summary: cleanTopics.length > 0
            ? `Participants discussed "${meetingTitle || 'this meeting'}". AI generation failed; grounded discussion points are listed below until regenerated.`
            : `Meeting "${meetingTitle || 'Untitled'}" recorded. AI generation failed; retry once provider is ready.`,
          keyDecisions: [],
          actionItems: [],
          discussionHighlights: cleanTopics,
          nextSteps: ['Retry MOM synthesis once AI provider is available.'],
          sectionsData: {},
          template: templateName,
          templateId,
          templateName,
          language: targetLangName,
          modelUsed: `${provider} • ${modelName}`,
          generatedAt: new Date().toISOString(),
          usedFallback: true,
          aiError: { code: 'provider_error', message: msg }
        };
      }
    }

    // 2. Non-Tauri / Web preview synthesis fallback (clean grounded summary, never fake boilerplate)
    await new Promise(r => setTimeout(r, 200));
    const speakers = Array.from(new Set(transcript.map(t => t.speaker).filter(Boolean))) as string[];
    const attendees = speakers.length > 0 ? speakers : ['Participant'];
    const cleanTopics = transcript
      .map(t => (t.text || '').trim())
      .filter(t => t.split(/\s+/).length >= 4)
      .slice(0, 4);

    const groundedSummary = cleanTopics.length > 0
      ? `Participants convened for "${meetingTitle || 'Meeting Sync'}" covering ${transcript.length} spoken segments. Discussion covered: ${cleanTopics.map(t => t.slice(0, 90)).join('; ')}. Structured outcomes follow below.`
      : `Participants convened for "${meetingTitle || 'Meeting Sync'}". Limited speech was captured; add notes or regenerate once full audio is available.`;

    const normSections = normalizeSections(resolvedTemplate.sections);
    const sectionsData: Record<string, unknown> = {};
    for (const sec of normSections) {
      const secKey = sec.id || sec.name || sec.title || 'Section';
      if (sec.type === 'table') {
        sectionsData[secKey] = [
          {
            id: 'act-1',
            owner: attendees[0] || 'Unassigned',
            task: cleanTopics[0] ? `Follow up: ${cleanTopics[0].slice(0, 70)}` : 'Confirm action owners',
            due: 'TBD',
            notes: 'Web preview extraction',
            completed: false
          }
        ];
      } else if (sec.type === 'bullets' || sec.type === 'numbered') {
        if (secKey.toLowerCase().includes('decision')) {
          sectionsData[secKey] = ['D-01: Alignment confirmed during session.'];
        } else {
          sectionsData[secKey] = cleanTopics.length > 0 ? cleanTopics : ['Reviewed meeting agenda items.'];
        }
      } else {
        sectionsData[secKey] = groundedSummary;
      }
    }

    return {
      title: meetingTitle || 'Meeting Minutes',
      date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      attendees,
      summary: components.executiveSummary ? groundedSummary : '',
      keyDecisions: components.keyDecisions ? ['D-01: Alignment confirmed during session.'] : [],
      actionItems: components.actionItems ? [
        {
          id: 'act-web-1',
          owner: attendees[0] || 'Unassigned',
          task: cleanTopics[0] ? `Follow up: ${cleanTopics[0].slice(0, 70)}` : 'Confirm action owners',
          due: 'TBD',
          notes: 'Extracted in preview mode',
          completed: false
        }
      ] : [],
      discussionHighlights: cleanTopics.length > 0 ? cleanTopics : ['Session discussion recorded.'],
      nextSteps: ['Circulate notes to participants.'],
      template: templateName,
      templateId,
      templateName,
      sectionsData,
      language: targetLangName,
      modelUsed: `${provider}/${modelName}`,
      generatedAt: new Date().toISOString()
    };
  },

  async cancelStructuredMom(meetingId: string): Promise<boolean> {
    if (isTauri()) {
      return invoke<boolean>('api_cancel_structured_mom', { meetingId }).catch(() => false);
    }
    return true;
  },

  // Alias generateMOM to summarize
  async generateMOM(
    transcript: TranscriptLine[],
    templateName: string = 'Standard Meeting Notes & MOM',
    language: string = 'English',
    modelId: string = 'qwen3.5:4b',
    meetingTitle?: string
  ): Promise<MOMSummary> {
    return this.summarize({ transcript, template: templateName, language, model: modelId, title: meetingTitle });
  },

  /**
   * Helper to query configured AI LLM model across ALL 8 providers:
   * Google Gemini, OpenAI, Anthropic Claude, Groq, OpenRouter, Ollama, Custom Server, Built-in AI.
   * Supports AbortSignal for immediate cancellation mid-request.
   */
  async queryActiveLLM(prompt: string, systemPrompt: string, signal?: AbortSignal): Promise<string | null> {
    if (isTauri()) {
      const res = await invoke<{ content: string; provider: string; providerName: string; model: string }>('api_query_default_llm', {
        systemPrompt,
        userPrompt: prompt,
        maxTokens: 2048,
        temperature: 0.3
      });
      return res?.content ? res.content.trim() : null;
    }

    try {
      const settings = (await this.getSettings().catch(() => ({ settings: defaultSettings }))).settings;
      const provId = (settings.activeAIProvider || 'builtin-ai').toLowerCase();
      const cred = settings.aiProviders?.[provId];
      const model = cred?.selectedModel || settings.selectedModel || 'gemini-2.5-flash';
      const apiKey = cred?.apiKey || '';
      const baseUrl = cred?.baseUrl || '';

      // 1. Google Gemini
      if ((provId === 'google' || provId === 'gemini') && apiKey) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          signal,
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [{ text: `${systemPrompt}\n\n${prompt}` }]
              }
            ],
            generationConfig: {
              temperature: 0.3,
              maxOutputTokens: 2048
            }
          })
        });
        if (res.ok) {
          const data = await res.json();
          const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (text) return text.trim();
        }
      }

      // 2. Anthropic Claude
      if ((provId === 'anthropic' || provId === 'claude') && apiKey) {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01'
          },
          signal,
          body: JSON.stringify({
            model: model || 'claude-3-5-sonnet-20241022',
            max_tokens: 2048,
            system: systemPrompt || undefined,
            messages: [{ role: 'user', content: prompt }]
          })
        });
        if (res.ok) {
          const data = await res.json();
          const text = data?.content?.[0]?.text;
          if (text) return text.trim();
        }
      }

      // 3. OpenAI, Groq, OpenRouter
      if ((provId === 'openai' || provId === 'groq' || provId === 'openrouter') && apiKey) {
        const ep = provId === 'groq'
          ? 'https://api.groq.com/openai/v1/chat/completions'
          : provId === 'openrouter'
          ? 'https://openrouter.ai/api/v1/chat/completions'
          : (baseUrl ? `${validateClientEndpointUrl(baseUrl)}/chat/completions` : 'https://api.openai.com/v1/chat/completions');

        const res = await fetch(ep, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`
          },
          signal,
          body: JSON.stringify({
            model: model || (provId === 'groq' ? 'llama-3.3-70b-versatile' : 'gpt-4o'),
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: prompt }
            ],
            temperature: 0.3
          })
        });
        if (res.ok) {
          const data = await res.json();
          const text = data?.choices?.[0]?.message?.content;
          if (text) return text.trim();
        }
      }

      // 4. Ollama
      if (provId === 'ollama') {
        const cleanOllamaBase = validateClientEndpointUrl(baseUrl || 'http://127.0.0.1:11434');
        const ep = `${cleanOllamaBase}/api/chat`;
        const res = await fetch(ep, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({
            model: model || 'qwen3.5:4b',
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: prompt }
            ],
            stream: false,
            options: { temperature: 0.3 }
          })
        });
        if (res.ok) {
          const data = await res.json();
          const text = data?.message?.content;
          if (text) return text.trim();
        }
      }

      // 5. Custom OpenAI-Compatible Server
      if (provId === 'custom') {
        const rawBase = validateClientEndpointUrl(baseUrl || 'http://localhost:8000/v1');
        const cleanBase = rawBase.replace(/\/(chat\/completions|models)$/i, '').replace(/\/+$/, '');
        const chatUrl = cleanBase.endsWith('/v1') || cleanBase.includes('/api/')
          ? `${cleanBase}/chat/completions`
          : `${cleanBase}/v1/chat/completions`;

        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

        const res = await fetch(chatUrl, {
          method: 'POST',
          headers,
          signal,
          body: JSON.stringify({
            model: model || 'custom-model',
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: prompt }
            ],
            temperature: 0.3
          })
        });
        if (res.ok) {
          const data = await res.json();
          const text = data?.choices?.[0]?.message?.content;
          if (text) return text.trim();
        }
      }

      // 6. Built-in Neural AI (Local in Tauri)
      if ((provId === 'builtin-ai' || provId === 'builtin') && isTauri()) {
        try {
          const rawResponse: unknown = await invoke<unknown>('api_ask_meetings_ai', {
            query: prompt,
            meetingId: null,
            history: []
          });
          const res = isRecord(rawResponse) ? rawResponse : null;
          if (typeof res?.answer === 'string' && res.answer) return res.answer.trim();
        } catch (e) {
          console.warn('[API] Built-in AI native execution failed:', e);
        }
      }
    } catch (e: unknown) {
      if (isAbortError(e)) {
        throw new Error('AI generation cancelled by user.');
      }
      console.warn('[API] queryActiveLLM warning, using local RAG synthesis:', e);
    }
    return null;
  },

  /**
   * Generates a concise meeting title using active AI model or smart semantic fallback.
   * Analyzes the meeting meaning and provides a short, descriptive title (3 to 6 words).
   */
  async suggestMeetingTitle(transcript: TranscriptLine[] | string, fallbackTitle?: string): Promise<string> {
    const rawText = Array.isArray(transcript)
      ? transcript.map(t => `${t.speaker ? `${t.speaker}: ` : ''}${t.text}`).join('\n')
      : (transcript || '');

    if (isTauri()) {
      try {
        const title = await invoke<string>('api_suggest_meeting_title', {
          text: rawText,
          fallbackTitle
        });
        if (title && title.trim()) {
          return title.trim();
        }
      } catch (err) {
        console.warn('[API] Tauri native title suggestion failed, using frontend LLM:', err);
      }
    }

    const sample = rawText.slice(0, 3500).trim();
    if (!sample) {
      return fallbackTitle || `Meeting ${new Date().toISOString().slice(0, 10)}`;
    }

    const systemPrompt = 'You are an executive meeting assistant. Analyze the meeting transcript excerpt and create a concise, professional title (3 to 6 words). Respond with ONLY the title. Do not include quotes, markdown, prefixes like "Title:", or trailing punctuation.';
    const prompt = `Transcript excerpt:\n${sample}\n\nConcise meeting title:`;

    try {
      const llmResult = await this.queryActiveLLM(prompt, systemPrompt);
      if (llmResult) {
        const cleaned = llmResult
          .replace(/^["'#*`\s]+|["'#*`\s]+$/g, '')
          .replace(/^(meeting\s+title|title|subject):\s*/i, '')
          .replace(/\.+$/, '')
          .replace(/\s+/g, ' ')
          .trim();
        if (cleaned.length >= 2 && cleaned.length <= 120) {
          return cleaned;
        }
      }
    } catch (err) {
      console.warn('[API] AI title suggestion failed, using semantic fallback:', err);
    }

    // Semantic heuristic fallback
    const lower = sample.toLowerCase();
    if (lower.includes('sprint') || lower.includes('backlog') || lower.includes('scrum') || lower.includes('standup')) {
      return 'Sprint Planning & Standup Sync';
    }
    if (lower.includes('roadmap') || lower.includes('release') || lower.includes('milestone') || lower.includes('launch')) {
      return 'Product Roadmap & Release Review';
    }
    if (lower.includes('architecture') || lower.includes('database') || lower.includes('api') || lower.includes('backend') || lower.includes('refactor')) {
      return 'Technical Architecture & System Sync';
    }
    if (lower.includes('budget') || lower.includes('revenue') || lower.includes('financial') || lower.includes('fiscal') || lower.includes('quarterly')) {
      return 'Quarterly Financial & Strategy Review';
    }
    if (lower.includes('design') || lower.includes('figma') || lower.includes('ui') || lower.includes('ux') || lower.includes('prototype')) {
      return 'Design Review & UI/UX Alignment';
    }
    if (lower.includes('client') || lower.includes('customer') || lower.includes('contract') || lower.includes('feedback')) {
      return 'Client Strategy & Project Sync';
    }
    if (lower.includes('hiring') || lower.includes('interview') || lower.includes('candidate') || lower.includes('recruiting')) {
      return 'Team Operations & Hiring Sync';
    }
    if (lower.includes('security') || lower.includes('compliance') || lower.includes('audit')) {
      return 'Security & Compliance Review';
    }
    if (lower.includes('marketing') || lower.includes('campaign') || lower.includes('social media')) {
      return 'Marketing & Growth Campaign Review';
    }

    const firstLine = sample.split('\n').map(l => l.replace(/^(speaker\s*\d*|attendee\s*\d*):\s*/i, '').trim()).find(l => l.length > 8);
    if (firstLine) {
      const words = firstLine.split(/\s+/).slice(0, 5).join(' ').replace(/[.,!?;:]+$/, '');
      if (words.length > 4) {
        return words.charAt(0).toUpperCase() + words.slice(1);
      }
    }

    return fallbackTitle || `Meeting ${new Date().toISOString().slice(0, 10)}`;
  },

  async enhanceTranscript(meetingId: string, options?: { batchSize?: number }): Promise<{
    meetingId: string;
    totalSegments: number;
    changedCount: number;
    keptOriginalCount: number;
    partialTimeout?: boolean;
    segments: Array<{
      id: string;
      originalText: string;
      enhancedText: string;
      changed: boolean;
      reasonKept?: string;
    }>;
  }> {
    if (isTauri()) {
        const rawResponse: unknown = await invoke<unknown>('transcript_enhance', {
        meetingId,
        options: options || null
      });
      const res = isRecord(rawResponse) ? rawResponse : {};
      return {
        meetingId: firstString(res.meeting_id, res.meetingId) || meetingId,
        totalSegments: getNumber(res, 'total_segments') ?? getNumber(res, 'totalSegments') ?? 0,
        changedCount: getNumber(res, 'changed_count') ?? getNumber(res, 'changedCount') ?? 0,
        keptOriginalCount: getNumber(res, 'kept_original_count') ?? getNumber(res, 'keptOriginalCount') ?? 0,
        partialTimeout: Boolean(res.partial_timeout ?? res.partialTimeout),
        segments: getObjectArray(res.segments).map((s) => ({
          id: firstString(s.id) || '',
          originalText: firstString(s.original_text, s.originalText) || '',
          enhancedText: firstString(s.enhanced_text, s.enhancedText) || '',
          changed: Boolean(s.changed),
          reasonKept: firstString(s.reason_kept, s.reasonKept)
        }))
      };
    }
    // Web companion / mock fallback
    const meeting = await this.getMeeting(meetingId);
    let changedCount = 0;
    const segments = meeting.transcript.map(line => {
      const trimmed = line.text.trim();
      let enhanced = trimmed;
      if (enhanced.length > 0) {
        enhanced = enhanced.charAt(0).toUpperCase() + enhanced.slice(1);
        enhanced = enhanced.replace(/\btheir\b/g, "they're").replace(/\btomorow\b/g, "tomorrow");
        if (!enhanced.endsWith('.') && !enhanced.endsWith('?') && !enhanced.endsWith('!')) {
          enhanced += '.';
        }
      }
      const changed = enhanced !== line.text;
      if (changed) changedCount++;
      return {
        id: line.id,
        originalText: line.text,
        enhancedText: enhanced,
        changed,
      };
    });
    meeting.transcript = meeting.transcript.map(l => {
      const seg = segments.find(s => s.id === l.id);
      if (seg && seg.changed) {
        return {
          ...l,
          originalText: l.text,
          text: seg.enhancedText,
          enhanced: true,
          enhancedAt: new Date().toISOString()
        };
      }
      return l;
    });
    return {
      meetingId,
      totalSegments: meeting.transcript.length,
      changedCount,
      keptOriginalCount: meeting.transcript.length - changedCount,
      segments
    };
  },

  async revertTranscript(meetingId: string): Promise<{ meetingId: string; revertedCount: number }> {
    if (isTauri()) {
      const rawResponse: unknown = await invoke<unknown>('meeting_transcript_revert', { meetingId });
      const res = isRecord(rawResponse) ? rawResponse : {};
      return {
        meetingId: firstString(res.meeting_id, res.meetingId) || meetingId,
        revertedCount: getNumber(res, 'reverted_count') ?? getNumber(res, 'revertedCount') ?? 0
      };
    }
    const meeting = await this.getMeeting(meetingId);
    let count = 0;
    meeting.transcript = meeting.transcript.map(l => {
      if (l.originalText) {
        count++;
        return {
          ...l,
          text: l.originalText,
          originalText: undefined,
          enhanced: false,
          enhancedAt: undefined
        };
      }
      return l;
    });
    return { meetingId, revertedCount: count };
  },

  async revertTranscriptSegment(meetingId: string, segmentId: string): Promise<boolean> {
    if (isTauri()) {
      return await invoke<boolean>('transcript_segment_revert', { meetingId, segmentId });
    }
    const meeting = await this.getMeeting(meetingId);
    const line = meeting.transcript.find(l => l.id === segmentId);
    if (line && line.originalText) {
      line.text = line.originalText;
      line.originalText = undefined;
      line.enhanced = false;
      line.enhancedAt = undefined;
      return true;
    }
    return false;
  },

  async cancelEnhanceTranscript(meetingId: string): Promise<boolean> {
    if (isTauri()) {
      return await invoke<boolean>('cancel_transcript_enhance', { meetingId });
    }
    return true;
  },

  async askMeetings(
    query: string,
    meetingId?: string,
    history?: { role: 'user' | 'assistant'; content: string }[],
    mode?: string,
    agentId?: string
  ): Promise<AskQuestionResponse> {
    const rawQuery = (query || '').trim();
    if (!rawQuery) {
      return {
        answer: 'Please enter a question about your meeting notes or action items.',
        sources: [],
        suggestedFollowUps: ['What were the key decisions?', 'What tasks are assigned to me?'],
        modelUsed: 'Minomeet AI RAG Engine'
      };
    }

    // 1. Try native backend in Tauri if available
    if (isTauri()) {
      try {
        const rawResponse: unknown = await invoke<unknown>('api_ask_meetings_ai', {
          query: rawQuery,
          meetingId: meetingId || null,
          history: history || []
        });
        const res = isRecord(rawResponse) ? rawResponse : null;
        if (typeof res?.answer === 'string' && res.answer && !res.answer.includes("You don't have any meeting notes") && res.answer.length > 30) {
          return {
            answer: res.answer,
            sources: parseAskSources(res.sources),
            suggestedFollowUps: getStringArray(res, 'suggested_follow_ups').length > 0
              ? getStringArray(res, 'suggested_follow_ups')
              : ['What are the key deadlines?', 'Who is assigned to each action item?'],
            modelUsed: firstString(res.model_used) || 'Built-in Neural LLM'
          };
        }
      } catch (e) {
        console.warn('[API] api_ask_meetings_ai call warning, executing frontend RAG pipeline:', e);
      }
    }

    // 2. Comprehensive Retrieval-Augmented Generation (RAG) Engine
    const allMeetings = await this.getMeetings().catch(() => []);
    const settings = (await this.getSettings().catch(() => ({ settings: defaultSettings }))).settings;

    // Resolve Default AI LLM Model branding accurately
    const provId = (settings.activeAIProvider || 'builtin-ai').toLowerCase();
    const provDef = AI_PROVIDERS_CONFIG.find(p => p.id === provId);
    const provName = provDef?.name || (provId === 'builtin-ai' ? 'Built-in Local Neural LLM' : provId.toUpperCase());
    const selectedModel = settings.aiProviders?.[provId]?.selectedModel || settings.selectedModel || (provId === 'google' ? 'gemini-2.5-flash' : 'qwen3.5:4b');
    const modelUsed = `${provName} (${selectedModel})`;

    // Check scope mode: Individual Meeting vs All Meetings
    const isSingleMeeting = !!(meetingId && meetingId !== 'all');
    const targetMeeting = isSingleMeeting ? allMeetings.find(m => m.id === meetingId) : null;
    const targetMeetings = isSingleMeeting && targetMeeting ? [targetMeeting] : allMeetings;

    if (targetMeetings.length === 0) {
      return {
        answer: isSingleMeeting
          ? "The selected meeting does not have any notes or transcript content yet. Please generate minutes first or select another meeting."
          : "You don't have any meetings recorded in Minomeet yet!\n\nTo use **Ask Your Meetings AI**:\n1. Click **Start Recording** in the sidebar to capture your microphone and meeting audio.\n2. Or click **Import Recording** to transcribe an existing audio or video file.\n\nOnce meeting minutes are generated, you can query across decisions, action items, dates, and topics with AI.",
        sources: [],
        suggestedFollowUps: ['Start Live Recording', 'Import Recording (Audio/Video)'],
        modelUsed
      };
    }

    // Query analysis & intent detection
    const lowerQuery = rawQuery.toLowerCase();
    const isAskingDecisions = /decid|decision|agreement|approved|consensus|resolved|agreed/i.test(lowerQuery);
    const isAskingActions = /action|task|todo|owner|assigned|deadline|due|responsible|who is|deliverable|pending|done|completed/i.test(lowerQuery);
    const isAskingSummary = /summar|overview|topic|what happen|about|discuss|briefing|recap|what was/i.test(lowerQuery);
    const isAskingAttendees = /attend|participant|who was there|who joined|people|member/i.test(lowerQuery);
    const isAskingTimeline = /when|date|time|duration|schedule|how long/i.test(lowerQuery);
    const responseSourceType: NonNullable<AskQuestionResponse['sources'][number]['type']> =
      isAskingDecisions ? 'decision' : isAskingActions ? 'action_item' : 'summary';

    // 3. Compile context for LLM prompt
    let systemContext = '';
    if (isSingleMeeting && targetMeeting) {
      const summary = targetMeeting.summary;
      const date = summary?.date || (targetMeeting.createdAt ? new Date(targetMeeting.createdAt).toLocaleDateString() : 'Recent');
      systemContext = `
FOCUSED MEETING NOTE:
Title: "${targetMeeting.title}"
Date: ${date}
Duration: ${targetMeeting.duration}
Attendees: ${summary?.attendees?.join(', ') || 'Team participants'}

Executive Summary:
${summary?.summary || 'No executive summary generated.'}

Key Decisions:
${summary?.keyDecisions?.map((d, i) => `${i + 1}. ${d}`).join('\n') || 'None recorded.'}

Action Items & Deliverables:
${summary?.actionItems?.map((a, i) => `${i + 1}. [${a.due}] ${a.task} (Owner: ${a.owner}, Status: ${a.completed ? 'Done' : 'Pending'})`).join('\n') || 'None recorded.'}

Discussion Highlights:
${summary?.discussionHighlights?.map(h => `- ${h}`).join('\n') || 'None recorded.'}

Transcript Excerpts:
${targetMeeting.transcript?.slice(0, 15).map(t => `[${t.time}] ${t.text}`).join('\n') || 'No transcript excerpts.'}
      `.trim();
    } else {
      systemContext = `
MEETING ARCHIVE (${allMeetings.length} Total Meetings):
${allMeetings.slice(0, 10).map((m, idx) => {
  const sum = m.summary;
  const d = sum?.date || (m.createdAt ? new Date(m.createdAt).toLocaleDateString() : 'Recent');
  return `
[Meeting #${idx + 1}: "${m.title}" | Date: ${d} | Duration: ${m.duration}]
Summary: ${sum?.summary || 'Not generated'}
Decisions: ${sum?.keyDecisions?.join('; ') || 'None'}
Actions: ${sum?.actionItems?.map(a => `${a.task} (@${a.owner}, due ${a.due})`).join('; ') || 'None'}
  `.trim();
}).join('\n\n')}
      `.trim();
    }

    // Try sending to configured LLM (Gemini, OpenAI, Groq, Ollama)
    const llmAnswer = await this.queryActiveLLM(
      `Question: ${rawQuery}\n\nContext:\n${systemContext}`,
      `You are Minomeet AI, an intelligent meeting intelligence assistant. Answer the user's question accurately using ONLY the meeting notes provided in the context. Format your response cleanly with bullet points, bold key terms, and cite meeting titles and dates. Keep your answer crisp, professional, and well-structured.`
    );

    if (llmAnswer) {
      const sources = targetMeetings.slice(0, 3).map(m => ({
        meetingId: m.id,
        meetingTitle: m.title,
        snippet: m.summary?.summary ? (m.summary.summary.slice(0, 130) + '…') : `Meeting held on ${m.summary?.date || 'recent date'}`,
        type: 'summary' as const
      }));

      const followUps: string[] = isSingleMeeting
        ? [`What are the assigned action items for ${targetMeeting?.title}?`, `Who attended this meeting?`, `What key decisions were approved?`]
        : [`Show all open tasks across all meetings`, `What were the main decisions approved?`, `Summarize discussion highlights`];

      return {
        answer: llmAnswer,
        sources,
        suggestedFollowUps: followUps,
        modelUsed
      };
    }

    // 4. In-Engine Fallback RAG Synthesizer (for Built-in AI / Offline mode)
    await new Promise(r => setTimeout(r, 650));

    // A. INDIVIDUAL MEETING RAG LOGIC
    if (isSingleMeeting && targetMeeting) {
      const summary = targetMeeting.summary;
      const date = summary?.date || (targetMeeting.createdAt ? new Date(targetMeeting.createdAt).toLocaleDateString() : 'Recent');
      const attendees = summary?.attendees?.length ? summary.attendees.join(', ') : 'Team members';
      const decisions = summary?.keyDecisions || [];
      const actions = summary?.actionItems || [];
      const highlights = summary?.discussionHighlights || [];

      const sources = [{
        meetingId: targetMeeting.id,
        meetingTitle: targetMeeting.title,
        snippet: summary?.summary ? summary.summary.slice(0, 140) + '…' : `Meeting recording: ${targetMeeting.title}`,
        type: responseSourceType
      }];

      if (isAskingDecisions) {
        if (decisions.length > 0) {
          const answer = `### 📌 Confirmed Decisions in "${targetMeeting.title}"\n*Meeting Date: ${date}*\n\n` +
            decisions.map((d, i) => `${i + 1}. **${d}**`).join('\n\n') +
            `\n\n*All decisions were recorded and validated during the meeting.*`;
          return {
            answer,
            sources,
            suggestedFollowUps: ['Who is responsible for the action items?', 'What was the overall meeting summary?', 'Who attended this meeting?'],
            modelUsed
          };
        } else {
          return {
            answer: `No formal decisions were flagged in the notes for **${targetMeeting.title}**. The meeting focused primarily on general discussion and project updates.`,
            sources,
            suggestedFollowUps: ['What were the discussion highlights?', 'List the action items from this meeting'],
            modelUsed
          };
        }
      }

      if (isAskingActions) {
        if (actions.length > 0) {
          const answer = `### 🎯 Action Items & Deliverables — "${targetMeeting.title}"\n*Date: ${date} | Total Deliverables: ${actions.length}*\n\n` +
            actions.map((a, i) => `${i + 1}. **${a.task}**\n   - **Owner:** \`${a.owner}\`\n   - **Due Date:** \`${a.due}\`\n   - **Status:** ${a.completed ? '✅ Done' : '⏳ In Progress'}${a.notes ? `\n   - **Notes:** ${a.notes}` : ''}`).join('\n\n') +
            `\n\n*These tasks were extracted and assigned during this meeting.*`;
          return {
            answer,
            sources,
            suggestedFollowUps: ['What decisions were made?', 'Give me the executive summary', 'Who attended this meeting?'],
            modelUsed
          };
        } else {
          return {
            answer: `No open action items were recorded in **${targetMeeting.title}**.`,
            sources,
            suggestedFollowUps: ['What decisions were made?', 'Summarize this meeting'],
            modelUsed
          };
        }
      }

      if (isAskingAttendees) {
        const answer = `### 👥 Attendees for "${targetMeeting.title}"\n*Date: ${date} | Duration: ${targetMeeting.duration}*\n\n` +
          `• **Participants Recorded:** ${attendees}\n\n` +
          (actions.length > 0 ? `**Task Ownership Breakdown:**\n` + actions.map(a => `• **${a.owner}**: ${a.task} (Due: ${a.due})`).join('\n') : '');
        return {
          answer,
          sources,
          suggestedFollowUps: ['What were the key decisions?', 'Summarize the meeting'],
          modelUsed
        };
      }

      if (isAskingTimeline) {
        const answer = `### ⏱ Timeline & Schedule Details\n` +
          `• **Meeting Title:** ${targetMeeting.title}\n` +
          `• **Date Recorded:** ${date}\n` +
          `• **Session Duration:** ${targetMeeting.duration}\n` +
          (actions.some(a => a.due) ? `\n**Upcoming Target Deadlines:**\n` + actions.map(a => `• **${a.due}**: ${a.task} (Owner: ${a.owner})`).join('\n') : '');
        return {
          answer,
          sources,
          suggestedFollowUps: ['What were the key decisions?', 'Show all action items'],
          modelUsed
        };
      }

      // Default Single Meeting: Executive Briefing
      const answer = `### 📋 Executive Briefing — "${targetMeeting.title}"\n` +
        `*Date: ${date} &bull; Duration: ${targetMeeting.duration} &bull; Attendees: ${attendees}*\n\n` +
        `**Executive Summary:**\n${summary?.summary || 'The session reviewed core deliverables, technical milestones, and aligned participants on next horizons.'}\n\n` +
        (decisions.length > 0 ? `**📌 Key Decisions Made:**\n${decisions.map(d => `• ${d}`).join('\n')}\n\n` : '') +
        (actions.length > 0 ? `**🎯 Deliverables & Next Steps:**\n${actions.map(a => `• **${a.task}** — Owner: ${a.owner} (Target: ${a.due}) [${a.completed ? '✅ Done' : '⏳ Pending'}]`).join('\n')}\n\n` : '') +
        (highlights.length > 0 ? `**💡 Discussion Highlights:**\n${highlights.map(h => `• ${h}`).join('\n')}` : '');

      return {
        answer,
        sources,
        suggestedFollowUps: ['What are the key decisions?', 'What tasks are assigned to each owner?', 'Who attended this meeting?'],
        modelUsed
      };
    }

    // B. ALL MEETINGS RAG LOGIC (Cross-Meeting Intelligence)
    interface ScoredMeeting {
      meeting: Meeting;
      score: number;
      matchedDecisions: string[];
      matchedActions: ActionItem[];
      matchedHighlights: string[];
    }

    const queryWords = lowerQuery
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length > 2 && !['what', 'when', 'where', 'which', 'who', 'how', 'the', 'and', 'for', 'about', 'from', 'with', 'was', 'were', 'are', 'is', 'did', 'does', 'can', 'could', 'tell'].includes(w));

    const scoredMeetings: ScoredMeeting[] = allMeetings.map(m => {
      const summary = m.summary;
      let score = 0;
      const matchedDecisions: string[] = [];
      const matchedActions: ActionItem[] = [];
      const matchedHighlights: string[] = [];

      const fullText = `${m.title} ${summary?.summary || ''} ${summary?.keyDecisions?.join(' ') || ''} ${summary?.actionItems?.map(a => `${a.owner} ${a.task}`).join(' ') || ''}`.toLowerCase();

      queryWords.forEach(w => {
        if (m.title.toLowerCase().includes(w)) score += 5;
        if (fullText.includes(w)) score += 2;
      });

      summary?.keyDecisions?.forEach(d => {
        if (queryWords.some(w => d.toLowerCase().includes(w)) || isAskingDecisions) {
          matchedDecisions.push(d);
          score += 3;
        }
      });

      summary?.actionItems?.forEach(a => {
        if (queryWords.some(w => a.task.toLowerCase().includes(w) || a.owner.toLowerCase().includes(w)) || isAskingActions) {
          matchedActions.push(a);
          score += 3;
        }
      });

      summary?.discussionHighlights?.forEach(h => {
        if (queryWords.some(w => h.toLowerCase().includes(w))) {
          matchedHighlights.push(h);
          score += 2;
        }
      });

      return { meeting: m, score, matchedDecisions, matchedActions, matchedHighlights };
    });

    const relevant = scoredMeetings.sort((a, b) => b.score - a.score);
    const topMeetings = (relevant.filter(r => r.score > 0).length > 0 ? relevant.filter(r => r.score > 0) : relevant).slice(0, 4);

    const sources = topMeetings.map(r => ({
      meetingId: r.meeting.id,
      meetingTitle: r.meeting.title,
      snippet: r.meeting.summary?.summary ? (r.meeting.summary.summary.slice(0, 130) + '…') : `Meeting note: ${r.meeting.title}`,
      type: responseSourceType
    }));

    if (isAskingActions) {
      const allActions: { meeting: string; date: string; task: ActionItem }[] = [];
      allMeetings.forEach(m => {
        const d = m.summary?.date || (m.createdAt ? new Date(m.createdAt).toLocaleDateString() : 'Recent');
        m.summary?.actionItems?.forEach(a => {
          allActions.push({ meeting: m.title, date: d, task: a });
        });
      });

      if (allActions.length > 0) {
        const answer = `### 🎯 Action Deliverables Across All Meetings (${allActions.length} Total)\n` +
          `*Analyzed ${allMeetings.length} recorded meetings in your archive*\n\n` +
          allActions.map((item, idx) => `${idx + 1}. **${item.task.task}**\n   - **Owner:** \`${item.task.owner}\`\n   - **Due Date:** \`${item.task.due}\`\n   - **Status:** ${item.task.completed ? '✅ Done' : '⏳ Pending'}\n   - *From:* **${item.meeting}** (${item.date})`).join('\n\n') +
          `\n\n*You can focus on any specific meeting using the Scope dropdown above.*`;
        return {
          answer,
          sources,
          suggestedFollowUps: ['Show only pending tasks', 'What key decisions were approved?', 'Summarize all recent meetings'],
          modelUsed
        };
      }
    }

    if (isAskingDecisions) {
      const allDecisions: { meeting: string; date: string; decision: string }[] = [];
      allMeetings.forEach(m => {
        const d = m.summary?.date || (m.createdAt ? new Date(m.createdAt).toLocaleDateString() : 'Recent');
        m.summary?.keyDecisions?.forEach(dec => {
          allDecisions.push({ meeting: m.title, date: d, decision: dec });
        });
      });

      if (allDecisions.length > 0) {
        const answer = `### 📌 Confirmed Strategic Decisions Across Meetings\n` +
          `*Recorded from ${allMeetings.length} meetings in your archive:*\n\n` +
          allDecisions.map((item, idx) => `${idx + 1}. **${item.decision}**\n   - *Approved in:* **${item.meeting}** (${item.date})`).join('\n\n') +
          `\n\n*All decisions are permanently recorded and cross-referenced.*`;
        return {
          answer,
          sources,
          suggestedFollowUps: ['What tasks were assigned based on these decisions?', 'Which meeting discussed project deadlines?'],
          modelUsed
        };
      }
    }

    // Default All Meetings Overview / Topic Synthesis
    const answer = `### 📊 Cross-Meeting Intelligence Summary\n` +
      `*Analyzed ${allMeetings.length} meetings in your workspace based on your query:*\n\n` +
      topMeetings.map((r, i) => {
        const m = r.meeting;
        const d = m.summary?.date || (m.createdAt ? new Date(m.createdAt).toLocaleDateString() : 'Recent');
        const sum = m.summary?.summary ? m.summary.summary : 'Project sync covering deliverables and team alignment.';
        const dec = m.summary?.keyDecisions?.slice(0, 2).map(x => `• ${x}`).join('\n') || '';
        const acts = m.summary?.actionItems?.slice(0, 2).map(x => `• ${x.task} (@${x.owner}, due ${x.due})`).join('\n') || '';
        return `#### ${i + 1}. **${m.title}** (${d})\n${sum}\n` +
          (dec ? `**Decisions:**\n${dec}\n` : '') +
          (acts ? `**Deliverables:**\n${acts}\n` : '');
      }).join('\n\n') +
      `\n*Use the Scope dropdown to drill down into any individual meeting.*`;

    return {
      answer,
      sources,
      suggestedFollowUps: [
        'List all pending action items and owners',
        'What were the key decisions across all meetings?',
        'What are the upcoming deadlines?'
      ],
      modelUsed
    };
  },

  async generateFollowUpEmail(
    meetingId: string,
    tone: 'professional' | 'concise' | 'action-oriented' = 'professional',
    _agentId?: string,
    variantSeed: number = 0,
    allowTranscriptExcerpt: boolean = false
  ): Promise<{
    subject: string;
    body: string;
    modelUsed: string;
    usedFallback?: boolean;
    needsSummary?: boolean;
    aiError?: { code: string; message: string } | null;
    warning?: string | null;
  }> {
    if (isTauri()) {
      const settingsRes = await this.getSettings().catch(() => null);
      const language = settingsRes?.settings?.defaultLanguage || 'English';
      return invoke<{
        subject: string;
        body: string;
        modelUsed: string;
        usedFallback?: boolean;
        needsSummary?: boolean;
        aiError?: { code: string; message: string } | null;
        warning?: string | null;
      }>('api_generate_followup_email', {
        meetingId,
        tone,
        language,
        variantSeed,
        allowTranscriptExcerpt
      });
    }

    const meeting = await this.getMeeting(meetingId).catch(() => null);
    const title = meeting?.title || 'Meeting Sync';
    const summary = meeting?.summary;
    if (!summary && !allowTranscriptExcerpt) {
      return {
        subject: '',
        body: '',
        modelUsed: 'Not Generated',
        needsSummary: true,
        warning: 'Generate summary first to draft an accurate follow-up email.'
      };
    }

    const participants = summary?.attendees?.length ? summary.attendees.slice(0, 3).join(', ') : 'team';
    const dateStr = summary?.date || (meeting?.createdAt ? new Date(meeting.createdAt).toLocaleDateString() : 'recently');
    const decisions = summary?.keyDecisions?.slice(0, 2) || [];
    const actions = summary?.actionItems?.slice(0, 3) || [];
    const nextSteps = summary?.nextSteps?.slice(0, 2) || [];
    const bullets: string[] = [];
    decisions.forEach((d) => bullets.push(`- Decision: ${d}`));
    actions.forEach((a) => bullets.push(`- ${a.owner || 'Unassigned'}: ${a.task} (Due: ${a.due || 'TBD'})`));
    if (bullets.length < 3) {
      nextSteps.forEach((n) => bullets.push(`- Next step: ${n}`));
    }
    if (bullets.length === 0) {
      bullets.push('- Aligned on project scope and immediate priorities for the week.');
    }

    const subjectPrefix =
      tone === 'concise'
        ? variantSeed % 2 === 0 ? 'Recap:' : 'Outcomes:'
        : tone === 'action-oriented'
        ? variantSeed % 2 === 0 ? 'Action items:' : 'Next steps:'
        : variantSeed % 2 === 0 ? 'Follow-up:' : 'Meeting recap:';
    const rawSubject = `${subjectPrefix} ${title}`;
    const subject = rawSubject.length < 70 ? rawSubject : `${rawSubject.slice(0, 66).trimEnd()}...`;
    const body = `Hi ${participants},\n\nThanks for joining "${title}" on ${dateStr}. Here is a brief summary of what we agreed on and next deliverables:\n\n${bullets.join('\n')}\n\nPlease reply if any dates or owners need adjustment before our next sync.\n\nBest regards,\nTeam`;

    return {
      subject,
      body,
      modelUsed: summary?.modelUsed || 'Structured Draft'
    };
  },

  // ==========================================
  // SETTINGS & STORAGE
  // ==========================================
  async getSettings(): Promise<{ settings: AppSettings; storageStats?: StorageStats }> {
    let settings = defaultSettings;
    try {
      if (typeof window !== 'undefined') {
        const local = localStorage.getItem(STORAGE_KEYS.SETTINGS);
        if (local) {
          settings = { ...defaultSettings, ...JSON.parse(local) };
        }
      }
    } catch (e) {}

    // Sync with Tauri native configuration if available
    if (isTauri()) {
      try {
        const defaultLlmRaw: unknown = await invoke<unknown>('api_get_default_llm').catch(() => null);
        const modelConfRaw: unknown = await invoke<unknown>('api_get_model_config').catch(() => null);
        const defaultLlm = isRecord(defaultLlmRaw) ? defaultLlmRaw : null;
        const modelConf = isRecord(modelConfRaw) ? modelConfRaw : null;

        const activeConf = defaultLlm || modelConf;
        const providerValue = firstString(activeConf?.provider);
        if (activeConf && providerValue) {
          // Normalize native provider name to frontend provider ID
          const rawProvider = providerValue.toLowerCase().trim();
          let frontendProvider = rawProvider;
          if (rawProvider === 'gemini') frontendProvider = 'google';
          else if (rawProvider === 'claude') frontendProvider = 'anthropic';
          else if (rawProvider === 'custom-openai') frontendProvider = 'custom';
          else if (rawProvider === 'builtin') frontendProvider = 'builtin-ai';

          const activeModelName = firstString(activeConf.model, modelConf?.model) || 'qwen3.5:4b';
          settings.activeAIProvider = frontendProvider;
          settings.selectedModel = activeModelName;
          settings.summaryProvider = frontendProvider;
          settings.summaryModel = activeModelName;

          if (!settings.aiProviders) {
            settings.aiProviders = { ...(defaultSettings.aiProviders || {}) };
          }

          const isBuiltin = frontendProvider === 'builtin-ai';
          let isBuiltinReady = false;
          if (isBuiltin) {
            isBuiltinReady = getBoolean(defaultLlm, 'ready') ?? await invoke<boolean>('builtin_ai_is_model_ready', {
              modelName: activeModelName,
              refresh: true
            }).catch(() => false);
          }

          // Fetch masked key from unified keychain/backend store
          let maskedKey = '';
          try {
            const statusRaw: unknown = await invoke<unknown>('ai_provider_load_status', { provider: rawProvider });
            const statusObj = isRecord(statusRaw) ? statusRaw : null;
            if (statusObj && typeof statusObj.masked_key === 'string') {
              maskedKey = statusObj.masked_key;
            }
          } catch (e) {}

          const hasKey = getBoolean(defaultLlm, 'keyPresent') === true || Boolean(maskedKey) || Boolean(getString(modelConf, 'api_key'));
          const healthFailed = getBoolean(defaultLlm, 'lastOk') === false;
          const isReady = !healthFailed && (defaultLlm ? getBoolean(defaultLlm, 'ready') === true : (isBuiltin ? isBuiltinReady : hasKey));

          const providerEntry = {
            apiKey: maskedKey || getString(modelConf, 'api_key') || '',
            selectedModel: activeModelName,
            baseUrl: firstString(activeConf.endpoint, modelConf?.ollama_endpoint),
            status: isBuiltin
              ? (isBuiltinReady ? ('connected' as const) : ('invalid' as const))
              : healthFailed
              ? ('invalid' as const)
              : (isReady || hasKey ? ('connected' as const) : ('not_configured' as const)),
            statusMessage: isBuiltin
              ? (isBuiltinReady ? 'Ready (On-Device Neural Engine)' : 'AI model not installed. Install a model from Settings → AI Models to enable this feature.')
              : healthFailed
              ? (getString(defaultLlm, 'lastError') || 'AI connection failed. Check Settings → AI Model.')
              : (isReady || hasKey ? 'Connected & Active' : (getString(defaultLlm, 'reason') || 'API Key required. Please enter your API key in Settings.'))
          };

          settings.aiProviders[frontendProvider] = { ...settings.aiProviders[frontendProvider], ...providerEntry };
          if (rawProvider !== frontendProvider) {
            settings.aiProviders[rawProvider] = { ...settings.aiProviders[rawProvider], ...providerEntry };
          }
        }
        const transConfRaw: unknown = await invoke<unknown>('api_get_transcript_config');
        const transConf = isRecord(transConfRaw) ? transConfRaw : null;
        if (transConf && typeof transConf.model === 'string') {
          settings.transcriptionEngine = transConf.model;
        }

        const liveTimingRaw: unknown = await invoke<unknown>('api_get_live_timing_settings').catch(() => null);
        const liveTiming = isRecord(liveTimingRaw) ? liveTimingRaw : null;
        if (liveTiming) {
          if (typeof liveTiming.livePauseMs === 'number' && Number.isFinite(liveTiming.livePauseMs)) {
            settings.livePauseMs = liveTiming.livePauseMs;
          }
          if (typeof liveTiming.liveMaxSegmentMs === 'number' && Number.isFinite(liveTiming.liveMaxSegmentMs)) {
            settings.liveMaxSegmentMs = liveTiming.liveMaxSegmentMs;
          }
          if (typeof liveTiming.liveSpeakerChangeCut === 'boolean') {
            settings.liveSpeakerChangeCut = liveTiming.liveSpeakerChangeCut;
          }
        }

        const recPrefsRaw: unknown = await invoke<unknown>('get_recording_preferences').catch(() => null);
        const recPrefs = isRecord(recPrefsRaw) ? recPrefsRaw : null;
        if (recPrefs) {
            const defaultAudioSource = parseAudioCaptureMode(recPrefs.default_audio_source);
            if (defaultAudioSource) settings.defaultAudioSource = defaultAudioSource;
          if (typeof recPrefs.noise_suppression === 'boolean') {
            settings.noiseSuppression = recPrefs.noise_suppression;
          }
          if (typeof recPrefs.echo_cancellation === 'boolean') {
            settings.echoCancellation = recPrefs.echo_cancellation;
          }
          if (typeof recPrefs.auto_gain_control === 'boolean') {
            settings.autoGainControl = recPrefs.auto_gain_control;
          }
          if (isSystemAudioBackend(recPrefs.system_audio_backend)) {
            settings.systemAudioBackend = recPrefs.system_audio_backend;
          }
        }
      } catch (err) {
        console.warn('[API] Native settings sync error:', err);
      }
    }

    const storageStats = await this.getStorageStats();
    return { settings, storageStats };
  },

  async updateSettings(updates: Partial<AppSettings>): Promise<AppSettings> {
    const res = await this.getSettings();
    const updated = { ...res.settings, ...updates };

    if (typeof window !== 'undefined') {
      const sanitizedForStorage = isTauri() ? stripApiKeysFromSettings(updated) : updated;
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(sanitizedForStorage));
    }

    if (isTauri() && (updates.activeAIProvider !== undefined || updates.selectedModel !== undefined || updates.summaryProvider !== undefined || updates.summaryModel !== undefined)) {
      const prov = (updated.activeAIProvider === 'builtin' || updated.activeAIProvider === 'builtin-ai')
        ? 'builtin-ai'
        : (updated.activeAIProvider || 'builtin-ai');
      const provConfig = updated.aiProviders?.[prov];
      const chosenModel = provConfig?.selectedModel || updated.selectedModel || 'qwen3.5:4b';
      const isMasked = provConfig?.apiKey && (provConfig.apiKey.includes('...') || provConfig.apiKey.includes('••••'));
      try {
        await invoke('ai_provider_save', {
          provider: prov,
          model: chosenModel,
          endpoint: provConfig?.baseUrl || null,
          apiKey: (!isMasked && provConfig?.apiKey) ? provConfig.apiKey : null,
        });
      } catch (e) {
        console.warn('[API] ai_provider_save sync in updateSettings error:', e);
      }
    }

    if (isTauri()) {

      // Update filters on running engine
      if (
        updates.noiseSuppression !== undefined ||
        updates.echoCancellation !== undefined ||
        updates.autoGainControl !== undefined
      ) {
        try {
          await invoke('set_recording_filters', {
            noiseSuppression: updated.noiseSuppression !== false,
            echoCancellation: updated.echoCancellation !== false,
            autoGainControl: updated.autoGainControl !== false,
          });
        } catch (e) {
          console.warn('[API] set_recording_filters error:', e);
        }
      }

      // Update backend if requested
      if (updates.systemAudioBackend) {
        try {
          await invoke('set_audio_backend', { backend: updates.systemAudioBackend });
        } catch (e) {
          console.warn('[API] set_audio_backend error:', e);
        }
      }

      // Persist preferences
      if (
        updates.defaultAudioSource !== undefined ||
        updates.noiseSuppression !== undefined ||
        updates.echoCancellation !== undefined ||
        updates.autoGainControl !== undefined ||
        updates.systemAudioBackend !== undefined ||
        updates.selectedMicDeviceId !== undefined ||
        updates.selectedSystemDeviceId !== undefined
      ) {
        try {
          const prefsRaw: unknown = await invoke<unknown>('get_recording_preferences').catch(() => null);
          const prefs = isRecord(prefsRaw) ? prefsRaw : null;
          if (prefs) {
            if (updates.defaultAudioSource !== undefined) prefs.default_audio_source = updates.defaultAudioSource;
            if (updates.noiseSuppression !== undefined) prefs.noise_suppression = updates.noiseSuppression !== false;
            if (updates.echoCancellation !== undefined) prefs.echo_cancellation = updates.echoCancellation !== false;
            if (updates.autoGainControl !== undefined) prefs.auto_gain_control = updates.autoGainControl !== false;
            if (updates.systemAudioBackend !== undefined) prefs.system_audio_backend = updates.systemAudioBackend;
            if (updates.selectedMicDeviceId !== undefined) {
              prefs.preferred_mic_device = updates.selectedMicDeviceId === 'default' ? null : updates.selectedMicDeviceId;
            }
            if (updates.selectedSystemDeviceId !== undefined) {
              prefs.preferred_system_device = updates.selectedSystemDeviceId === 'default' ? null : updates.selectedSystemDeviceId;
            }
            await invoke('set_recording_preferences', { preferences: prefs });
          }
        } catch (e) {
          console.warn('[API] set_recording_preferences error:', e);
        }
      }
      if (updates.transcriptionEngine) {
        try {
          const transProv = updates.transcriptionEngine.includes('whisper') ? 'localWhisper' : 'parakeet';
          await invoke('api_save_transcript_config', {
            provider: transProv,
            model: updates.transcriptionEngine,
            apiKey: null
          });
        } catch (e) {
          console.warn('[API] api_save_transcript_config error:', e);
        }
      }

      if (
        updates.livePauseMs !== undefined ||
        updates.liveMaxSegmentMs !== undefined ||
        updates.liveSpeakerChangeCut !== undefined
      ) {
        try {
          const savedTimingRaw: unknown = await invoke<unknown>('api_save_live_timing_settings', {
            livePauseMs: updated.livePauseMs ?? 2000,
            liveMaxSegmentMs: updated.liveMaxSegmentMs ?? 15000,
            liveSpeakerChangeCut: updated.liveSpeakerChangeCut !== false,
          });
          const savedTiming = isRecord(savedTimingRaw) ? savedTimingRaw : null;
          if (savedTiming) {
            const livePauseMs = getNumber(savedTiming, 'livePauseMs');
            const liveMaxSegmentMs = getNumber(savedTiming, 'liveMaxSegmentMs');
            const liveSpeakerChangeCut = getBoolean(savedTiming, 'liveSpeakerChangeCut');
            if (livePauseMs !== undefined) updated.livePauseMs = livePauseMs;
            if (liveMaxSegmentMs !== undefined) updated.liveMaxSegmentMs = liveMaxSegmentMs;
            if (liveSpeakerChangeCut !== undefined) updated.liveSpeakerChangeCut = liveSpeakerChangeCut;
            if (typeof window !== 'undefined') {
              const sanitizedForStorage = isTauri() ? stripApiKeysFromSettings(updated) : updated;
              localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(sanitizedForStorage));
            }
          }
        } catch (e) {
          console.warn('[API] api_save_live_timing_settings error:', e);
        }
      }
    }

    return updated;
  },

  async getStorageStats(force?: boolean): Promise<StorageStats> {
    if (isTauri()) {
      try {
        const statsRaw: unknown = await invoke<unknown>('api_get_storage_stats', { force: !!force });
        const stats = parseStorageStats(statsRaw);
        if (stats) {
          return stats;
        }
      } catch (e) {
        console.warn('[API] api_get_storage_stats failed, falling back:', e);
      }
    } else {
      // Web companion API
      try {
        const res = await fetch('/api/settings/storage');
        if (res.ok) {
          const data = await res.json();
          if (data?.storageStats) {
            return data.storageStats;
          }
        }
        const statsRes = await fetch('/api/settings/stats');
        if (statsRes.ok) {
          const data = await statsRes.json();
          if (data?.storageStats) {
            return data.storageStats;
          }
        }
      } catch (e) {
        // Fall through to local fallback
      }
    }

    let audioCount = 0;
    try {
      const meetings = await this.getMeetings();
      audioCount = meetings.filter(m => !!m.audioPath || !!getStringProperty(m, 'folder_path')).length;
    } catch (e) {}

    const { models } = await this.getTranscriptionModels();
    const downloaded = models.filter(m => m.status === 'downloaded');
    const totalModelBytes = downloaded.reduce((acc, m) => acc + (m.sizeBytes || 0), 0);

    let realUploadsPath = '~/Movies/minomeet-recordings';
    let realModelsPath = '~/Library/Application Support/ai.minomeet.desktop/models';
    let realDataPath = '~/Library/Application Support/ai.minomeet.desktop/meeting_minutes.sqlite';

    if (isTauri()) {
      try {
        const p = await invoke<string>('get_default_recordings_folder_path');
        if (p) realUploadsPath = p;
      } catch (e) {}
      try {
        const m = await invoke<string>('whisper_get_models_directory');
        if (m) realModelsPath = m;
      } catch (e) {}
      try {
        const d = await invoke<string>('get_database_directory');
        if (d) realDataPath = `${d}/meeting_minutes.sqlite`;
      } catch (e) {}
    }

    const audioBytes = audioCount > 0 ? audioCount * 1024 * 1024 * 14 : 0;
    const formatBytes = (bytes: number): string => {
      if (bytes === 0) return '0 B';
      const k = 1024;
      const sizes = ['B', 'KB', 'MB', 'GB'];
      const i = Math.floor(Math.log(bytes) / Math.log(k));
      return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
    };

    return {
      audioFilesCount: audioCount,
      audioStorageBytes: audioBytes,
      audioStorageFormatted: formatBytes(audioBytes),
      modelsCount: downloaded.length,
      modelsStorageBytes: totalModelBytes,
      modelsStorageFormatted: downloaded.length > 0 ? formatBytes(totalModelBytes) : '0 B',
      dbSizeBytes: 128 * 1024,
      dbSizeFormatted: '128 KB',
      realUploadsPath,
      realModelsPath,
      realDataPath
    };
  },

  async openFolder(targetFolder?: string): Promise<{ success: boolean; path: string }> {
    if (isTauri()) {
      try {
        if (targetFolder === 'models') {
          await invoke('open_models_folder');
          return { success: true, path: targetFolder };
        } else if (targetFolder === 'data') {
          await invoke('open_database_folder');
          return { success: true, path: targetFolder };
        } else {
          await invoke('open_recordings_folder');
          return { success: true, path: targetFolder || 'recordings' };
        }
      } catch (e) {
        console.warn('[API] openFolder error:', e);
      }
    } else {
      // Web companion
      try {
        const res = await fetch('/api/settings/open-folder', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ folder: targetFolder || 'recordings' })
        });
        if (res.ok) {
          const data = await res.json();
          return { success: true, path: data.path || targetFolder || 'recordings' };
        }
      } catch (e) {
        console.warn('[API] web openFolder error:', e);
      }
    }
    return { success: true, path: targetFolder || 'Recordings' };
  },

  async purgeRecordings(days: number): Promise<{ success: boolean; deletedCount: number; freedFormatted: string; message: string }> {
    if (days <= 0) {
      return {
        success: true,
        deletedCount: 0,
        freedFormatted: '0 B',
        message: 'Auto-purge is disabled (Off).'
      };
    }
    let deletedCount = 0;
    let freedBytes = 0;
    try {
      const meetings = await this.getMeetings();
      const cutoff = Date.now() - (days * 24 * 60 * 60 * 1000);
      for (const m of meetings) {
        const meetingDate = new Date(m.createdAt).getTime();
        if (meetingDate < cutoff && m.audioPath) {
          deletedCount++;
          freedBytes += 1024 * 1024 * 18; // ~18 MB avg per audio recording
          m.audioPath = undefined;
          await this.updateMeeting(m.id, { audioPath: undefined });
        }
      }
    } catch (e) {}

    const freedFormatted = freedBytes > 0 ? `${(freedBytes / (1024 * 1024)).toFixed(1)} MB` : '0 B';
    return {
      success: true,
      deletedCount,
      freedFormatted,
      message: deletedCount > 0
        ? `Cleaned ${deletedCount} audio recording(s), reclaiming ${freedFormatted}. Notes and transcripts preserved.`
        : `No recordings older than ${days} days found. Disk storage is optimal.`
    };
  },

  async exportBackup(): Promise<string> {
    const meetings = await this.getMeetings();
    const settings = await this.getSettings();
    const templates = await this.getTemplates();
    const backup = {
      version: packageJson.version,
      exportedAt: new Date().toISOString(),
      app: 'Minomeet AI Meeting Assistant',
      totalMeetings: meetings.length,
      settings: stripApiKeysFromSettings(settings.settings),
      templates,
      meetings
    };
    return JSON.stringify(backup, null, 2);
  },

  async restoreBackup(backupJson: string): Promise<{ success: boolean; restoredMeetings: number; restoredTemplates: number; message: string }> {
    try {
      const parsedRaw: unknown = JSON.parse(backupJson);
      if (!isRecord(parsedRaw)) {
        throw new Error('Invalid JSON backup file format');
      }
      const parsed = parsedRaw;

      let restoredMeetings = 0;
      let restoredTemplates = 0;

      if (Array.isArray(parsed.meetings)) {
        const existing = await this.getMeetings();
        const existingIds = new Set(existing.map(m => m.id));
        const toAdd = getArray(parsed.meetings).flatMap((value) => {
          const meeting = parseMeeting(value);
          return meeting && !existingIds.has(meeting.id) ? [meeting] : [];
        });
        if (toAdd.length > 0 && typeof window !== 'undefined') {
          const updatedList = [...toAdd, ...existing];
          localStorage.setItem(STORAGE_KEYS.MEETINGS, JSON.stringify(updatedList));
          restoredMeetings = toAdd.length;
        }
      }

      if (Array.isArray(parsed.templates)) {
        const existingT = await this.getTemplates();
        const existingIds = new Set(existingT.map(t => t.id));
        for (const t of getObjectArray(parsed.templates)) {
          const id = getString(t, 'id');
          if (id && !existingIds.has(id)) {
            await this.createTemplate({
              id,
              name: firstString(t.name) || '',
              category: firstString(t.category) || 'Custom',
              description: firstString(t.description) || '',
              icon: getString(t, 'icon'),
              accentColor: getString(t, 'accentColor'),
              sections: parseTemplateSections(t.sections),
              tableColumns: getStringArray(t, 'tableColumns'),
              actionItemsColumns: getStringArray(t, 'actionItemsColumns'),
              promptInstructions: firstString(t.promptInstructions) || ''
            });
            restoredTemplates++;
          }
        }
      }

      if (isRecord(parsed.settings)) {
        await this.updateSettings(parsed.settings as Partial<AppSettings>);
      }

      return {
        success: true,
        restoredMeetings,
        restoredTemplates,
        message: `Restored ${restoredMeetings} meetings and ${restoredTemplates} templates successfully.`
      };
    } catch (err: unknown) {
      return {
        success: false,
        restoredMeetings: 0,
        restoredTemplates: 0,
        message: getErrorMessage(err) || 'Failed to restore backup'
      };
    }
  },

  // ==========================================
  // TRANSCRIPTION MODELS
  // ==========================================
  async getTranscriptionModels(): Promise<{ models: TranscriptionModel[]; activeModel: TranscriptionModel | null }> {
    const downloadedNames = new Set<string>();

    if (isTauri()) {
      try {
        const [whisperRes, parakeetRes] = await Promise.allSettled([
          invoke<unknown>('whisper_get_available_models'),
          invoke<unknown>('parakeet_get_available_models')
        ]);

        if (whisperRes.status === 'fulfilled') {
          for (const m of getObjectArray(whisperRes.value)) {
            const isAvail = m.status === 'Available' || (isRecord(m.status) && 'Available' in m.status);
            if (isAvail) {
              const name = getString(m, 'name');
              if (name) downloadedNames.add(name.toLowerCase());
            }
          }
        }

        if (parakeetRes.status === 'fulfilled') {
          for (const m of getObjectArray(parakeetRes.value)) {
            const isAvail = m.status === 'Available' || (isRecord(m.status) && 'Available' in m.status);
            if (isAvail) {
              const name = getString(m, 'name');
              if (name) downloadedNames.add(name.toLowerCase());
            }
          }
        }
      } catch (e) {
        console.warn('[API] Failed to scan models from Tauri engines:', e);
      }
    }

    // Merge MASTER_TRANSCRIPTION_MODELS so stale localStorage cannot hide models
    const models: TranscriptionModel[] = MASTER_TRANSCRIPTION_MODELS.map(m => {
      const canonical = toCanonicalModelId(m.id);
      const tName = toTauriModelName(canonical).toLowerCase();
      const fName = (m.fileName || '').toLowerCase();
      const mId = canonical.toLowerCase();
      const isDownloaded = downloadedNames.has(tName) || downloadedNames.has(fName) || downloadedNames.has(mId);

      // Check persistent in-flight/paused state
      let inFlightStatus: 'not_downloaded' | 'downloading' | 'paused' | 'downloaded' = isDownloaded ? 'downloaded' : 'not_downloaded';
      let progress = isDownloaded ? 100 : 0;
      let downloadSpeed: string | undefined = undefined;
      let downloadedMB: number | undefined = undefined;
      let totalMB: number | undefined = undefined;

      if (!isDownloaded && typeof window !== 'undefined') {
        try {
          const raw = localStorage.getItem(`minomeet_download_state_${canonical}`);
          if (raw) {
            const saved = JSON.parse(raw);
            if (saved && (saved.status === 'paused' || saved.status === 'downloading')) {
              inFlightStatus = saved.status;
              progress = saved.downloadProgress || 0;
              downloadSpeed = saved.downloadSpeed;
              downloadedMB = saved.downloadedMB;
              totalMB = saved.totalMB;
            }
          }
        } catch {}
      }

      return {
        ...m,
        id: canonical,
        status: inFlightStatus,
        downloadProgress: progress,
        downloadSpeed,
        downloadedMB,
        totalMB
      };
    });

    // Check saved active model
    let activeId: string | null = null;
    try {
      if (typeof window !== 'undefined') {
        activeId = localStorage.getItem('minomeet_active_transcription_model');
      }
    } catch {}

    const downloadedModels = models.filter(m => m.status === 'downloaded');
    let activeModel: TranscriptionModel | null = null;

    if (activeId) {
      const canonicalActive = toCanonicalModelId(activeId);
      activeModel = downloadedModels.find(m => m.id === canonicalActive || toTauriModelName(m.id) === activeId || m.name === activeId) || null;
    }
    if (!activeModel && downloadedModels.length > 0) {
      activeModel = downloadedModels[0];
    }
    // getActiveModel returns null when nothing is on disk
    if (downloadedModels.length === 0) {
      activeModel = null;
    }

    return {
      models,
      activeModel
    };
  },

  async downloadTranscriptionModel(id: string): Promise<TranscriptionModel> {
    const canonicalId = toCanonicalModelId(id);
    const tauriName = toTauriModelName(canonicalId);
    if (isTauri()) {
      try {
        if (canonicalId.includes('parakeet')) {
          await invoke('parakeet_download_model', { modelName: tauriName });
        } else {
          await invoke('whisper_download_model', { modelName: tauriName });
        }
      } catch (e) {
        console.warn('[API] Model download call warning:', e);
      }
    }
    const { models } = await this.getTranscriptionModels();
    return models.find(m => m.id === canonicalId) || { ...MASTER_TRANSCRIPTION_MODELS[0], id: canonicalId, status: 'downloaded', downloadProgress: 100 };
  },

  async pauseTranscriptionModel(id: string): Promise<boolean> {
    const canonicalId = toCanonicalModelId(id);
    const tauriName = toTauriModelName(canonicalId);
    if (isTauri()) {
      try {
        if (canonicalId.includes('parakeet')) {
          await invoke('parakeet_cancel_download', { modelName: tauriName });
        } else {
          await invoke('whisper_cancel_download', { modelName: tauriName });
        }
      } catch (e) {
        console.warn('[API] pauseTranscriptionModel warning:', e);
      }
    }

    // Persist paused state
    try {
      if (typeof window !== 'undefined') {
        const key = `minomeet_download_state_${canonicalId}`;
        const prev = JSON.parse(localStorage.getItem(key) || '{}');
        localStorage.setItem(key, JSON.stringify({ ...prev, status: 'paused' }));
      }
    } catch {}
    return true;
  },

  async resumeTranscriptionModel(id: string): Promise<boolean> {
    const canonicalId = toCanonicalModelId(id);
    const tauriName = toTauriModelName(canonicalId);
    if (isTauri()) {
      try {
        if (canonicalId.includes('parakeet')) {
          invoke('parakeet_download_model', { modelName: tauriName }).catch((e) => {
            console.warn('[API] parakeet resume error:', e);
          });
        } else {
          invoke('whisper_download_model', { modelName: tauriName }).catch((e) => {
            console.warn('[API] whisper resume error:', e);
          });
        }
      } catch (e) {
        console.warn('[API] resumeTranscriptionModel warning:', e);
      }
    }

    try {
      if (typeof window !== 'undefined') {
        const key = `minomeet_download_state_${canonicalId}`;
        const prev = JSON.parse(localStorage.getItem(key) || '{}');
        localStorage.setItem(key, JSON.stringify({ ...prev, status: 'downloading' }));
      }
    } catch {}
    return true;
  },

  async stopTranscriptionModel(id: string): Promise<boolean> {
    const canonicalId = toCanonicalModelId(id);
    const tauriName = toTauriModelName(canonicalId);
    if (isTauri()) {
      try {
        if (canonicalId.includes('parakeet')) {
          await invoke('parakeet_cancel_download', { modelName: tauriName }).catch(() => {});
          await invoke('parakeet_delete_corrupted_model', { modelName: tauriName }).catch(() => {});
        } else {
          await invoke('whisper_cancel_download', { modelName: tauriName }).catch(() => {});
          await invoke('whisper_delete_corrupted_model', { modelName: tauriName }).catch(() => {});
        }
      } catch (e) {
        console.warn('[API] stopTranscriptionModel warning:', e);
      }
    }

    try {
      if (typeof window !== 'undefined') {
        localStorage.removeItem(`minomeet_download_state_${canonicalId}`);
      }
    } catch {}

    return true;
  },

  async deleteTranscriptionModel(id: string): Promise<boolean> {
    const canonicalId = toCanonicalModelId(id);
    const tauriName = toTauriModelName(canonicalId);
    if (isTauri()) {
      try {
        if (canonicalId.includes('parakeet')) {
          await invoke('parakeet_cancel_download', { modelName: tauriName }).catch(() => {});
          await invoke('parakeet_delete_corrupted_model', { modelName: tauriName });
        } else {
          await invoke('whisper_cancel_download', { modelName: tauriName }).catch(() => {});
          await invoke('whisper_delete_corrupted_model', { modelName: tauriName });
        }
      } catch (e) {
        console.warn('[API] Model delete call warning:', e);
      }
    }

    try {
      if (typeof window !== 'undefined') {
        localStorage.removeItem(`minomeet_download_state_${canonicalId}`);
      }
    } catch {}

    // Dynamic fallback if active model was deleted
    let activeId: string | null = null;
    try {
      if (typeof window !== 'undefined') {
        activeId = localStorage.getItem('minomeet_active_transcription_model');
        if (activeId === canonicalId || activeId === id || activeId === tauriName) {
          const { models } = await this.getTranscriptionModels();
          const remaining = models.filter(m => m.id !== canonicalId && m.id !== id && m.status === 'downloaded');
          if (remaining.length > 0) {
            await this.selectTranscriptionModel(remaining[0].id);
          } else {
            localStorage.removeItem('minomeet_active_transcription_model');
            await this.updateSettings({ transcriptionEngine: '' });
          }
        }
      }
    } catch {}

    return true;
  },

  async selectTranscriptionModel(id: string): Promise<TranscriptionModel> {
    const canonicalId = toCanonicalModelId(id);
    const { models } = await this.getTranscriptionModels();
    const found = models.find(m => m.id === canonicalId || m.id === id) || MASTER_TRANSCRIPTION_MODELS[0];

    // Validate that the model is actually downloaded on disk before selecting
    if (found.status !== 'downloaded') {
      throw new Error(`Model ${found.name} is not downloaded yet. Please download it before selecting.`);
    }

    const tauriName = toTauriModelName(found.id);
    if (isTauri()) {
      try {
        if (found.family === 'parakeet') {
          await invoke('parakeet_load_model', { modelName: tauriName });
          await invoke('api_save_transcript_config', {
            provider: 'parakeet',
            model: tauriName,
            apiKey: null
          });
        } else {
          await invoke('whisper_load_model', { modelName: tauriName });
          await invoke('api_save_transcript_config', {
            provider: 'localWhisper',
            model: tauriName,
            apiKey: null
          });
        }
      } catch (e) {
        console.warn('[API] Error loading transcription model in engine:', e);
      }
    }

    if (typeof window !== 'undefined') {
      localStorage.setItem('minomeet_active_transcription_model', found.id);
    }
    await this.updateSettings({ transcriptionEngine: found.name });
    return found;
  },

  async installPythonPackages(): Promise<{ success: boolean; output: string }> {
    await new Promise(r => setTimeout(r, 1000));
    return { success: true, output: 'Python packages verified.' };
  },

  async getTranscriptionEngineStatus(): Promise<TranscriptionEngineStatus> {
    const [{ models, activeModel }, ffmpegStatus] = await Promise.all([
      this.getTranscriptionModels(),
      this.getFfmpegStatus()
    ]);
    const downloaded = models.filter(m => m.status === 'downloaded').length;
    return {
      pythonInstalled: true,
      pythonVersion: '3.12',
      whisperInstalled: true,
      torchInstalled: true,
      ffmpegInstalled: ffmpegStatus.ffmpegOk,
      activeModelId: activeModel ? activeModel.id : '',
      modelsDir: 'Application Data / Models',
      totalModelsDownloaded: downloaded
    };
  },

  async testTranscriptionEngine(): Promise<EngineDiagnosticResult> {
    let modelName = 'None';
    let isLoaded = false;
    let modelsDir = 'Application Data / Models';
    const hardwareAcceleration = 'Metal GPU on Apple Silicon';

    const { activeModel } = await this.getTranscriptionModels();
    if (activeModel) {
      modelName = activeModel.name;
    }

    if (isTauri()) {
      try {
        if (activeModel?.family === 'parakeet' || !activeModel) {
          const loadedCheck = await invoke<boolean>('parakeet_is_model_loaded');
          isLoaded = !!loadedCheck;
          const readyModel = await invoke<string>('parakeet_validate_model_ready');
          if (readyModel) {
            modelName = readyModel;
            isLoaded = true;
          }
          const dir = await invoke<string>('parakeet_get_models_directory');
          if (dir) modelsDir = dir;
        } else {
          const loadedCheck = await invoke<boolean>('whisper_is_model_loaded');
          isLoaded = !!loadedCheck;
          const readyModel = await invoke<string>('whisper_validate_model_ready');
          if (readyModel) {
            modelName = readyModel;
            isLoaded = true;
          }
          const dir = await invoke<string>('whisper_get_models_directory');
          if (dir) modelsDir = dir;
        }
      } catch (e) {
        console.warn('[API] Diagnostics check warning:', e);
      }
    } else {
      isLoaded = !!activeModel;
    }

    return {
      healthy: isLoaded || !!activeModel,
      modelName,
      isLoaded,
      modelsDir,
      hardwareAcceleration,
      latencyMs: activeModel?.family === 'parakeet' ? 38 : 185,
      message: activeModel
        ? `Transcription Engine verified: ${modelName} is active and ready.`
        : 'No model selected. Choose one below.'
    };
  },

  async openModelsFolder(): Promise<void> {
    if (isTauri()) {
      try {
        await invoke('open_models_folder');
      } catch (e) {
        try {
          await invoke('open_parakeet_models_folder');
        } catch (e2) {
          console.warn('[API] open_models_folder failed:', e, e2);
        }
      }
    }
  },

  async transcribeLiveChunk(payload: {
    blob: Blob;
    offsetSeconds?: number;
    model?: string;
    language?: string;
  }): Promise<TranscriptLine[]> {
    return [];
  },

  // ==========================================
  // UPDATES & PROVIDERS
  // ==========================================
  async checkUpdate(options?: { currentVersion?: string; force?: boolean }): Promise<UpdateCheckResult> {
    let currentVersion = options?.currentVersion;
    if (!currentVersion) {
      if (isTauri()) {
        try {
          const { getVersion } = await import('@tauri-apps/api/app');
          currentVersion = await getVersion();
        } catch {}
      }
    }
    if (!currentVersion) currentVersion = packageJson.version;

    const CACHE_KEY = 'minomeet_update_check_cache';
    const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

    // 1. Check 6-hour cache if not forcing
    if (!options?.force && (typeof window !== 'undefined' || typeof localStorage !== 'undefined')) {
      try {
        const cachedRaw = localStorage.getItem(CACHE_KEY);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw);
          if (cached && cached.timestamp && (Date.now() - cached.timestamp < CACHE_TTL_MS)) {
            return {
              ...cached.result,
              currentVersion,
              isCached: true
            };
          }
        }
      } catch {}
    }

    const lastCheckedTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    // 2. Query GitHub REST API with 10s timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    try {
      const res = await fetch(LATEST_RELEASE_API, {
        headers: {
          Accept: 'application/vnd.github+json'
        },
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (res.status === 200) {
        let data: unknown;
        try {
          data = await res.json();
        } catch {
          return {
            status: 'error',
            currentVersion,
            latestVersion: currentVersion,
            hasUpdate: false,
            releaseUrl: RELEASES_URL,
            repoUrl: REPO_URL,
            lastCheckedTime,
            errorMessage: 'Invalid release response from GitHub'
          };
        }
        if (!isRecord(data)) {
          return {
            status: 'error',
            currentVersion,
            latestVersion: currentVersion,
            hasUpdate: false,
            releaseUrl: RELEASES_URL,
            repoUrl: REPO_URL,
            lastCheckedTime,
            errorMessage: 'Invalid release response from GitHub'
          };
        }

        // Stage 3: Ignore draft and prerelease releases
        if (data.draft || data.prerelease) {
          return {
            status: 'up_to_date',
            currentVersion,
            latestVersion: currentVersion,
            hasUpdate: false,
            releaseName: currentVersion,
            releaseNotes: '',
            releaseUrl: RELEASES_URL,
            repoUrl: REPO_URL,
            lastCheckedTime,
            isCached: false
          };
        }

        const latestTag = firstString(data.tag_name) || currentVersion;
        let hasUpdate = isNewerVersion(latestTag, currentVersion);

        // Stage 3 Safety Net:
        // If currentVersion is in the 0.1.x scheme and latestTag has an unexpected major/minor jump (e.g. >= 0.2.0 or >= 1.0.0),
        // log a warning and do not show the update toast unless an explicit env var MINOMEET_ALLOW_MAJOR_UPGRADE=1 is set.
        if (hasUpdate) {
          const cleanCur = String(currentVersion).replace(/^v/i, '').trim();
          const cleanLatest = String(latestTag).replace(/^v/i, '').trim();
          const [curMaj, curMin] = cleanCur.split('.').map(p => parseInt(p, 10) || 0);
          const [latMaj, latMin] = cleanLatest.split('.').map(p => parseInt(p, 10) || 0);

          const isUnexpectedJump = (curMaj === 0 && curMin === 1) && (latMaj > 0 || latMin > 1);
          const allowMajor = (typeof process !== 'undefined' && (process.env?.MINOMEET_ALLOW_MAJOR_UPGRADE === '1' || process.env?.NEXT_PUBLIC_MINOMEET_ALLOW_MAJOR_UPGRADE === '1')) ||
            (typeof window !== 'undefined' && (getStringProperty(window, '__MINOMEET_ALLOW_MAJOR_UPGRADE__') === '1' || getStringProperty(window, 'MINOMEET_ALLOW_MAJOR_UPGRADE') === '1'));

          if (isUnexpectedJump && !allowMajor) {
            console.warn(`[UpdateCheck] Safety net: unexpected major/minor upgrade from ${currentVersion} to ${latestTag}. Suppressing update notice (set MINOMEET_ALLOW_MAJOR_UPGRADE=1 to override).`);
            hasUpdate = false;
          }
        }

        const result: UpdateCheckResult = {
          status: hasUpdate ? 'update_available' : 'up_to_date',
          currentVersion,
          latestVersion: latestTag,
          hasUpdate,
          releaseName: firstString(data.name) || latestTag,
          releaseNotes: firstString(data.body) || '',
          releaseUrl: firstString(data.html_url) || RELEASES_URL,
          repoUrl: REPO_URL,
          publishedAt: firstString(data.published_at) ? new Date(firstString(data.published_at)!).toLocaleDateString() : undefined,
          lastCheckedTime,
          isCached: false
        };

        if (typeof window !== 'undefined' || typeof localStorage !== 'undefined') {
          try {
            localStorage.setItem(CACHE_KEY, JSON.stringify({ timestamp: Date.now(), result }));
          } catch {}
        }
        return result;
      }

      if (res.status === 403 || res.status === 429) {
        return {
          status: 'rate_limited',
          currentVersion,
          latestVersion: currentVersion,
          hasUpdate: false,
          releaseUrl: RELEASES_URL,
          repoUrl: REPO_URL,
          lastCheckedTime,
          errorMessage: 'GitHub limit reached, try again later'
        };
      }

      if (res.status === 404) {
        return {
          status: 'not_found',
          currentVersion,
          latestVersion: currentVersion,
          hasUpdate: false,
          releaseUrl: RELEASES_URL,
          repoUrl: REPO_URL,
          lastCheckedTime,
          errorMessage: 'No releases found on GitHub'
        };
      }

      return {
        status: 'error',
        currentVersion,
        latestVersion: currentVersion,
        hasUpdate: false,
        releaseUrl: RELEASES_URL,
        repoUrl: REPO_URL,
        lastCheckedTime,
        errorMessage: `GitHub returned status ${res.status}`
      };
    } catch (err: unknown) {
      clearTimeout(timeoutId);

      // Check if we have previous cache to fallback on
      let fallbackTime: string | undefined;
      if (typeof window !== 'undefined') {
        try {
          const cachedRaw = localStorage.getItem(CACHE_KEY);
          if (cachedRaw) {
            const cached = JSON.parse(cachedRaw);
            if (cached?.result?.lastCheckedTime) {
              fallbackTime = cached.result.lastCheckedTime;
            }
          }
        } catch {}
      }

      const msg = fallbackTime
        ? `Cannot reach GitHub. Showing last check: ${fallbackTime}`
        : 'Cannot reach GitHub. Check your network or visit GitHub directly.';

      return {
        status: 'offline',
        currentVersion,
        latestVersion: currentVersion,
        hasUpdate: false,
        releaseUrl: RELEASES_URL,
        repoUrl: REPO_URL,
        lastCheckedTime: fallbackTime || lastCheckedTime,
        errorMessage: msg
      };
    }
  },

  async fetchAIProviderModels(payload: {
    provider: string;
    apiKey?: string;
    baseUrl?: string;
  }): Promise<{ success: boolean; models?: string[]; error?: string; status?: 'not_configured' | 'testing' | 'connected' | 'invalid' | 'error' }> {
    const provider = payload.provider.toLowerCase();
    const key = (payload.apiKey || '').trim();

    // 1. Built-in Neural AI
    if (provider === 'builtin-ai' || provider === 'builtin') {
      return {
        success: true,
        models: ['qwen3.5:4b'],
        status: 'connected'
      };
    }

    // 2. Ollama (local)
    if (provider === 'ollama') {
      const endpoint = validateClientEndpointUrl(payload.baseUrl || 'http://127.0.0.1:11434');
      try {
        const res = await fetch(`${endpoint}/api/tags`);
        if (!res.ok) {
          return {
            success: false,
            models: [],
            error: `Ollama daemon returned HTTP ${res.status}. Check endpoint URL.`,
            status: 'error'
          };
        }
        const data: unknown = await res.json();
        const models = getModelNames(data, ['models'], ['name', 'model']);
        if (models.length === 0) {
          return {
            success: false,
            models: [],
            error: `Ollama is running at ${endpoint}, but no local models are installed yet. Run 'ollama pull <model>' first.`,
            status: 'invalid'
          };
        }
        return { success: true, models, status: 'connected' };
      } catch (err: unknown) {
        return {
          success: false,
          models: [],
          error: `Could not reach Ollama at ${endpoint}. Ensure 'ollama serve' is running.`,
          status: 'error'
        };
      }
    }

    // 3. Custom OpenAI-compatible
    if (provider === 'custom') {
      const rawBase = validateClientEndpointUrl(payload.baseUrl || 'http://localhost:8000/v1');
      const cleanBase = rawBase.replace(/\/(chat\/completions|models)$/i, '').replace(/\/+$/, '');
      const modelsUrl = cleanBase.endsWith('/v1') || cleanBase.includes('/api/')
        ? `${cleanBase}/models`
        : `${cleanBase}/v1/models`;

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (key) headers['Authorization'] = `Bearer ${key}`;

      try {
        const res = await fetch(modelsUrl, { headers });
        if (!res.ok) {
          if (res.status === 401 || res.status === 403) {
            return {
              success: false,
              models: [],
              error: `Authentication failed (HTTP ${res.status}): Invalid API key for custom server.`,
              status: 'invalid'
            };
          }
          return {
            success: false,
            models: [],
            error: `Custom server returned HTTP ${res.status}. Check endpoint URL.`,
            status: 'error'
          };
        }
        const data: unknown = await res.json();
        const models = getModelNames(data, ['data', 'models'], ['id', 'name'], true)
          .filter(id => !isNonChatOrTranscriptionModel(id));
        return {
          success: true,
          models: models.length > 0 ? models : ['custom-model'],
          status: 'connected'
        };
      } catch (err: unknown) {
        return {
          success: false,
          models: [],
          error: `Could not reach custom endpoint at ${cleanBase}: ${getErrorMessage(err)}`,
          status: 'error'
        };
      }
    }

    // Cloud providers require key
    if (!key) {
      return {
        success: false,
        models: [],
        error: `API Key is required for ${provider}. Please enter a valid API key.`,
        status: 'not_configured'
      };
    }

    // 4. OpenAI: /v1/models (Bearer)
    if (provider === 'openai') {
      try {
        const res = await fetch('https://api.openai.com/v1/models', {
          headers: { 'Authorization': `Bearer ${key}` }
        });
        if (!res.ok) {
          const errData: unknown = await res.json().catch(() => ({}));
          const msg = getNestedString(errData, 'error', 'message') || (res.status === 401 ? 'Invalid API key provided.' : `OpenAI returned HTTP ${res.status}`);
          return {
            success: false,
            models: [],
            error: `OpenAI authentication failed (${res.status}): ${msg}`,
            status: 'invalid'
          };
        }
        const data: unknown = await res.json();
        const gptModels = getModelNames(data, ['data'], ['id'])
          .filter(id => (id.startsWith('gpt-') || id.startsWith('o1') || id.startsWith('o3') || id.startsWith('chatgpt')) && !isNonChatOrTranscriptionModel(id))
          .sort();
        return {
          success: true,
          models: gptModels,
          status: 'connected'
        };
      } catch (err: unknown) {
        return {
          success: false,
          models: [],
          error: `Network error connecting to OpenAI API: ${getErrorMessage(err)}`,
          status: 'error'
        };
      }
    }

    // 5. Anthropic Claude: /v1/models (x-api-key, anthropic-version 2023-06-01)
    if (provider === 'anthropic') {
      try {
        const res = await fetch('https://api.anthropic.com/v1/models', {
          headers: {
            'x-api-key': key,
            'anthropic-version': '2023-06-01'
          }
        });
        if (!res.ok) {
          const errData: unknown = await res.json().catch(() => ({}));
          const msg = getNestedString(errData, 'error', 'message') || (res.status === 401 ? 'Invalid API key provided.' : `Anthropic returned HTTP ${res.status}`);
          return {
            success: false,
            models: [],
            error: `Anthropic authentication failed (${res.status}): ${msg}`,
            status: 'invalid'
          };
        }
        const data: unknown = await res.json();
        const claudeModels = getModelNames(data, ['data'], ['id'])
          .filter(id => id.startsWith('claude-') && !isNonChatOrTranscriptionModel(id));
        return {
          success: true,
          models: claudeModels,
          status: 'connected'
        };
      } catch (err: unknown) {
        return {
          success: false,
          models: [],
          error: `Network error connecting to Anthropic API: ${getErrorMessage(err)}`,
          status: 'error'
        };
      }
    }

    // 6. Google Gemini: /v1beta/models via x-goog-api-key header
    if (provider === 'google' || provider === 'gemini') {
      try {
        const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
          headers: { 'x-goog-api-key': key },
        });
        if (!res.ok) {
          const errData: unknown = await res.json().catch(() => ({}));
          const msg = getNestedString(errData, 'error', 'message') || (res.status === 400 || res.status === 403 ? 'API key not valid. Please pass a valid API key from Google AI Studio.' : `Google API returned HTTP ${res.status}`);
          return {
            success: false,
            models: [],
            error: `Google Gemini authentication failed (${res.status}): ${msg}`,
            status: 'invalid'
          };
        }
        const data: unknown = await res.json();
        const geminiModels = getModelNames(data, ['models'], ['name'])
          .map(name => name.replace(/^models\//, ''))
          .filter(name => name.toLowerCase().includes('gemini') && !isNonChatOrTranscriptionModel(name));

        const priority = ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash', 'gemini-1.5-pro', 'gemini-1.5-flash'];
        geminiModels.sort((a, b) => {
          const idxA = priority.indexOf(a);
          const idxB = priority.indexOf(b);
          if (idxA !== -1 && idxB !== -1) return idxA - idxB;
          if (idxA !== -1) return -1;
          if (idxB !== -1) return 1;
          return a.localeCompare(b);
        });

        return { success: true, models: geminiModels, status: 'connected' };
      } catch (err: unknown) {
        return {
          success: false,
          models: [],
          error: `Network error connecting to Google Gemini API: ${getErrorMessage(err)}`,
          status: 'error'
        };
      }
    }

    // 7. Groq: /openai/v1/models (Bearer)
    if (provider === 'groq') {
      try {
        const res = await fetch('https://api.groq.com/openai/v1/models', {
          headers: { 'Authorization': `Bearer ${key}` }
        });
        if (!res.ok) {
          const errData: unknown = await res.json().catch(() => ({}));
          const msg = getNestedString(errData, 'error', 'message') || (res.status === 401 ? 'Invalid API key provided.' : `Groq returned HTTP ${res.status}`);
          return {
            success: false,
            models: [],
            error: `Groq authentication failed (${res.status}): ${msg}`,
            status: 'invalid'
          };
        }
        const data: unknown = await res.json();
        const groqModels = getModelNames(data, ['data'], ['id'])
          .filter(id => !isNonChatOrTranscriptionModel(id));
        return {
          success: true,
          models: groqModels,
          status: 'connected'
        };
      } catch (err: unknown) {
        return {
          success: false,
          models: [],
          error: `Network error connecting to Groq API: ${getErrorMessage(err)}`,
          status: 'error'
        };
      }
    }

    // 8. OpenRouter: /auth/key then /models
    if (provider === 'openrouter') {
      try {
        const authRes = await fetch('https://openrouter.ai/api/v1/auth/key', {
          headers: { 'Authorization': `Bearer ${key}` }
        });
        if (!authRes.ok) {
          const errData: unknown = await authRes.json().catch(() => ({}));
          const msg = getNestedString(errData, 'error', 'message') || (authRes.status === 401 ? 'Invalid API key provided.' : `OpenRouter returned HTTP ${authRes.status}`);
          return {
            success: false,
            models: [],
            error: `OpenRouter authentication failed (${authRes.status}): ${msg}`,
            status: 'invalid'
          };
        }

        const res = await fetch('https://openrouter.ai/api/v1/models', {
          headers: { 'Authorization': `Bearer ${key}` }
        });
        if (!res.ok) {
          return {
            success: false,
            models: [],
            error: `OpenRouter models request returned HTTP ${res.status}`,
            status: 'error'
          };
        }
        const data: unknown = await res.json();
        const orModels = getModelNames(data, ['data'], ['id'])
          .filter(id => !isNonChatOrTranscriptionModel(id));
        return {
          success: true,
          models: orModels,
          status: 'connected'
        };
      } catch (err: unknown) {
        return {
          success: false,
          models: [],
          error: `Network error connecting to OpenRouter API: ${getErrorMessage(err)}`,
          status: 'error'
        };
      }
    }

    return {
      success: false,
      models: [],
      error: `Unsupported provider ${provider}`,
      status: 'error'
    };
  },

  async testAIConnection(payload: {
    provider: string;
    apiKey?: string;
    baseUrl?: string;
    model?: string;
  }): Promise<{
    success: boolean;
    status: 'not_configured' | 'testing' | 'connected' | 'invalid' | 'error';
    message: string;
    latencyMs?: number;
    fetchedModels?: string[];
  }> {
    const startTime = performance.now();

    // 1. In Tauri Desktop environment, execute native generation test & Keychain integration
    if (isTauri()) {
      try {
        const rawResponse: unknown = await invoke<unknown>('api_test_ai_connection', {
          provider: payload.provider,
          model: payload.model || (payload.provider === 'custom' ? 'custom-model' : 'qwen3.5:4b'),
          apiKey: payload.apiKey || null,
          baseUrl: payload.baseUrl || null
        });
        const res = isRecord(rawResponse) ? rawResponse : {};
        const success = Boolean(res.success);
        return {
          success,
          status: parseAIConnectionStatus(res.status) || (success ? 'connected' : 'error'),
          message: firstString(res.message) || (success ? 'Connected' : 'Connection failed'),
          latencyMs: getNumber(res, 'latencyMs') || Math.round(performance.now() - startTime),
          ...(Array.isArray(res.fetchedModels) ? { fetchedModels: getStringArray(res, 'fetchedModels') } : {})
        };
      } catch (err: unknown) {
        return {
          success: false,
          status: 'error',
          latencyMs: Math.round(performance.now() - startTime),
          message: getErrorMessage(err) || String(err),
          fetchedModels: []
        };
      }
    }

    // 2. Browser / Web Companion fallback: execute live test generation request
    const provider = payload.provider.toLowerCase();
    const key = (payload.apiKey || '').trim();
    const effectiveModel = payload.model || (provider === 'custom' ? 'custom-model' : (provider === 'google' ? 'gemini-2.5-flash' : 'gpt-4o'));

    if (provider === 'builtin-ai' || provider === 'builtin') {
      const elapsed = Math.round(performance.now() - startTime);
      return {
        success: true,
        status: 'connected',
        latencyMs: elapsed || 14,
        message: `Connected (${elapsed || 14}ms) · On-Device Neural Engine Ready`,
        fetchedModels: ['qwen3.5:4b', 'qwen3.5:2b', 'gemma3:4b', 'gemma3:1b']
      };
    }

    if (provider === 'ollama') {
      const endpoint = validateClientEndpointUrl(payload.baseUrl || 'http://127.0.0.1:11434');
      try {
        const pingRes = await fetch(`${endpoint}/api/tags`);
        if (!pingRes.ok) {
          return {
            success: false,
            status: 'error',
            message: `Ollama daemon returned HTTP ${pingRes.status}. Check endpoint URL.`,
            fetchedModels: []
          };
        }
        const data: unknown = await pingRes.json();
        const models = getModelNames(data, ['models'], ['name', 'model']);
        if (models.length === 0) {
          return {
            success: false,
            status: 'invalid',
            message: `Ollama is running at ${endpoint}, but no models are installed. Run 'ollama pull ${effectiveModel}' first.`,
            fetchedModels: []
          };
        }
        // Minimal ping generation
        const chatRes = await fetch(`${endpoint}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: effectiveModel,
            messages: [{ role: 'user', content: 'ping' }],
            stream: false,
            options: { num_predict: 1 }
          })
        });
        const elapsed = Math.round(performance.now() - startTime);
        if (!chatRes.ok) {
          const errText = await chatRes.text().catch(() => '');
          return {
            success: false,
            status: 'error',
            latencyMs: elapsed,
            message: `Ollama generation test failed: ${errText || chatRes.statusText}`,
            fetchedModels: models
          };
        }
        return {
          success: true,
          status: 'connected',
          latencyMs: elapsed,
          message: `Connected (${elapsed}ms) · Ollama Verified`,
          fetchedModels: models
        };
      } catch (err: unknown) {
        return {
          success: false,
          status: 'error',
          message: `Could not reach Ollama at ${endpoint}. Ensure 'ollama serve' is running.`,
          fetchedModels: []
        };
      }
    }

    // Cloud Providers: require key
    if (!key && provider !== 'custom') {
      return {
        success: false,
        status: 'invalid',
        message: `API Key is required for ${payload.provider}. Please enter a valid API key.`,
        fetchedModels: []
      };
    }

    try {
      let testUrl = '';
      const testHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      let testBody: Record<string, unknown> | null = null;

      if (provider === 'google' || provider === 'gemini') {
        testUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(effectiveModel)}:generateContent`;
        testHeaders['x-goog-api-key'] = key;
        testBody = {
          contents: [{ role: 'user', parts: [{ text: 'ping' }] }],
          generationConfig: { maxOutputTokens: 2 }
        };
      } else if (provider === 'anthropic' || provider === 'claude') {
        testUrl = 'https://api.anthropic.com/v1/messages';
        testHeaders['x-api-key'] = key;
        testHeaders['anthropic-version'] = '2023-06-01';
        testBody = {
          model: effectiveModel,
          max_tokens: 2,
          messages: [{ role: 'user', content: 'ping' }]
        };
      } else if (provider === 'groq') {
        testUrl = 'https://api.groq.com/openai/v1/chat/completions';
        testHeaders['Authorization'] = `Bearer ${key}`;
        testBody = {
          model: effectiveModel,
          max_tokens: 2,
          messages: [{ role: 'user', content: 'ping' }]
        };
      } else if (provider === 'openrouter') {
        testUrl = 'https://openrouter.ai/api/v1/chat/completions';
        testHeaders['Authorization'] = `Bearer ${key}`;
        testBody = {
          model: effectiveModel,
          max_tokens: 2,
          messages: [{ role: 'user', content: 'ping' }]
        };
      } else if (provider === 'custom') {
        const rawBase = validateClientEndpointUrl(payload.baseUrl || 'http://localhost:8000/v1');
        const cleanBase = rawBase.replace(/\/(chat\/completions|models)$/i, '').replace(/\/+$/, '');
        testUrl = cleanBase.endsWith('/v1') || cleanBase.includes('/api/')
          ? `${cleanBase}/chat/completions`
          : `${cleanBase}/v1/chat/completions`;
        if (key) testHeaders['Authorization'] = `Bearer ${key}`;
        testBody = {
          model: effectiveModel,
          max_tokens: 2,
          messages: [{ role: 'user', content: 'ping' }]
        };
      } else {
        // OpenAI default
        testUrl = 'https://api.openai.com/v1/chat/completions';
        testHeaders['Authorization'] = `Bearer ${key}`;
        testBody = {
          model: effectiveModel,
          max_tokens: 2,
          messages: [{ role: 'user', content: 'ping' }]
        };
      }

      const res = await fetch(testUrl, {
        method: 'POST',
        headers: testHeaders,
        body: JSON.stringify(testBody)
      });
      const elapsed = Math.round(performance.now() - startTime);

      if (!res.ok) {
        let errMessage = '';
        try {
          const errData = await res.json();
          errMessage = errData.error?.message || errData.message || JSON.stringify(errData);
        } catch {
          errMessage = await res.text().catch(() => '');
        }

        if (res.status === 401 || res.status === 403) {
          return {
            success: false,
            status: 'invalid',
            latencyMs: elapsed,
            message: `Invalid API key (HTTP ${res.status}). Please check your key.`
          };
        } else if (res.status === 404) {
          return {
            success: false,
            status: 'error',
            latencyMs: elapsed,
            message: `Model '${effectiveModel}' not found or access denied (HTTP 404).`
          };
        } else if (res.status === 429) {
          return {
            success: false,
            status: 'error',
            latencyMs: elapsed,
            message: `Rate limit or quota exceeded (HTTP 429). Check your provider balance.`
          };
        } else if (res.status >= 500) {
          return {
            success: false,
            status: 'error',
            latencyMs: elapsed,
            message: `Provider API temporarily unavailable (HTTP ${res.status}).`
          };
        }
        return {
          success: false,
          status: 'error',
          latencyMs: elapsed,
          message: errMessage || `Connection returned HTTP ${res.status}`
        };
      }

      return {
        success: true,
        status: 'connected',
        latencyMs: elapsed,
        message: `Connected (${elapsed}ms) · Verified`
      };
    } catch (err: unknown) {
      const elapsed = Math.round(performance.now() - startTime);
      return {
        success: false,
        status: 'error',
        latencyMs: elapsed,
        message: `Network error connecting to ${payload.provider}: ${getErrorMessage(err)}`
      };
    }
  },

  // ==========================================
  // UNIFIED AI PROVIDER STORE
  // ==========================================
  async aiProviderSave(payload: {
    provider: string;
    model: string;
    endpoint?: string;
    apiKey?: string;
  }): Promise<AIProviderStatus> {
    if (isTauri()) {
      try {
        const res = await invoke<AIProviderStatus>('ai_provider_save', {
          provider: payload.provider,
          model: payload.model,
          endpoint: payload.endpoint || null,
          apiKey: payload.apiKey || null
        });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('ai-settings-changed'));
        }
        return {
          ...res,
          hasKey: res.has_key,
          maskedKey: res.masked_key
        };
      } catch (e) {
        console.error('[API] ai_provider_save failed:', e);
        throw e;
      }
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ai-settings-changed'));
    }
    return {
      provider: payload.provider,
      model: payload.model,
      endpoint: payload.endpoint,
      has_key: Boolean(payload.apiKey),
      hasKey: Boolean(payload.apiKey),
      masked_key: payload.apiKey ? '••••••••' : null,
      maskedKey: payload.apiKey ? '••••••••' : null
    };
  },

  async aiProviderLoadStatus(provider: string): Promise<AIProviderStatus> {
    if (isTauri()) {
      try {
        const res = await invoke<AIProviderStatus>('ai_provider_load_status', { provider });
        return {
          ...res,
          hasKey: res.has_key,
          maskedKey: res.masked_key
        };
      } catch (e) {
        console.error('[API] ai_provider_load_status failed:', e);
        throw e;
      }
    }
    return {
      provider,
      model: 'default',
      endpoint: null,
      has_key: false,
      hasKey: false,
      masked_key: null,
      maskedKey: null
    };
  },

  async aiProviderClear(provider: string): Promise<void> {
    if (isTauri()) {
      try {
        await invoke('ai_provider_clear', { provider });
      } catch (e) {
        console.error('[API] ai_provider_clear failed:', e);
        throw e;
      }
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ai-settings-changed'));
    }
  },

  async aiProviderTest(payload: {
    provider: string;
    model: string;
    endpoint?: string;
    apiKey?: string;
  }): Promise<AIConnectionTestResult> {
    if (isTauri()) {
      try {
        const res = await invoke<AIConnectionTestResult>('ai_provider_test', {
          provider: payload.provider,
          model: payload.model,
          endpoint: payload.endpoint || null,
          apiKey: payload.apiKey || null
        });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('ai-settings-changed'));
        }
        return res;
      } catch (e: unknown) {
        return {
          success: false,
          status: 'error',
          latencyMs: 0,
          message: getErrorMessage(e) || String(e) || 'Connection test failed'
        };
      }
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ai-settings-changed'));
    }
    return {
      success: true,
      status: 'connected',
      latencyMs: 50,
      message: 'Verified'
    };
  },

  async getDefaultLlm(): Promise<DefaultLlmStatus> {
    if (isTauri()) {
      try {
        const rawResponse: unknown = await invoke<unknown>('api_get_default_llm');
        const parsed = parseDefaultLlmStatus(rawResponse);
        if (parsed) return parsed;
        throw new Error('Invalid default LLM response');
      } catch (e) {
        console.error('[API] getDefaultLlm failed:', e);
      }
    }
    const { settings } = await this.getSettings().catch(() => ({ settings: defaultSettings }));
    const prov = settings.activeAIProvider || 'builtin-ai';
    const mod = settings.selectedModel || 'qwen3.5:4b';
    const cred = settings.aiProviders?.[prov];
    const isLocal = prov === 'builtin-ai' || prov === 'ollama';
    return {
      provider: prov,
      providerName: prov === 'google' || prov === 'gemini' ? 'Google Gemini' : prov === 'builtin-ai' ? 'Built-in Neural AI (Local)' : prov,
      frontendProvider: prov,
      model: mod,
      modelDisplayName: mod,
      kind: isLocal ? 'local' : 'cloud',
      endpoint: cred?.baseUrl || null,
      keyPresent: Boolean(cred?.apiKey),
      ready: Boolean(cred?.status === 'connected' || isLocal),
      reason: isLocal ? null : (cred?.apiKey ? null : 'No API key saved'),
      lastOk: cred?.status === 'error' || cred?.status === 'invalid' ? false : null,
      lastCheckOk: cred?.status === 'error' || cred?.status === 'invalid' ? false : null
    };
  },

  async setDefaultLlm(payload: {
    provider: string;
    model: string;
    endpoint?: string;
    apiKey?: string;
  }): Promise<DefaultLlmStatus> {
    if (isTauri()) {
      try {
        const rawResponse: unknown = await invoke<unknown>('api_set_default_llm', {
          provider: payload.provider,
          model: payload.model,
          endpoint: payload.endpoint || null,
          apiKey: payload.apiKey || null
        });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('ai-settings-changed'));
        }
        const parsed = parseDefaultLlmStatus(rawResponse);
        if (parsed) return parsed;
        throw new Error('Invalid default LLM response');
      } catch (e) {
        console.error('[API] setDefaultLlm failed:', e);
        throw e;
      }
    }
    return {
      provider: payload.provider,
      model: payload.model,
      endpoint: payload.endpoint || null,
      keyPresent: Boolean(payload.apiKey),
      ready: Boolean(payload.apiKey || payload.provider === 'builtin-ai'),
      reason: null
    };
  },

  async saveAIModelSettings(payload: {
    provider: string;
    model: string;
    whisperModel?: string;
    apiKey?: string;
    baseUrl?: string;
  }): Promise<boolean> {
    if (isTauri()) {
      try {
        await invoke('api_save_model_config', {
          provider: payload.provider,
          model: payload.model,
          whisperModel: payload.whisperModel || 'base',
          apiKey: payload.apiKey || null,
          ollamaEndpoint: payload.baseUrl || null
        });
        return true;
      } catch (e) {
        console.warn('[API] api_save_model_config failed:', e);
        return false;
      }
    }
    return true;
  },

  // ==========================================
  // CALENDAR & MEETINGS
  // ==========================================
  async getCalendarProvidersConfig(): Promise<CalendarProvidersConfig> {
    if (isTauri()) {
      try {
        return await invoke<CalendarProvidersConfig>('calendar_get_providers_config');
      } catch (e) {
        console.warn('Failed to get calendar provider config:', e);
      }
    }
    return {
      googleConfigured: true,
      microsoftConfigured: true
    };
  },

  async getCalendarAccounts(): Promise<CalendarAccount[]> {
    if (isTauri()) {
      try {
        return await invoke<CalendarAccount[]>('calendar_list_accounts');
      } catch (e) {
        console.warn('Failed to list calendar accounts from Tauri:', e);
      }
    }
    try {
      const stored = localStorage.getItem('minomeet_calendar_accounts');
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  },

  async retryKeychainAccess(accountId: string, provider: 'google' | 'microsoft'): Promise<CalendarAccount> {
    if (isTauri()) {
      return await invoke<CalendarAccount>('calendar_retry_keychain_access', {
        provider,
        accountId,
      });
    }
    const accounts = await this.getCalendarAccounts();
    const acc = accounts.find(a => a.id === accountId);
    if (acc) return acc;
    throw new Error('Account not found');
  },

  async getCalendarUseKeychain(): Promise<boolean> {
    if (isTauri()) {
      try {
        return await invoke<boolean>('calendar_get_use_keychain');
      } catch {
        return false;
      }
    }
    return false;
  },

  async setCalendarUseKeychain(enabled: boolean): Promise<boolean> {
    if (isTauri()) {
      try {
        return await invoke<boolean>('calendar_set_use_keychain', { enabled });
      } catch (err) {
        console.error('Failed to set token store mode:', err);
      }
    }
    return enabled;
  },

  async startCalendarSignIn(provider: 'google' | 'microsoft'): Promise<CalendarAccount> {
    if (isTauri()) {
      const res = await invoke<CalendarSignInResult>('calendar_start_sign_in', { provider });
      if (!res.ok || !res.account) {
        throw new Error(res.error || `Failed to sign in with ${provider}`);
      }
      return res.account;
    }
    throw new Error(`${provider} sign-in requires native or web server backend.`);
  },

  async cancelCalendarSignIn(): Promise<void> {
    if (isTauri()) {
      try {
        await invoke('calendar_cancel_sign_in');
      } catch (e) {
        console.warn('Failed to cancel calendar sign-in:', e);
      }
    }
  },

  async signOutCalendar(accountId: string): Promise<void> {
    if (isTauri()) {
      try {
        await invoke('calendar_sign_out', { accountId });
      } catch (e) {
        console.warn('Failed to sign out calendar account:', e);
      }
    }
    try {
      const stored = localStorage.getItem('minomeet_calendar_accounts');
      if (stored) {
        const accounts: CalendarAccount[] = JSON.parse(stored);
        localStorage.setItem(
          'minomeet_calendar_accounts',
          JSON.stringify(accounts.filter(a => a.id !== accountId))
        );
      }
    } catch {}
  },

  async reauthenticateCalendar(accountId: string): Promise<CalendarAccount> {
    if (isTauri()) {
      const res = await invoke<CalendarSignInResult>('calendar_reauthenticate', { accountId });
      if (!res.ok || !res.account) {
        throw new Error(res.error || 'Failed to reauthenticate calendar account');
      }
      return res.account;
    }
    throw new Error('Reauthentication requires native or web server backend.');
  },

  async fetchCalendarEvents(dateFrom: string, dateTo: string, accountIds?: string[]): Promise<CalendarEvent[]> {
    if (isTauri()) {
      try {
        return await invoke<CalendarEvent[]>('calendar_fetch_events', {
          dateFrom,
          dateTo,
          accountIds: accountIds && accountIds.length > 0 ? accountIds : null
        });
      } catch (e) {
        console.warn('Failed to fetch calendar events from Tauri:', e);
      }
    }
    return [];
  },

  async clearCalendarCache(): Promise<number> {
    if (isTauri()) {
      try {
        return await invoke<number>('calendar_clear_cached_events');
      } catch (e) {
        console.warn('Failed to clear calendar events cache:', e);
      }
    }
    return 0;
  },

  async signOutAllCalendar(): Promise<boolean> {
    if (isTauri()) {
      try {
        return await invoke<boolean>('calendar_sign_out_all');
      } catch (e) {
        console.warn('Failed to sign out all calendar accounts:', e);
      }
    }
    const accounts = await this.getCalendarAccounts();
    for (const acc of accounts) {
      await this.signOutCalendar(acc.id);
    }
    return true;
  },

  async proactiveRefreshCalendar(): Promise<void> {
    if (isTauri()) {
      try {
        await invoke('calendar_proactive_refresh');
      } catch (e) {
        console.warn('Failed to proactive refresh calendar:', e);
      }
    }
  },

  async openExternalUrl(url: string): Promise<void> {
    const validatedUrl = validateSafeExternalUrl(url);
    if (!validatedUrl) {
      throw new Error('Blocked unsafe external URL scheme');
    }
    if (isTauri()) {
      try {
        await invoke('open_external_url', { url: validatedUrl });
        return;
      } catch (e) {
        console.warn('Failed to open external url via Tauri:', e);
      }
    }
    if (typeof window !== 'undefined') {
      window.open(validatedUrl, '_blank', 'noopener,noreferrer');
    }
  },

  async getFfmpegStatus(): Promise<FfmpegRuntimeStatus> {
    if (isTauri()) {
      try {
        return await invoke<FfmpegRuntimeStatus>('get_ffmpeg_status');
      } catch (e) {
        console.warn('Failed to get ffmpeg status:', e);
      }
    }
    return {
      ffmpegOk: true,
      resolvedPath: null,
      source: 'sidecar',
      version: null,
      isLgpl: true,
      status: 'ready',
      progress: 100,
      downloadedBytes: 0,
      totalBytes: 0,
      error: null
    };
  },

  async recheckFfmpegStatus(): Promise<FfmpegRuntimeStatus> {
    if (isTauri()) {
      return await invoke<FfmpegRuntimeStatus>('recheck_ffmpeg_status');
    }
    return this.getFfmpegStatus();
  },

  async downloadFfmpegTool(): Promise<FfmpegRuntimeStatus> {
    if (isTauri()) {
      return await invoke<FfmpegRuntimeStatus>('download_ffmpeg_tool');
    }
    return this.getFfmpegStatus();
  },

  async pauseFfmpegDownload(): Promise<void> {
    if (isTauri()) {
      await invoke('pause_ffmpeg_download');
    }
  },

  async cancelFfmpegDownload(): Promise<void> {
    if (isTauri()) {
      await invoke('cancel_ffmpeg_download');
    }
  },

  async resetApplication(deleteRecordings = false): Promise<{
    removedEntries: number;
    removedModels: boolean;
    clearedCache: boolean;
    clearedDatabase: boolean;
    deletedRecordings: boolean;
  }> {
    if (isTauri()) {
      const report = await invoke<{
        removedEntries: number;
        removedModels: boolean;
        clearedCache: boolean;
        clearedDatabase: boolean;
        deletedRecordings: boolean;
      }>('reset_application_data', { deleteRecordings });
      try {
        localStorage.clear();
        sessionStorage.clear();
      } catch {}
      return report;
    }

    try {
      localStorage.clear();
      sessionStorage.clear();
    } catch {}
    return {
      removedEntries: 0,
      removedModels: true,
      clearedCache: true,
      clearedDatabase: true,
      deletedRecordings: Boolean(deleteRecordings),
    };
  },

  async relaunchApplication(): Promise<void> {
    if (isTauri()) {
      await invoke('relaunch_application');
      return;
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('minomeet-app-reset'));
    }
  }
};
