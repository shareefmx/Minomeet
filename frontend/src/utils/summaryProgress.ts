// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

const STORAGE_KEY = 'minomeet_mom_generation_timing_v1';

export interface GenerationTimingRecord {
  durationMs: number;
  transcriptChars: number;
  updatedAt: number;
}

type TimingHistoryMap = Record<string, GenerationTimingRecord>;

function normalizeTimingKey(provider?: string | null, modelId?: string | null): string {
  const prov = (provider || 'builtin-ai').trim().toLowerCase();
  const model = (modelId || 'default').trim().toLowerCase();
  return `${prov}:${model}`;
}

export function isLocalAiProvider(provider?: string | null): boolean {
  const norm = (provider || '').trim().toLowerCase();
  return (
    !norm ||
    norm === 'builtin-ai' ||
    norm === 'built-in neural ai (local)' ||
    norm.includes('built-in') ||
    norm === 'ollama' ||
    norm.includes('ollama')
  );
}

export function estimateSummaryGenerationMs(params: {
  provider?: string | null;
  modelId?: string | null;
  transcriptChars: number;
  previousMeetingGenMs?: number | null;
  history?: TimingHistoryMap;
}): number {
  const chars = Math.max(0, params.transcriptChars || 0);

  if (params.previousMeetingGenMs && params.previousMeetingGenMs >= 2_000) {
    return Math.min(180_000, Math.max(4_000, Math.round(params.previousMeetingGenMs)));
  }

  const key = normalizeTimingKey(params.provider, params.modelId);
  const record = params.history?.[key] ?? loadTimingHistory()[key];
  if (record && record.durationMs >= 2_000) {
    const baseChars = Math.max(400, record.transcriptChars || 1_200);
    const ratio = chars > 0 ? Math.min(2.5, Math.max(0.65, chars / baseChars)) : 1;
    return Math.min(180_000, Math.max(4_000, Math.round(record.durationMs * ratio)));
  }

  const isLocal = isLocalAiProvider(params.provider);
  const baseMs = isLocal ? 12_000 : 5_000;
  const msPerChar = isLocal ? 3.5 : 1.0;
  return Math.min(90_000, Math.max(isLocal ? 12_000 : 5_000, Math.round(baseMs + chars * msPerChar)));
}

export function loadTimingHistory(): TimingHistoryMap {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function recordSummaryGenerationTiming(params: {
  provider?: string | null;
  modelId?: string | null;
  durationMs: number;
  transcriptChars: number;
}): void {
  if (typeof localStorage === 'undefined') return;
  const durationMs = Math.round(params.durationMs);
  if (!Number.isFinite(durationMs) || durationMs < 1_500 || durationMs > 300_000) {
    return;
  }
  try {
    const key = normalizeTimingKey(params.provider, params.modelId);
    const history = loadTimingHistory();
    const prev = history[key];
    const blendedDuration = prev
      ? Math.round(durationMs * 0.65 + prev.durationMs * 0.35)
      : durationMs;
    const blendedChars = prev
      ? Math.round(Math.max(0, params.transcriptChars) * 0.65 + prev.transcriptChars * 0.35)
      : Math.max(0, params.transcriptChars);
    history[key] = {
      durationMs: blendedDuration,
      transcriptChars: blendedChars,
      updatedAt: Date.now(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
  } catch {
    // Ignore storage quota or sandbox errors
  }
}

/**
 * Computes monotonic summary progress in 1..99 advancing at constant speed
 * across estimatedDurationMs (1% -> 98% linearly, then easing into 99% if overtime).
 */
export function calculateUniformSummaryProgress(
  elapsedMs: number,
  estimatedDurationMs: number
): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 1;
  const safeDuration = Math.max(2_000, estimatedDurationMs || 15_000);
  const progress = 1 + (elapsedMs / safeDuration) * 97;
  if (progress <= 98) {
    return Math.max(1, Math.min(98, Math.floor(progress)));
  }
  // If generation takes slightly longer than estimated, softly reach 99 without stalling below 98
  const overtimeRatio = (elapsedMs - safeDuration) / (safeDuration * 0.25);
  return overtimeRatio >= 0.5 ? 99 : 98;
}
