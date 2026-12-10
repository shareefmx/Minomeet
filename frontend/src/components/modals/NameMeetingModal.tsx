// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { useState, useEffect, useRef } from 'react';
import { useMeeting } from '../../context/MeetingContext';
import { api } from '../../services/api';
import { validateMeetingTitle } from '../../utils/titleValidator';
import { notifyAiError, parseAiError } from '../../utils/aiErrorNotifier';
import { Sparkles, X, Check, Clock, FileText, Loader2, Wand2 } from 'lucide-react';

export const NameMeetingModal: React.FC = () => {
  const {
    modals,
    meetingToName,
    closeNameMeetingModal,
    confirmNameMeeting,
    skipNameMeeting,
    isGeneratingSummary
  } = useMeeting();

  const [title, setTitle] = useState('');
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [hasAiSuggested, setHasAiSuggested] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (meetingToName) {
      setTitle(meetingToName.defaultTitle || '');
      setHasAiSuggested(false);
      setErrorMessage(null);
      setTimeout(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          inputRef.current.select();
        }
      }, 60);
    }
  }, [meetingToName]);

  if (!modals.nameMeeting || !meetingToName) return null;

  const handleSuggestWithAi = async () => {
    if (isSuggesting || !meetingToName) return;
    setIsSuggesting(true);
    setErrorMessage(null);
    try {
      let transcriptToUse = meetingToName.transcript;
      if (!transcriptToUse || transcriptToUse.length === 0) {
        try {
          const fullMeeting = await api.getMeeting(meetingToName.meetingId);
          if (fullMeeting?.transcript && fullMeeting.transcript.length > 0) {
            transcriptToUse = fullMeeting.transcript;
          }
        } catch (e) {
          console.warn('[NameMeetingModal] Could not reload full meeting transcript:', e);
        }
      }

      const suggested = await api.suggestMeetingTitle(
        transcriptToUse || [],
        meetingToName.defaultTitle
      );
      if (suggested && suggested.trim()) {
        setTitle(suggested.trim());
        setHasAiSuggested(true);
      }
    } catch (e: unknown) {
      const parsed = parseAiError(e);
      setErrorMessage(`AI not working: ${parsed.message}`);
      notifyAiError({
        feature: 'Title Suggestion',
        code: parsed.code,
        message: parsed.message,
        onRetry: handleSuggestWithAi
      });
    } finally {
      setIsSuggesting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateMeetingTitle(title || meetingToName.defaultTitle);
    if (!validation.valid) {
      setErrorMessage(validation.error || 'Please enter a valid title.');
      return;
    }
    setErrorMessage(null);
    confirmNameMeeting(validation.title);
  };

  const shouldAutoSummarize = meetingToName.shouldAutoSummarize ?? true;
  const segmentCount = meetingToName.transcript?.length || 0;

  return (
    <div className="fixed inset-0 bg-[#0f1117]/65 backdrop-blur-xs flex items-center justify-center z-50 p-3 sm:p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl shadow-2xl border border-[#e5e7eb] w-[calc(100vw-2rem)] max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto no-scrollbar animate-in zoom-in-95 duration-150 p-5 sm:p-6 flex flex-col gap-4">
        
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[#e5e7eb]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#2563eb] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-[#2563eb]" />
            </div>
            <div>
              <h3 className="font-bold text-base text-[#111827]">Name This Meeting</h3>
              <p className="text-xs text-[#6b7280]">
                {shouldAutoSummarize
                  ? 'Name your meeting note before generating summary minutes.'
                  : 'Give your meeting note a clear, descriptive title.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={skipNameMeeting}
            className="text-gray-400 hover:text-gray-600 p-1.5 rounded-lg hover:bg-gray-100 transition cursor-pointer"
            title="Skip and use default name"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Meeting Metadata Pill */}
        <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#f9fafb] border border-[#e5e7eb] text-xs text-[#4b5563]">
          <div className="flex items-center gap-3 flex-wrap">
            {meetingToName.duration && (
              <span className="inline-flex items-center gap-1 font-semibold">
                <Clock className="w-3.5 h-3.5 text-[#2563eb]" />
                <span>{meetingToName.duration}</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1 font-semibold">
              <FileText className="w-3.5 h-3.5 text-[#059669]" />
              <span>{segmentCount} transcript segment{segmentCount === 1 ? '' : 's'}</span>
            </span>
          </div>
          <span className="rounded-md px-2 py-0.5 text-[11px] font-bold text-[#059669] bg-[#ecfdf5] border border-[#a7f3d0]">
            Transcribed &amp; Saved
          </span>
        </div>

        {/* Title Input Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-[11px] font-bold uppercase text-[#6b7280]">
                Meeting Title
              </label>
              <span className="text-[11px] font-medium text-[#9ca3af]">
                {title.length} / 120
              </span>
            </div>

            <div className="relative">
              <input
                ref={inputRef}
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                maxLength={120}
                placeholder="e.g. Q4 Product Strategy Review…"
                className={`w-full px-3.5 py-2.5 text-sm font-semibold text-[#111827] bg-white border rounded-xl focus:outline-none transition ${
                  errorMessage
                    ? 'border-red-400 focus:border-red-500 focus:ring-1 focus:ring-red-500'
                    : 'border-[#d6dbe2] focus:border-[#2563eb] focus:ring-1 focus:ring-[#2563eb]'
                }`}
              />
            </div>

            {errorMessage && (
              <p className="mt-1.5 text-xs text-red-600 font-medium">
                {errorMessage}
              </p>
            )}

            {hasAiSuggested && (
              <div className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-[#1d4ed8] bg-[#eff6ff] border border-[#bfdbfe] px-2.5 py-1 rounded-lg">
                <Sparkles className="w-3.5 h-3.5 text-[#2563eb] shrink-0" />
                <span>Suggested by AI based on transcript topics</span>
              </div>
            )}
          </div>

          {/* AI Suggest Button Banner */}
          <div className="rounded-xl border border-blue-100 bg-gradient-to-r from-[#eff6ff] to-[#dbeafe] p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#1e3a8a]">
                Need a quick title?
              </p>
              <p className="text-[11px] text-[#4b5563] truncate">
                AI analyzes dialogue lines to suggest a concise, professional name.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSuggestWithAi}
              disabled={isSuggesting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#93c5fd] text-[#1d4ed8] hover:bg-[#eff6ff] text-xs font-bold shadow-xs transition cursor-pointer shrink-0 disabled:opacity-50 active:scale-95"
            >
              {isSuggesting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563eb]" />
                  <span>Analyzing…</span>
                </>
              ) : (
                <>
                  <Wand2 className="w-3.5 h-3.5 text-[#2563eb]" />
                  <span>Suggest with AI</span>
                </>
              )}
            </button>
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-between pt-2 border-t border-[#f1f3f5]">
            <button
              type="button"
              onClick={skipNameMeeting}
              className="px-3.5 py-2 text-xs font-semibold text-[#6b7280] hover:text-[#111827] hover:bg-gray-100 rounded-xl transition cursor-pointer"
            >
              Skip (Use default)
            </button>

            <button
              type="submit"
              disabled={isGeneratingSummary || !title.trim()}
              className="inline-flex items-center gap-1.5 px-4 sm:px-5 py-2 text-xs font-bold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-xl shadow-xs transition active:scale-95 disabled:opacity-50 cursor-pointer"
            >
              {isGeneratingSummary ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Generating…</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>
                    {shouldAutoSummarize ? 'Save & Generate Summary' : 'Save Title'}
                  </span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
