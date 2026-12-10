// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

export type AiErrorCode =
  | 'invalid_key'
  | 'quota'
  | 'offline'
  | 'timeout'
  | 'model_not_loaded'
  | 'not_configured'
  | 'context_too_long'
  | 'provider_error';

export interface AiErrorInput {
  feature: string;
  code?: string;
  message?: string;
  onRetry?: () => void;
}

export interface AiErrorNotification {
  id: string;
  feature: string;
  code: AiErrorCode;
  shortReason: string;
  message: string;
  onRetry?: () => void;
  createdAt: number;
}

const DEDUP_WINDOW_MS = 30_000;
const AUTO_HIDE_MS = 12_000;
const MAX_STACK = 3;

let notificationsEnabled = true;
let activeNotifications: AiErrorNotification[] = [];
const lastSeenMap = new Map<string, number>();
const listeners = new Set<(items: AiErrorNotification[]) => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

export function setAiNotificationsEnabled(enabled: boolean) {
  notificationsEnabled = enabled;
}

export function getAiNotificationsEnabled(): boolean {
  return notificationsEnabled;
}

export function normalizeAiErrorCode(rawCode?: string, rawMessage?: string): AiErrorCode {
  const code = (rawCode || '').trim().toLowerCase();
  const msg = (rawMessage || '').trim().toLowerCase();

  if (code === 'invalid_key' || msg.includes('invalid api key') || msg.includes('401') || msg.includes('403') || msg.includes('unauthorized')) {
    return 'invalid_key';
  }
  if (code === 'quota' || msg.includes('quota') || msg.includes('rate limit') || msg.includes('429')) {
    return 'quota';
  }
  if (code === 'offline' || msg.includes('offline') || msg.includes('network') || msg.includes('connection refused') || msg.includes('failed to connect')) {
    return 'offline';
  }
  if (code === 'timeout' || msg.includes('timeout') || msg.includes('timed out')) {
    return 'timeout';
  }
  if (code === 'model_not_loaded' || msg.includes('not loaded') || msg.includes('not installed') || msg.includes('gguf')) {
    return 'model_not_loaded';
  }
  if (code === 'not_configured' || code === 'not_ready' || msg.includes('no api key') || msg.includes('not configured') || msg.includes('not set up')) {
    return 'not_configured';
  }
  if (code === 'context_too_long' || msg.includes('context') || msg.includes('token limit')) {
    return 'context_too_long';
  }
  return 'provider_error';
}

export function getShortReasonLabel(code: AiErrorCode): string {
  switch (code) {
    case 'invalid_key':
      return 'Invalid key';
    case 'quota':
      return 'Quota exceeded';
    case 'offline':
      return 'Offline';
    case 'timeout':
      return 'Timeout';
    case 'model_not_loaded':
      return 'Model not loaded';
    case 'not_configured':
      return 'Not set up';
    case 'context_too_long':
      return 'Input too long';
    case 'provider_error':
    default:
      return 'AI provider error';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseErrorPayload(value: unknown, fallbackMessage: string): { code: string; message: string } {
  if (!isRecord(value)) return { code: '', message: fallbackMessage };
  return {
    code: typeof value.code === 'string' ? value.code : '',
    message: typeof value.message === 'string' && value.message ? value.message : fallbackMessage,
  };
}

export function parseAiError(err: unknown): { code: AiErrorCode; message: string } {
  let rawMsg = '';
  let rawCode = '';

  if (typeof err === 'string') {
    const trimmed = err.trim();
    if (trimmed.startsWith('{')) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        const payload = parseErrorPayload(parsed, trimmed);
        rawCode = payload.code;
        rawMsg = payload.message;
      } catch {
        rawMsg = trimmed;
      }
    } else {
      rawMsg = trimmed;
    }
  } else if (isRecord(err)) {
    rawCode = typeof err.code === 'string' ? err.code : '';
    const msgStr = typeof err.message === 'string' ? err.message.trim() : '';
    if (msgStr.startsWith('{')) {
      try {
        const parsed: unknown = JSON.parse(msgStr);
        const payload = parseErrorPayload(parsed, msgStr);
        rawCode = rawCode || payload.code;
        rawMsg = payload.message;
      } catch {
        rawMsg = msgStr;
      }
    } else {
      rawMsg = msgStr || String(err);
    }
  }

  const code = normalizeAiErrorCode(rawCode, rawMsg);
  const safeMsg = rawMsg && rawMsg !== '[object Object]' && rawMsg.trim().length > 0
    ? rawMsg.trim()
    : `AI request failed (${getShortReasonLabel(code)}). Check Settings > AI Model.`;

  return { code, message: safeMsg };
}

function emitChange() {
  const snapshot = [...activeNotifications];
  listeners.forEach(fn => {
    try {
      fn(snapshot);
    } catch {}
  });
}

export function subscribeAiErrors(fn: (items: AiErrorNotification[]) => void): () => void {
  listeners.add(fn);
  fn([...activeNotifications]);
  return () => {
    listeners.delete(fn);
  };
}

export function dismissAiError(id: string) {
  const t = timers.get(id);
  if (t) {
    clearTimeout(t);
    timers.delete(id);
  }
  activeNotifications = activeNotifications.filter(item => item.id !== id);
  emitChange();
}

export function clearAllAiErrors() {
  timers.forEach(t => clearTimeout(t));
  timers.clear();
  activeNotifications = [];
  lastSeenMap.clear();
  emitChange();
}

export function notifyAiError(input: AiErrorInput): { shown: boolean; notification: AiErrorNotification } {
  const code = normalizeAiErrorCode(input.code, input.message);
  const cleanMessage = (input.message || '').trim() || `AI error during ${input.feature || 'request'} (${getShortReasonLabel(code)}).`;
  const feature = (input.feature || 'AI Assistant').trim() || 'AI Assistant';
  const now = Date.now();
  const dedupKey = `${feature.toLowerCase()}::${code}::${cleanMessage.toLowerCase()}`;

  const notification: AiErrorNotification = {
    id: `ai-err-${now}-${Math.random().toString(36).slice(2, 7)}`,
    feature,
    code,
    shortReason: getShortReasonLabel(code),
    message: cleanMessage,
    onRetry: input.onRetry,
    createdAt: now,
  };

  if (!notificationsEnabled) {
    return { shown: false, notification };
  }

  const prevTime = lastSeenMap.get(dedupKey);
  if (prevTime !== undefined && now - prevTime < DEDUP_WINDOW_MS) {
    const existing = activeNotifications.find(
      n => `${n.feature.toLowerCase()}::${n.code}::${n.message.toLowerCase()}` === dedupKey
    );
    if (existing) {
      return { shown: false, notification: existing };
    }
    return { shown: false, notification };
  }

  lastSeenMap.set(dedupKey, now);

  // Enforce max stack of 3 cards
  if (activeNotifications.length >= MAX_STACK) {
    const removed = activeNotifications.shift();
    if (removed) {
      const oldTimer = timers.get(removed.id);
      if (oldTimer) {
        clearTimeout(oldTimer);
        timers.delete(removed.id);
      }
    }
  }

  activeNotifications = [...activeNotifications, notification];
  const timer = setTimeout(() => {
    dismissAiError(notification.id);
  }, AUTO_HIDE_MS);
  timers.set(notification.id, timer);
  emitChange();

  return { shown: true, notification };
}
