// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, Settings, X } from 'lucide-react';
import { useMeeting } from '../context/MeetingContext';
import {
  AiErrorNotification,
  dismissAiError,
  subscribeAiErrors
} from '../utils/aiErrorNotifier';

export const AiErrorToastHost: React.FC = () => {
  const { navigateToAIModelSettings } = useMeeting();
  const [items, setItems] = useState<AiErrorNotification[]>([]);

  useEffect(() => {
    return subscribeAiErrors(setItems);
  }, []);

  useEffect(() => {
    if (items.length === 0) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const latest = items[items.length - 1];
        if (latest) dismissAiError(latest.id);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [items]);

  if (items.length === 0) return null;

  return (
    <div
      className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2rem)] pointer-events-none font-sans"
      aria-live="assertive"
      aria-label="AI error notifications"
    >
      {items.map((item) => {
        const isWarning = item.code === 'not_configured' || item.code === 'model_not_loaded' || item.code === 'quota';
        return (
          <div
            key={item.id}
            role="alert"
            className="pointer-events-auto bg-white rounded-2xl border border-[#e5e7eb] shadow-xl p-4 animate-in fade-in slide-in-from-bottom-3 duration-200"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5 border ${
                    isWarning
                      ? 'bg-[#fffbeb] text-[#d97706] border-[#fde68a]'
                      : 'bg-[#fef2f2] text-[#dc2626] border-[#fecaca]'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h4 className="text-xs font-bold text-[#111827] tracking-tight">
                      AI not working
                    </h4>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[#eff6ff] text-[#1d4ed8] border border-[#bfdbfe]">
                      {item.feature}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md border ${
                        isWarning
                          ? 'bg-[#fffbeb] text-[#b45309] border-[#fde68a]'
                          : 'bg-[#fef2f2] text-[#b91c1c] border-[#fecaca]'
                      }`}
                    >
                      {item.shortReason}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#4b5563] leading-snug break-words">
                    {item.message}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => dismissAiError(item.id)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 transition cursor-pointer flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]/40"
                aria-label={`Close ${item.feature} AI error notification`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 mt-3 pt-2.5 border-t border-[#f3f4f6]">
              {item.onRetry && (
                <button
                  type="button"
                  onClick={() => {
                    const retryFn = item.onRetry;
                    dismissAiError(item.id);
                    retryFn?.();
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-[#374151] hover:text-[#111827] bg-white hover:bg-[#f9fafb] border border-[#d1d5db] rounded-xl transition cursor-pointer inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]/40"
                >
                  <RefreshCw className="w-3 h-3 text-[#2563eb]" />
                  <span>Retry</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  dismissAiError(item.id);
                  navigateToAIModelSettings();
                }}
                className="px-3.5 py-1.5 text-xs font-bold text-white bg-gradient-to-br from-[#3b82f6] to-[#1d4ed8] hover:brightness-105 rounded-xl shadow-xs transition cursor-pointer inline-flex items-center gap-1.5 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]/40"
              >
                <Settings className="w-3 h-3" />
                <span>Open AI settings</span>
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default AiErrorToastHost;
