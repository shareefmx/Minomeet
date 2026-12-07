// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { useCallback, useEffect, useRef, useState } from 'react';

export interface UnifiedProgressState {
  jobId: string | null;
  phase: string;
  phasePercent: number;
  overallPercent: number;
  message: string;
  elapsedMs: number;
  waiting: boolean;
  stalled: boolean;
  status: 'idle' | 'running' | 'done' | 'cancelled' | 'failed';
}

export interface ProgressUpdateInput {
  jobId?: string;
  phase?: string;
  stage?: string;
  phasePercent?: number;
  stagePercent?: number;
  overallPercent?: number;
  message?: string;
  stageLabel?: string;
  elapsedMs?: number;
  waiting?: boolean;
}

const INITIAL_PROGRESS_STATE: UnifiedProgressState = {
  jobId: null,
  phase: 'idle',
  phasePercent: 0,
  overallPercent: 0,
  message: '',
  elapsedMs: 0,
  waiting: false,
  stalled: false,
  status: 'idle',
};

/**
 * Shared monotonic progress hook for Import, Transcript Enhance, and MOM generation.
 * Enforces jobId isolation, clamps active percent to 1..99 until committed,
 * tracks live elapsed time, and flags a stall if no event arrives for >=30s.
 */
export function useOperationProgress(stallThresholdMs = 30_000) {
  const [state, setState] = useState<UnifiedProgressState>(INITIAL_PROGRESS_STATE);
  const activeJobIdRef = useRef<string | null>(null);
  const startedAtRef = useRef<number>(0);
  const lastEventAtRef = useRef<number>(0);

  const start = useCallback((jobId: string, initialPhase = 'reading', initialMessage = 'Starting...') => {
    const now = Date.now();
    activeJobIdRef.current = jobId;
    startedAtRef.current = now;
    lastEventAtRef.current = now;
    setState({
      jobId,
      phase: initialPhase,
      phasePercent: 0,
      overallPercent: 1,
      message: initialMessage,
      elapsedMs: 0,
      waiting: true,
      stalled: false,
      status: 'running',
    });
  }, []);

  const bindJobId = useCallback((jobId: string) => {
    activeJobIdRef.current = jobId;
    setState((prev) => ({ ...prev, jobId }));
  }, []);

  const update = useCallback((input: ProgressUpdateInput) => {
    if (input.jobId && activeJobIdRef.current && input.jobId !== activeJobIdRef.current) {
      return;
    }
    const now = Date.now();
    lastEventAtRef.current = now;
    setState((prev) => {
      if (prev.status !== 'running') return prev;
      const incomingOverall =
        typeof input.overallPercent === 'number'
          ? Math.max(1, Math.min(99, Math.round(input.overallPercent)))
          : prev.overallPercent;
      const monotonicOverall = Math.max(prev.overallPercent, incomingOverall);
      const rawPhasePct = input.phasePercent ?? input.stagePercent ?? prev.phasePercent;
      const boundedPhasePct = Math.max(0, Math.min(100, Math.round(rawPhasePct)));
      return {
        ...prev,
        jobId: input.jobId || prev.jobId,
        phase: input.phase || input.stage || prev.phase,
        phasePercent: boundedPhasePct,
        overallPercent: monotonicOverall,
        message: input.message || input.stageLabel || prev.message,
        elapsedMs:
          typeof input.elapsedMs === 'number'
            ? input.elapsedMs
            : Math.max(0, now - startedAtRef.current),
        waiting: typeof input.waiting === 'boolean' ? input.waiting : prev.waiting,
        stalled: false,
      };
    });
  }, []);

  const commitComplete = useCallback((message = 'Completed', jobId?: string) => {
    if (jobId && activeJobIdRef.current && jobId !== activeJobIdRef.current) {
      return;
    }
    setState((prev) => ({
      ...prev,
      phase: 'done',
      phasePercent: 100,
      overallPercent: 100,
      message,
      waiting: false,
      stalled: false,
      elapsedMs: startedAtRef.current ? Date.now() - startedAtRef.current : prev.elapsedMs,
      status: 'done',
    }));
  }, []);

  const markCancelled = useCallback((message = 'Cancelled', jobId?: string) => {
    if (jobId && activeJobIdRef.current && jobId !== activeJobIdRef.current) {
      return;
    }
    setState((prev) => ({
      ...prev,
      phase: 'cancelled',
      overallPercent: Math.min(99, prev.overallPercent),
      message,
      waiting: false,
      stalled: false,
      status: 'cancelled',
    }));
  }, []);

  const markFailed = useCallback((message = 'Failed', jobId?: string) => {
    if (jobId && activeJobIdRef.current && jobId !== activeJobIdRef.current) {
      return;
    }
    setState((prev) => ({
      ...prev,
      phase: 'failed',
      overallPercent: Math.min(99, prev.overallPercent),
      message,
      waiting: false,
      stalled: false,
      status: 'failed',
    }));
  }, []);

  const reset = useCallback(() => {
    activeJobIdRef.current = null;
    startedAtRef.current = 0;
    lastEventAtRef.current = 0;
    setState(INITIAL_PROGRESS_STATE);
  }, []);

  useEffect(() => {
    if (state.status !== 'running') return;
    const interval = setInterval(() => {
      const now = Date.now();
      const sinceLast = now - (lastEventAtRef.current || now);
      setState((prev) => {
        if (prev.status !== 'running') return prev;
        return {
          ...prev,
          elapsedMs: startedAtRef.current ? now - startedAtRef.current : prev.elapsedMs,
          stalled: sinceLast >= stallThresholdMs,
        };
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [state.status, stallThresholdMs]);

  return {
    progress: state,
    activeJobIdRef,
    start,
    bindJobId,
    update,
    commitComplete,
    markCancelled,
    markFailed,
    reset,
  };
}
