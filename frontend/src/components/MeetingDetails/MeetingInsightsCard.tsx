'use client';
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { useMemo } from 'react';
import { Transcript } from '@/types';
import { Activity, Clock, Hash, Zap, Users, BarChart3 } from 'lucide-react';

interface MeetingInsightsCardProps {
  transcripts: Transcript[];
  durationSeconds?: number;
  meetingTitle: string;
}

export function MeetingInsightsCard({
  transcripts,
  durationSeconds = 0,
  meetingTitle,
}: MeetingInsightsCardProps) {
  const metrics = useMemo(() => {
    if (!transcripts || transcripts.length === 0) {
      return null;
    }

    let totalWords = 0;
    const wordFreq: Record<string, number> = {};
    const stopWords = new Set([
      'the', 'and', 'to', 'of', 'a', 'in', 'that', 'is', 'it', 'was', 'for', 'on', 'with', 'as',
      'this', 'at', 'by', 'from', 'be', 'or', 'an', 'are', 'we', 'you', 'i', 'they', 'have', 'has',
      'had', 'not', 'but', 'what', 'all', 'were', 'when', 'so', 'there', 'can', 'if', 'about', 'just',
      'like', 'going', 'know', 'think', 'yeah', 'okay', 'right', 'would', 'should', 'could', 'well',
      'also', 'get', 'then', 'into', 'our', 'them', 'see', 'now', 'want', 'how'
    ]);

    transcripts.forEach((t) => {
      const words = (t.text || '').toLowerCase().match(/[a-z0-9_-]{3,}/g) || [];
      totalWords += words.length;

      words.forEach((w) => {
        if (!stopWords.has(w) && w.length >= 4) {
          wordFreq[w] = (wordFreq[w] || 0) + 1;
        }
      });
    });

    // Effective meeting duration in minutes
    let effectiveMinutes = durationSeconds > 0 ? durationSeconds / 60 : 0;
    if (effectiveMinutes <= 0 && transcripts.length > 0) {
      // Estimate from last timestamp if available
      const last = transcripts[transcripts.length - 1];
      const lastEndTime = last.audio_end_time ?? last.chunk_start_time;
      if (lastEndTime && lastEndTime > 0) {
        effectiveMinutes = lastEndTime / 60;
      } else {
        effectiveMinutes = Math.max(1, totalWords / 130);
      }
    }

    const wpm = effectiveMinutes > 0 ? Math.round(totalWords / effectiveMinutes) : 0;

    let paceLabel = 'Optimal';
    let paceColor = 'text-emerald-700 bg-emerald-50 dark:bg-emerald-900/30 dark:text-emerald-400 border-emerald-200';
    if (wpm < 110) {
      paceLabel = 'Deliberate';
      paceColor = 'text-blue-700 bg-blue-50 dark:bg-blue-900/30 dark:text-blue-400 border-blue-200';
    } else if (wpm > 165) {
      paceLabel = 'Fast';
      paceColor = 'text-amber-700 bg-amber-50 dark:bg-amber-900/30 dark:text-amber-400 border-amber-200';
    }

    // Top 5 topic keywords
    const topKeywords = Object.entries(wordFreq)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([word]) => word.charAt(0).toUpperCase() + word.slice(1));

    return {
      totalWords,
      wpm,
      paceLabel,
      paceColor,
      turnCount: transcripts.length,
      topKeywords,
      durationMinutes: Math.round(effectiveMinutes),
    };
  }, [transcripts, durationSeconds]);

  if (!metrics || metrics.totalWords === 0) {
    return null;
  }

  return (
    <div className="bg-white dark:bg-slate-800/80 rounded-xl p-3 border border-gray-200/80 dark:border-slate-700 shadow-sm mb-3">
      <div className="flex items-center justify-between mb-2 pb-2 border-b border-gray-100 dark:border-slate-700/60">
        <div className="flex items-center gap-1.5">
          <Activity className="w-3.5 h-3.5 text-blue-600" />
          <h4 className="text-xs font-bold text-gray-800 dark:text-gray-200">
            Meeting Intelligence & Discussion Dynamics
          </h4>
        </div>
        <span className="text-[10px] text-gray-500 font-medium">
          {metrics.totalWords.toLocaleString()} words spoken
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {/* Speaking Pace */}
        <div className="bg-gray-50/70 dark:bg-slate-900/40 p-2 rounded-lg border border-gray-100 dark:border-slate-800">
          <div className="flex items-center gap-1 text-[10px] text-gray-500 mb-0.5">
            <Zap className="w-3 h-3 text-amber-500" />
            <span>Speaking Pace</span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-sm font-bold text-gray-900 dark:text-white">
              {metrics.wpm}
            </span>
            <span className="text-[9px] text-gray-500">WPM</span>
            <span
              className={`text-[9px] font-semibold px-1 py-0.2 rounded border ml-auto ${metrics.paceColor}`}
            >
              {metrics.paceLabel}
            </span>
          </div>
        </div>

        {/* Utterances / Turns */}
        <div className="bg-gray-50/70 dark:bg-slate-900/40 p-2 rounded-lg border border-gray-100 dark:border-slate-800">
          <div className="flex items-center gap-1 text-[10px] text-gray-500 mb-0.5">
            <Users className="w-3 h-3 text-blue-500" />
            <span>Speech Segments</span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-sm font-bold text-gray-900 dark:text-white">
              {metrics.turnCount}
            </span>
            <span className="text-[9px] text-gray-500">turns</span>
            <span className="text-[9px] text-gray-400 ml-auto">
              ~{Math.max(1, Math.round(metrics.totalWords / metrics.turnCount))} w/turn
            </span>
          </div>
        </div>

        {/* Estimated Duration */}
        <div className="bg-gray-50/70 dark:bg-slate-900/40 p-2 rounded-lg border border-gray-100 dark:border-slate-800">
          <div className="flex items-center gap-1 text-[10px] text-gray-500 mb-0.5">
            <Clock className="w-3 h-3 text-[#2563eb]" />
            <span>Active Duration</span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-sm font-bold text-gray-900 dark:text-white">
              {metrics.durationMinutes}
            </span>
            <span className="text-[9px] text-gray-500">min</span>
            <span className="text-[9px] text-emerald-600 font-medium ml-auto">
              100% On-Device
            </span>
          </div>
        </div>
      </div>

      {/* Auto-extracted Topics */}
      {metrics.topKeywords.length > 0 && (
        <div className="mt-2.5 pt-2 border-t border-gray-100 dark:border-slate-700/60 flex items-center gap-1.5 overflow-x-auto">
          <span className="text-[10px] text-gray-400 font-medium flex items-center gap-0.5 shrink-0">
            <Hash className="w-2.5 h-2.5 text-blue-500" />
            Topics:
          </span>
          <div className="flex items-center gap-1 flex-wrap">
            {metrics.topKeywords.map((kw, i) => (
              <span
                key={i}
                className="text-[10px] font-medium text-gray-600 dark:text-gray-300 bg-blue-50/60 dark:bg-slate-700/50 hover:bg-blue-100 dark:hover:bg-slate-700 px-1.5 py-0.5 rounded transition-colors"
              >
                #{kw}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
