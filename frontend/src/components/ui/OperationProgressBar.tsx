'use client';
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { Loader2, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface OperationProgressBarProps {
  percent: number;
  phase?: string;
  phasePercent?: number;
  message?: string;
  elapsedMs?: number;
  waiting?: boolean;
  stalled?: boolean;
  status?: 'idle' | 'running' | 'done' | 'cancelled' | 'failed';
  onCancel?: () => void;
  cancelLabel?: string;
  isCancelling?: boolean;
  compact?: boolean;
  className?: string;
}

export function formatElapsedMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function OperationProgressBar({
  percent,
  phase,
  phasePercent,
  message,
  elapsedMs = 0,
  waiting = false,
  stalled = false,
  status = 'running',
  onCancel,
  cancelLabel = 'Cancel',
  isCancelling = false,
  compact = false,
  className,
}: OperationProgressBarProps) {
  const clampedPercent =
    status === 'done'
      ? 100
      : Math.max(1, Math.min(99, Math.round(percent || 0)));

  return (
    <div className={cn('w-full space-y-2', className)}>
      <div className="w-full h-2.5 bg-[#e2e8f0] dark:bg-neutral-800 rounded-full overflow-hidden p-0.5 relative">
        <div
          className={cn(
            'h-full rounded-full transition-all duration-300 ease-out relative overflow-hidden',
            status === 'done'
              ? 'bg-gradient-to-r from-green-500 to-emerald-600'
              : status === 'failed'
              ? 'bg-gradient-to-r from-red-500 to-rose-600'
              : status === 'cancelled'
              ? 'bg-gradient-to-r from-amber-500 to-orange-500'
              : 'bg-[linear-gradient(135deg,#3b82f6,#1d4ed8)]'
          )}
          style={{ width: `${clampedPercent}%` }}
        >
          {status === 'running' && waiting && (
            <div
              data-testid="progress-indeterminate-shimmer"
              className="absolute inset-0 bg-white/35 animate-shimmer w-1/2"
            />
          )}
        </div>
      </div>

      {!compact && (
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#6b7280] dark:text-neutral-400">
          <div className="flex items-center gap-1.5 min-w-0">
            {status === 'running' && (
              <Loader2 className="w-3 h-3 text-[#2563eb] animate-spin flex-none" />
            )}
            {status === 'done' && (
              <CheckCircle2 className="w-3 h-3 text-green-600 flex-none" />
            )}
            <span className="truncate">
              {message || phase || 'Processing'}
              {typeof phasePercent === 'number' && status === 'running' ? ` (${phasePercent}%)` : ''}
            </span>
          </div>
          <div className="flex items-center gap-2 flex-none">
            <span className="font-bold text-[#111827] dark:text-neutral-100 tabular-nums">
              {clampedPercent}%
            </span>
            <span>&bull;</span>
            <span className="tabular-nums">{formatElapsedMs(elapsedMs)}</span>
            {status === 'running' && onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="ml-1 px-2 py-0.5 rounded-md border border-red-200 text-red-600 hover:bg-red-50 font-sans font-semibold cursor-pointer"
              >
                {isCancelling ? 'Cancelling...' : cancelLabel}
              </button>
            )}
          </div>
        </div>
      )}

      {status === 'running' && stalled && (
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 flex-none" />
          <span>Taking longer than expected (30s+). You can continue waiting or cancel safely.</span>
        </div>
      )}
    </div>
  );
}
