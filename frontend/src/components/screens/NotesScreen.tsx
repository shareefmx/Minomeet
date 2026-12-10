// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { getErrorMessage } from '@/utils/errors';
import React, { useState, useEffect, useRef } from 'react';
import { useMeeting } from '../../context/MeetingContext';
import { exportService } from '../../services/export';
import { api } from '../../services/api';
import type { DefaultLlmStatus } from '../../services/api';
import type { MOMSummary } from '../../types/meeting';
import {
  Copy,
  FolderOpen,
  Sparkles,
  RefreshCw,
  Globe,
  Cpu,
  FileText,
  Save,
  Plus,
  Check,
  Mail,
  Download,
  Printer,
  ChevronDown,
  Wand2,
  Clock,
  User,
  Edit3,
  Trash2,
  MoreVertical,
  Loader2,
  Bot,
  AlertCircle,
  X,
  Server,
  RotateCcw,
  Languages
} from 'lucide-react';
import { Meeting, ActionItem } from '../../types/meeting';
import { interpreterService } from '../../services/interpreter';
import {
  calculateUniformSummaryProgress,
  estimateSummaryGenerationMs,
  recordSummaryGenerationTiming,
} from '../../utils/summaryProgress';
import { InterpreterTranscriptSegment } from '../../types/interpreter';
import { getEffectiveModelForAgent, AI_PROVIDERS_CONFIG, getAvailableModelsForProvider } from '../../utils/aiModelConfig';
import { notifyAiError, parseAiError } from '../../utils/aiErrorNotifier';
import {
  splitParagraphs,
  splitSentences,
  deleteSummaryParagraph,
  deleteSummarySentence,
  deleteDecisionAt,
  deleteActionItemAt,
  deleteHighlightAt,
  deleteNextStepAt,
  deleteSection,
  deleteCustomSectionItem,
  MomDeletableSection
} from '../../utils/momEditHelpers';
import { ToolbarButton, ToolbarSelect } from '../common/ToolbarButton';
import { listen } from '@tauri-apps/api/event';
import { useOperationProgress } from '../../hooks/useOperationProgress';
import { OperationProgressBar } from '../ui/OperationProgressBar';

interface MomGenerationProgressEvent {
  meetingId: string;
  stageLabel: string;
}

interface TranscriptEnhancementSegment {
  id: string;
  original_text: string;
  enhanced_text: string;
  changed: boolean;
}

interface TranscriptEnhancementProgressEvent {
  meeting_id: string;
  job_id?: string;
  done: number;
  total: number;
  changed_count: number;
  partial_segments?: TranscriptEnhancementSegment[];
  phase: string;
  phasePercent: number;
  overallPercent: number;
  message: string;
  elapsedMs: number;
}

interface TemplateConfig {
  summaryLabel: string;
  decisionsLabel: string;
  actionItemsLabel: string;
  tableCols: {
    owner: string;
    task: string;
    due: string;
    notes: string;
  };
  highlightsLabel: string;
  nextStepsLabel: string;
}

// Configures template-specific variables and field titles without styling changes
const getTemplateConfig = (tmpl: string): TemplateConfig => {
  const t = (tmpl || '').toLowerCase();
  if (t.includes('executive') || t.includes('board') || t.includes('leadership')) {
    return {
      summaryLabel: 'Strategic Executive Briefing',
      decisionsLabel: 'Board Decisions & Strategic Directives',
      actionItemsLabel: 'Strategic Deliverables & Ownership',
      tableCols: {
        owner: 'Strategic Lead',
        task: 'Executive Deliverable',
        due: 'Target Horizon',
        notes: 'Strategic Impact & Notes'
      },
      highlightsLabel: 'Strategic Deliberations & Key Observations',
      nextStepsLabel: 'Strategic Horizon Roadmap'
    };
  }
  if (t.includes('product') || t.includes('design') || t.includes('ux') || t.includes('spec')) {
    return {
      summaryLabel: 'Product Vision & User Problem',
      decisionsLabel: 'Scope Trade-offs & Spec Decisions',
      actionItemsLabel: 'Design System & Component Actions',
      tableCols: {
        owner: 'Designer / PM',
        task: 'UX Flow / Component',
        due: 'Release Target',
        notes: 'Revision Needed'
      },
      highlightsLabel: 'Design Critiques & UX Feedback',
      nextStepsLabel: 'Sprint Release Timeline'
    };
  }
    if (t.includes('standup') || t.includes('engineering') || t.includes('developer') || t.includes('agile') || t.includes('daily')) {
    return {
      summaryLabel: 'Sprint Status & Daily Sync Summary',
      decisionsLabel: 'Architectural Decisions (ADR) & Consensus',
      actionItemsLabel: 'Sprint Tasks & Backlog Assignments',
      tableCols: {
        owner: 'Dev Assignee',
        task: 'Sprint Task / Ticket',
        due: 'Sprint ETA',
        notes: 'Branch / PR Notes'
      },
      highlightsLabel: 'Tech Debates & Blockers Resolved',
      nextStepsLabel: 'Next 24-48h Sprint Goals'
    };
  }
  if (t.includes('sales') || t.includes('client') || t.includes('commercial')) {
    return {
      summaryLabel: 'Client Opportunity & Meeting Overview',
      decisionsLabel: 'Agreed Scope, Commercials & Client Terms',
      actionItemsLabel: 'Commercial Deliverables & Account Tasks',
      tableCols: {
        owner: 'Account Lead',
        task: 'Commercial Deliverable',
        due: 'Client Target Date',
        notes: 'Deal Terms / Notes'
      },
      highlightsLabel: 'Client Pain Points & Core Needs',
      nextStepsLabel: 'Commercial Follow-Up Timeline'
    };
  }
  if (t.includes('retro') || t.includes('milestone') || t.includes('retrospective') || t.includes('project')) {
    return {
      summaryLabel: 'Milestone Review & Retrospective Summary',
      decisionsLabel: 'Milestones Reached & Consensus Items',
      actionItemsLabel: 'Process Improvements & Action Plan',
      tableCols: {
        owner: 'Process Owner',
        task: 'Improvement Task',
        due: 'Target Milestone',
        notes: 'Success Criteria'
      },
      highlightsLabel: 'Retrospective Learnings & Team Feedback',
      nextStepsLabel: 'Upcoming Milestone Release Plan'
    };
  }
  // Default Base Standard MOM
  return {
    summaryLabel: 'Executive Summary',
    decisionsLabel: 'Key Decisions',
    actionItemsLabel: 'Action Items & Ownership',
    tableCols: {
      owner: 'Owner',
      task: 'Task Deliverable',
      due: 'Due Date',
      notes: 'Notes'
    },
    highlightsLabel: 'Discussion Highlights',
    nextStepsLabel: 'Immediate Next Steps'
  };
};

const isGenericSpeaker = (s?: string) => {
  if (!s) return true;
  const clean = s.trim().toLowerCase();
  if (!clean) return true;
  if (['speaker', 'speaker 1', 'speaker 2', 'speaker 3', 'speaker 4', 'you', 'mic', 'system', 'system audio', 'unknown'].includes(clean)) return true;
  if (/^speaker\s*\d*$/i.test(clean)) return true;
  return false;
};

export const NotesScreen: React.FC = () => {
  const {
    settings,
    templates,
    activeMeeting,
    activeTranscriptionModel,
    isGeneratingSummary,
    generateMom,
    generateSummaryForActive,
    cancelSummaryGeneration,
    hasPreviousSummary,
    restorePreviousSummary,
    updateActiveMeeting,
    updateActiveSummary,
    openModal,
    openDeleteModal,
    openRenameModal,
    navigateToAIModelSettings,
    showToast,
    sendDesktopNotification,
    updateSettings
  } = useMeeting();

  const [activeLang, setActiveLang] = useState<string>(activeMeeting?.summary?.language || settings?.defaultLanguage || 'English');
  const [activeTemplate, setActiveTemplate] = useState<string>(activeMeeting?.summary?.template || settings?.defaultTemplate || 'Standard Meeting Notes & MOM');
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);

  const activeMomModel = getEffectiveModelForAgent(settings, 'mom_synthesis');
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportSubmenuOpen, setExportSubmenuOpen] = useState(false);
  const [isExportingPDF, setIsExportingPDF] = useState(false);
  const [optionsMenuOpen, setOptionsMenuOpen] = useState(false);
  const [modelsPopoverOpen, setModelsPopoverOpen] = useState(false);
  const [isEnhancing, setIsEnhancing] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [panelWidth, setPanelWidth] = useState<number>(1200);
  const isCompact = panelWidth < 1100;
  const isNarrow = panelWidth < 760;

  // Primary toolbar selectors (Template, Models, Language) remain visible on the main toolbar at all widths.
  // Responsive wrapping is handled cleanly by flex-wrap and responsive max-widths.

  const exportMenuRef = useRef<HTMLDivElement>(null);
  const optionsMenuRef = useRef<HTMLDivElement>(null);

  const handleExportMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!exportMenuRef.current) return;
    const items = Array.from(
      exportMenuRef.current.querySelectorAll<HTMLButtonElement | HTMLDivElement>(
        '[role="menuitem"]:not([disabled])'
      )
    );
    if (!items.length) return;
    const activeElement = document.activeElement;
    const currentIndex = activeElement instanceof HTMLButtonElement || activeElement instanceof HTMLDivElement
      ? items.indexOf(activeElement)
      : -1;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIndex = currentIndex < items.length - 1 ? currentIndex + 1 : 0;
      items[nextIndex]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIndex = currentIndex > 0 ? currentIndex - 1 : items.length - 1;
      items[prevIndex]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setExportMenuOpen(false);
    }
  };
  const [defaultLlmStatus, setDefaultLlmStatus] = useState<DefaultLlmStatus | null>(null);
  const [isEnhanceConfirmOpen, setIsEnhanceConfirmOpen] = useState(false);
  const [enhanceProgress, setEnhanceProgress] = useState<{ done: number; total: number; changedCount: number } | null>(null);
  const [enhanceReview, setEnhanceReview] = useState<{ changedCount: number; showChanges: boolean } | null>(null);
  const [showRegeneratePrompt, setShowRegeneratePrompt] = useState(false);
  const [enhanceError, setEnhanceError] = useState<{ code: string; message: string } | null>(null);
  const [summaryProgress, setSummaryProgress] = useState<number>(0);
  const [summaryPhase, setSummaryPhase] = useState<string>('Reading transcript');
  const [summaryElapsedSec, setSummaryElapsedSec] = useState<number>(0);
  const [pendingTemplateConfirm, setPendingTemplateConfirm] = useState<string | null>(null);
  const enhanceOp = useOperationProgress(30_000);
  const activeMeetingRef = useRef<Meeting | null>(activeMeeting);
  activeMeetingRef.current = activeMeeting;
  const [momUndoStack, setMomUndoStack] = useState<
    Array<{ summary: MOMSummary; title?: string; label: string }>
  >([]);
  const [undoBannerLabel, setUndoBannerLabel] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [bilingualSegments, setBilingualSegments] = useState<InterpreterTranscriptSegment[]>([]);
  const [transcriptView, setTranscriptView] = useState<'standard' | 'bilingual'>('standard');
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const summaryIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const summaryStartInfoRef = useRef<{
    startedAt: number;
    provider?: string;
    modelId?: string;
    transcriptChars: number;
  } | null>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const leftToolbarRef = useRef<HTMLDivElement>(null);

  // ResizeObserver for toolbar responsiveness
  useEffect(() => {
    if (!toolbarRef.current) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect && entry.contentRect.width > 0) {
          setPanelWidth(entry.contentRect.width);
        }
      }
    });
    observer.observe(toolbarRef.current);
    return () => observer.disconnect();
  }, []);

  // Fetch Default LLM Status
  useEffect(() => {
    api.getDefaultLlm()
      .then((status) => {
        if (status) setDefaultLlmStatus(status);
      })
      .catch(() => {});
  }, [settings]);

  // Keyboard accessibility: Escape key closes menus and popovers
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLangMenuOpen(false);
        setTemplateMenuOpen(false);
        setModelsPopoverOpen(false);
        setExportMenuOpen(false);
        setOptionsMenuOpen(false);
        setIsEnhanceConfirmOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setBilingualSegments([]);
    setTranscriptView('standard');
    if (!activeMeeting?.id) return;
    interpreterService
      .getSessionSegments(activeMeeting.id)
      .then((segs) => {
        if (!cancelled && segs && segs.length > 0) {
          setBilingualSegments(segs);
          setTranscriptView('bilingual');
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeMeeting?.id]);

  // Safety reload: if activeMeeting has no transcript lines or missing summary, reload full meeting from backend
  useEffect(() => {
    if (activeMeeting && (!activeMeeting.transcript || activeMeeting.transcript.length === 0 || !activeMeeting.summary)) {
      const currentMeetingId = activeMeeting.id;
      api.getMeeting(activeMeeting.id).then(full => {
        if (full && activeMeeting?.id === currentMeetingId) {
          const updates: Partial<Meeting> = {};
          if (full.transcript && full.transcript.length > 0 && (!activeMeeting.transcript || activeMeeting.transcript.length === 0)) {
            updates.transcript = full.transcript;
          }
          if (full.duration && full.duration !== '00:00' && (!activeMeeting.duration || activeMeeting.duration === '00:00')) {
            updates.duration = full.duration;
          }
          if (full.summary && !activeMeeting.summary) {
            updates.summary = full.summary;
            updates.summaryStatus = 'completed';
          }
          // Preserve current active meeting title so safety reload never reverts custom title
          if (activeMeeting.title) {
            updates.title = activeMeeting.title;
          }
          if (Object.keys(updates).length > 1) {
            updateActiveMeeting(updates, true, currentMeetingId);
          }
        }
      }).catch(err => {
        console.warn('[NotesScreen] Safety reload error:', err);
      });
    }
  }, [activeMeeting?.id, activeMeeting?.transcript?.length, activeMeeting?.summary]);

  // Sync state when activeMeeting or settings change
  useEffect(() => {
    if (activeMeeting?.summary?.template) {
      setActiveTemplate(activeMeeting.summary.template);
    } else if (settings?.defaultTemplate) {
      setActiveTemplate(settings.defaultTemplate);
    }
    if (activeMeeting?.summary?.language) {
      setActiveLang(activeMeeting.summary.language);
    } else if (settings?.defaultLanguage) {
      setActiveLang(settings.defaultLanguage);
    }
  }, [activeMeeting?.id, activeMeeting?.summary?.template, activeMeeting?.summary?.language, settings?.defaultTemplate, settings?.defaultLanguage]);

  // Click outside to close dropdowns
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false);
        setTemplateMenuOpen(false);
        setModelsPopoverOpen(false);
        setExportMenuOpen(false);
        setOptionsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Sync template & language dropdown state when switching meetings or completing regen
  useEffect(() => {
    if (activeMeeting?.summary?.template) {
      setActiveTemplate(activeMeeting.summary.template);
    } else if (activeMeeting?.templateName) {
      setActiveTemplate(activeMeeting.templateName);
    }
    if (activeMeeting?.summary?.language) {
      setActiveLang(activeMeeting.summary.language);
    }
  }, [activeMeeting?.id, activeMeeting?.summary?.template, activeMeeting?.summary?.language, activeMeeting?.templateName]);

  // Uniform 1%..99% progress animation scaled to estimated generation time + live backend stage labels
  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | null = null;

    if (isGeneratingSummary) {
      const currentMeeting = activeMeetingRef.current;
      const transcriptChars = (currentMeeting?.transcript || []).reduce(
        (sum, seg) => sum + (seg.text?.length || 0),
        0
      );
      const estimatedMs = estimateSummaryGenerationMs({
        provider: activeMomModel.providerName,
        modelId: activeMomModel.modelId,
        transcriptChars,
        previousMeetingGenMs: currentMeeting?.summary?.generationTimeMs,
      });

      const startedAt = Date.now();
      summaryStartInfoRef.current = {
        startedAt,
        provider: activeMomModel.providerName,
        modelId: activeMomModel.modelId,
        transcriptChars,
      };

      setSummaryProgress(1);
      setSummaryElapsedSec(0);
      setSummaryPhase('Reading transcript');

      listen<MomGenerationProgressEvent>('mom_generation_progress', (event) => {
        if (!active || !event.payload) return;
        const p = event.payload;
        if (activeMeeting?.id && p.meetingId && p.meetingId !== activeMeeting.id) return;
        if (p.stageLabel) setSummaryPhase(p.stageLabel);
      })
        .then((fn) => {
          if (active) {
            unlisten = fn;
          } else {
            fn();
          }
        })
        .catch(() => {});

      const tick = () => {
        if (!active) return;
        const elapsedMs = Date.now() - startedAt;
        setSummaryElapsedSec(Math.floor(elapsedMs / 1000));
        const nextPct = calculateUniformSummaryProgress(elapsedMs, estimatedMs);
        setSummaryProgress((prev) => Math.max(prev, nextPct));
      };

      summaryIntervalRef.current = setInterval(tick, 100);

      return () => {
        active = false;
        if (summaryIntervalRef.current) clearInterval(summaryIntervalRef.current);
        if (unlisten) unlisten();
      };
    } else {
      if (summaryIntervalRef.current) clearInterval(summaryIntervalRef.current);
      if (summaryStartInfoRef.current) {
        const info = summaryStartInfoRef.current;
        summaryStartInfoRef.current = null;
        const reportedMs = activeMeetingRef.current?.summary?.generationTimeMs;
        const measuredMs = reportedMs && reportedMs > 0 ? reportedMs : Date.now() - info.startedAt;
        recordSummaryGenerationTiming({
          provider: info.provider,
          modelId: info.modelId,
          durationMs: measuredMs,
          transcriptChars: info.transcriptChars,
        });
      }
      setSummaryProgress((prev) => (prev > 0 ? 100 : 0));
      setSummaryPhase('Minutes of Meeting Document Prepared!');
    }

    return () => {
      active = false;
      if (summaryIntervalRef.current) clearInterval(summaryIntervalRef.current);
      if (unlisten) unlisten();
    };
  }, [isGeneratingSummary, activeMeeting?.id]);

  const undoMomHandlerRef = useRef<() => void>(() => {});
  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        const target = e.target as HTMLElement | null;
        const isTyping =
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.isContentEditable ||
            target.getAttribute('contenteditable') === 'true');
        if (isTyping || momUndoStack.length === 0) return;
        e.preventDefault();
        undoMomHandlerRef.current();
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [momUndoStack.length]);

  if (!activeMeeting) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 text-center bg-white">
        <div className="text-gray-400">
          <FileText className="w-12 h-12 mx-auto mb-3 opacity-40" />
          <p className="text-sm font-semibold">No meeting selected.</p>
        </div>
      </div>
    );
  }

  const summary = activeMeeting.summary;

  const displayDuration = (() => {
    if (activeMeeting.duration && activeMeeting.duration !== '00:00') return activeMeeting.duration;
    if (activeMeeting.transcript && activeMeeting.transcript.length > 0) {
      const last = activeMeeting.transcript[activeMeeting.transcript.length - 1];
      if (last.time && last.time !== '00:00') return last.time;
    }
    return '00:00';
  })();

  // Language & Template Options
  const languages = ['English'];
  const templateList = templates && templates.length > 0 ? templates : [
    { id: 'template-standard', name: 'Standard Meeting Notes & MOM', category: 'General & Operations' },
    { id: 'template-executive', name: 'Executive & Board Summary', category: 'Leadership & Strategy' },
    { id: 'template-standup', name: 'Engineering & Daily Standup', category: 'Agile & Development' },
    { id: 'template-sales', name: 'Client & Sales Engagement', category: 'Commercial & Sales' },
    { id: 'template-product-design', name: 'Product & Design Review', category: 'Product & Design' },
    { id: 'template-retrospective', name: 'Project Milestone & Retrospective', category: 'Project Management' }
  ];

  // Actions
  const handleCopyTranscript = async () => {
    const text = activeMeeting.transcript.map(t => {
      const showSpeaker = !isGenericSpeaker(t.speaker);
      return `[${t.time}] ${showSpeaker ? `${t.speaker}: ` : ''}${t.text}`;
    }).join('\n');
    await exportService.copyToClipboard(text);
    showToast('Transcript copied to clipboard', '', 'success');
  };

  const handleCopyMOM = async () => {
    const md = exportService.toMarkdown(activeMeeting);
    await exportService.copyToClipboard(md);
    showToast('Minutes of Meeting copied to clipboard', 'Markdown format', 'success');
  };

  const hasTranscript = (activeMeeting?.transcript?.length || 0) > 0;
  const isAiReady = defaultLlmStatus ? defaultLlmStatus.ready : activeMomModel.isUsable;
  const rawNotReadyReason =
    defaultLlmStatus?.reason || activeMomModel.error || 'Open Settings → AI Model to configure.';
  const notReadyReason = !hasTranscript
    ? 'No transcript lines to enhance'
    : !isAiReady
    ? rawNotReadyReason.startsWith('AI not ready')
      ? rawNotReadyReason
      : `AI not ready: ${rawNotReadyReason}`
    : '';

  const isCloudProvider =
    defaultLlmStatus?.provider &&
    defaultLlmStatus.provider !== 'builtin-ai' &&
    defaultLlmStatus.provider !== 'ollama';

  const startEnhance = async () => {
    const meetingSnap = activeMeetingRef.current;
    if (!meetingSnap || isEnhancing || !hasTranscript) return;
    let liveReady = isAiReady;
    let liveReason = notReadyReason;
    try {
      const fresh = await api.getDefaultLlm();
      if (fresh) {
        setDefaultLlmStatus(fresh);
        liveReady = fresh.ready;
        if (!fresh.ready && fresh.reason) {
          liveReason = fresh.reason.startsWith('AI not ready')
            ? fresh.reason
            : `AI not ready: ${fresh.reason}`;
        }
      }
    } catch (_) {}
    if (!liveReady) {
      setIsEnhanceConfirmOpen(false);
      setEnhanceError({
        code: 'not_configured',
        message: liveReason || 'AI provider is not configured. Open Settings -> AI Model to set up.',
      });
      return;
    }
    setIsEnhanceConfirmOpen(false);
    setIsEnhancing(true);
    setEnhanceError(null);
    setEnhanceProgress({ done: 0, total: meetingSnap.transcript.length, changedCount: 0 });
    enhanceOp.start(`enh-${meetingSnap.id}`, 'reading', 'Preparing transcript cleanup...');

    let unlisten: (() => void) | null = null;
    try {
      unlisten = await listen<TranscriptEnhancementProgressEvent>('transcript_enhance_progress', (event) => {
        const payload = event.payload;
        const latestMeeting = activeMeetingRef.current;
        if (payload && latestMeeting && payload.meeting_id === latestMeeting.id) {
          if (payload.job_id) enhanceOp.bindJobId(payload.job_id);
          enhanceOp.update({
            jobId: payload.job_id,
            phase: payload.phase || 'enhancing',
            phasePercent: payload.phasePercent,
            overallPercent: payload.overallPercent,
            message: payload.message || `Enhancing ${payload.done}/${payload.total}`,
            elapsedMs: payload.elapsedMs,
            waiting: payload.phase !== 'done',
          });
          setEnhanceProgress({
            done: payload.done,
            total: payload.total,
            changedCount: payload.changed_count
          });
          if (payload.partial_segments && payload.partial_segments.length > 0) {
            const byId = new Map<string, TranscriptEnhancementSegment>(
              payload.partial_segments.map((segment): [string, TranscriptEnhancementSegment] => [segment.id, segment])
            );
            const scopedPrefix = `${latestMeeting.id}:`;
            const updatedTranscript = (latestMeeting.transcript || []).map((line) => {
              const hit = byId.get(line.id) || byId.get(`${scopedPrefix}${line.id}`);
              if (hit && hit.changed) {
                return {
                  ...line,
                  originalText: line.originalText || hit.original_text,
                  text: hit.enhanced_text,
                  enhanced: true
                };
              }
              return line;
            });
            // Update React state in memory only; backend SQLite transaction persists enhanced rows directly.
            updateActiveMeeting({ transcript: updatedTranscript }, true, latestMeeting.id, true);
          }
        }
      });
    } catch (_) {}

    try {
      let result;
      try {
        result = await api.enhanceTranscript(meetingSnap.id);
      } catch (firstErr: unknown) {
        const parsedFirst = parseAiError(firstErr);
        const errText = `${parsedFirst.code} ${parsedFirst.message}`.toLowerCase();
        if (errText.includes('empty_transcript') || errText.includes('no segments')) {
          // Recover older meetings whose SQLite transcripts rollback due to prior seg_1 key collision
          await api.syncMeetingTranscriptToDb(meetingSnap);
          result = await api.enhanceTranscript(meetingSnap.id);
        } else {
          throw firstErr;
        }
      }
      const full = await api.getMeeting(meetingSnap.id);
      if (full && full.transcript && full.transcript.length > 0) {
        updateActiveMeeting({ transcript: full.transcript }, true, meetingSnap.id, true);
        api.updateLocalMeetingCache(meetingSnap.id, { transcript: full.transcript });
      }
      enhanceOp.commitComplete(`Enhanced ${result.changedCount} lines`);
      setIsEnhancing(false);
      setEnhanceProgress(null);
      setEnhanceReview({
        changedCount: result.changedCount,
        showChanges: true
      });
      setShowRegeneratePrompt(true);
      if (settings?.notifications !== false) {
        const suffix = result.partialTimeout
          ? 'Partial chunks saved (hit timeout).'
          : 'Original text kept.';
        showToast('Transcript Enhanced', `${result.changedCount} lines improved. ${suffix}`, 'success');
      }
    } catch (err: unknown) {
      enhanceOp.markFailed('Enhancement failed');
      setIsEnhancing(false);
      setEnhanceProgress(null);
      const parsed = parseAiError(err);
      setEnhanceError({ code: parsed.code, message: parsed.message });
      notifyAiError({
        feature: 'Transcript Enhance',
        code: parsed.code,
        message: parsed.message,
        onRetry: startEnhance
      });
    } finally {
      if (unlisten) unlisten();
    }
  };

  const handleCancelEnhance = async () => {
    if (!activeMeeting) return;
    try {
      await api.cancelEnhanceTranscript(activeMeeting.id);
      setIsEnhancing(false);
      setEnhanceProgress(null);
      showToast('Enhance Cancelled', 'Transcript enhancement stopped.', 'info');
    } catch (err) {
      console.error(err);
    }
  };

  const handleAcceptAllEnhance = () => {
    setEnhanceReview(null);
    showToast('Changes Accepted', 'Transcript improvements saved.', 'success');
  };

  const handleUndoEnhance = async () => {
    if (!activeMeeting) return;
    try {
      await api.revertTranscript(activeMeeting.id);
      const full = await api.getMeeting(activeMeeting.id);
      if (full && full.transcript && full.transcript.length > 0) {
        updateActiveMeeting({ transcript: full.transcript }, true, activeMeeting.id, true);
        api.updateLocalMeetingCache(activeMeeting.id, { transcript: full.transcript });
      }
      setEnhanceReview(null);
      showToast('Enhance Reverted', 'Original transcript restored.', 'info');
    } catch (err: unknown) {
      showToast('Revert Failed', getErrorMessage(err) || 'Failed to revert', 'error');
    }
  };

  const handleRevertLine = async (lineId: string, idx: number) => {
    if (!activeMeeting) return;
    try {
      await api.revertTranscriptSegment(activeMeeting.id, lineId);
      const updated = [...activeMeeting.transcript];
      if (updated[idx].originalText) {
        updated[idx] = {
          ...updated[idx],
          text: updated[idx].originalText!,
          originalText: undefined,
          enhanced: false
        };
        updateActiveMeeting({ transcript: updated }, true, activeMeeting.id, true);
        api.updateLocalMeetingCache(activeMeeting.id, { transcript: updated });
        showToast('Line Reverted', 'Restored original text.', 'info');
      }
    } catch (err: unknown) {
      showToast('Revert Failed', getErrorMessage(err) || 'Failed to revert line', 'error');
    }
  };

  const handleSaveMeeting = async () => {
    try {
      if (summary) {
        await api.saveMeetingSummary(activeMeeting.id, summary);
      }
      await api.updateMeeting(activeMeeting.id, {
        title: activeMeeting.title,
        duration: activeMeeting.duration
      });
      setHasUnsavedChanges(false);
      showToast('Saved', 'Your changes have been saved locally.', 'success');
    } catch (err: unknown) {
      showToast('Save Failed', getErrorMessage(err) || 'Failed to save changes.', 'error');
    }
  };

  const handleAddActionItem = () => {
    if (!summary) return;
    const newItem: ActionItem = {
      id: 'act-' + Date.now(),
      owner: 'Assignee',
      task: 'New actionable task',
      due: 'Upcoming Sync',
      notes: '—',
      completed: false
    };
    const updated = [...summary.actionItems, newItem];
    updateActiveSummary({ actionItems: updated });
  };

  const handleToggleActionCompleted = (idx: number) => {
    if (!summary) return;
    const updated = [...summary.actionItems];
    updated[idx].completed = !updated[idx].completed;
    updateActiveSummary({ actionItems: updated });
  };

  const handleDeleteActionItem = (idx: number) => {
    if (!summary) return;
    applyMomEditWithUndo(deleteActionItemAt(summary, idx), 'Action item');
  };

  const applyMomEditWithUndo = (
    nextSummary: MOMSummary,
    label: string,
    nextTitle?: string
  ) => {
    if (!activeMeeting || !summary) return;
    setMomUndoStack((prev) => [
      ...prev.slice(-29),
      {
        summary: JSON.parse(JSON.stringify(summary)),
        title: nextTitle !== undefined ? activeMeeting.title : undefined,
        label
      }
    ]);
    setUndoBannerLabel(`Deleted ${label}`);
    setConfirmDeleteKey(null);
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => {
      setUndoBannerLabel(null);
    }, 8000);

    if (nextTitle !== undefined) {
      updateActiveMeeting({ title: nextTitle, summary: nextSummary }, true);
    } else {
      updateActiveSummary(nextSummary);
    }
  };

  const handleUndoMomEdit = () => {
    if (momUndoStack.length === 0) return;
    const last = momUndoStack[momUndoStack.length - 1];
    setMomUndoStack((prev) => prev.slice(0, -1));
    setUndoBannerLabel(null);
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    if (last.title !== undefined) {
      updateActiveMeeting({ title: last.title, summary: last.summary }, true);
    } else {
      updateActiveSummary(last.summary);
    }
  };
  undoMomHandlerRef.current = handleUndoMomEdit;

  const handleAddDecision = () => {
    if (!summary) return;
    const updated = [...summary.keyDecisions, 'New key decision approved by stakeholders.'];
    updateActiveSummary({ keyDecisions: updated });
  };

  const handleAddHighlight = () => {
    if (!summary) return;
    const updated = [...summary.discussionHighlights, 'Topic discussion highlight.'];
    updateActiveSummary({ discussionHighlights: updated });
  };

  const handleAddAttendee = () => {
    if (!summary) return;
    const attendees = summary.attendees || [];
    const newName = `Team Member ${attendees.length + 1}`;
    const updated = [...attendees, newName];
    const updatedParticipants = [
      ...(summary.participants || attendees.map((n) => ({ name: n }))),
      { name: newName, evidence: 'Added manually' },
    ];
    updateActiveSummary({ attendees: updated, participants: updatedParticipants });
  };

  const handleUpdateAttendee = (idx: number, name: string) => {
    if (!summary) return;
    const trimmed = name.trim();
    if (!trimmed) {
      handleDeleteAttendee(idx);
      return;
    }
    const oldName = (summary.attendees || [])[idx];
    const updated = [...(summary.attendees || [])];
    updated[idx] = trimmed;
    const updatedParticipants = [...(summary.participants || (summary.attendees || []).map((n) => ({ name: n })))];
    if (updatedParticipants[idx]) {
      updatedParticipants[idx] = { ...updatedParticipants[idx], name: trimmed };
    } else {
      updatedParticipants[idx] = { name: trimmed };
    }
    // Keep action item owners synced if an owner matched the renamed participant
    const updatedActions = (summary.actionItems || []).map((act) =>
      oldName && act.owner.trim().toLowerCase() === oldName.trim().toLowerCase()
        ? { ...act, owner: trimmed }
        : act
    );
    updateActiveSummary({ attendees: updated, participants: updatedParticipants, actionItems: updatedActions });
  };

  const handleDeleteAttendee = (idx: number) => {
    if (!summary) return;
    const updated = (summary.attendees || []).filter((_, i) => i !== idx);
    const updatedParticipants = (summary.participants || (summary.attendees || []).map((n) => ({ name: n }))).filter((_, i) => i !== idx);
    updateActiveSummary({ attendees: updated, participants: updatedParticipants });
  };

  const handleLanguageSelect = (lang: string) => {
    setActiveLang(lang);
    setLangMenuOpen(false);
    if (summary && lang !== activeLang && settings?.notifications !== false) {
      showToast('Language Selected', `Language set to ${lang}. Click "Regenerate" to apply to MOM.`, 'info');
    }
  };

  const handleTemplateSelect = (tmpl: string) => {
    setTemplateMenuOpen(false);
    if (!activeMeeting) return;
    if (tmpl === activeTemplate && summary) return;
    if (summary) {
      setPendingTemplateConfirm(tmpl);
      return;
    }
    setActiveTemplate(tmpl);
    generateMom(activeMeeting.id, tmpl, { language: activeLang, forceRegenerate: true });
  };

  const handleConfirmTemplateRegenerate = async () => {
    const nextTmpl = pendingTemplateConfirm;
    setPendingTemplateConfirm(null);
    if (!nextTmpl || !activeMeeting) return;
    setActiveTemplate(nextTmpl);
    await generateMom(activeMeeting.id, nextTmpl, {
      language: activeLang,
      forceRegenerate: true,
    });
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-white dark:bg-neutral-900 overflow-hidden select-text">
      {/* Split Pane Container */}
      <div className="flex-1 flex min-h-0 divide-x divide-[#e5e7eb] dark:divide-neutral-800">

        {/* ================= LEFT PANE: TRANSCRIPT ================= */}
        <div className="w-[42%] lg:w-[40%] flex flex-col min-w-[280px] max-w-[460px] bg-[#fafafa]/50 dark:bg-neutral-900/50 flex-none">
          {/* Transcript Toolbar */}
          <div
            ref={leftToolbarRef}
            className="flex items-center justify-between gap-2 flex-wrap px-3 sm:px-4 py-2 border-b border-[#e5e7eb] dark:border-neutral-800 bg-white dark:bg-neutral-900 min-h-[53px] flex-none z-20"
          >
            <div className="flex items-center gap-2 flex-wrap relative">
              <ToolbarButton
                variant="primary"
                icon={<Bot className="text-[#2563eb]" />}
                onClick={() => openModal('ask')}
                tooltip="Ask AI Chatbot about this meeting note and past records"
              >
                Ask AI
              </ToolbarButton>

              <ToolbarButton
                icon={<Copy className="text-[#64748b]" />}
                onClick={handleCopyTranscript}
                tooltip="Copy full transcript"
              >
                Copy
              </ToolbarButton>

              <ToolbarButton
                icon={<FolderOpen className="text-[#64748b]" />}
                onClick={() => showToast('Recordings folder', '/Users/you/Minomeet/recordings', 'info')}
                tooltip="Show recordings folder"
              >
                Recording
              </ToolbarButton>

              <div className="relative">
                <ToolbarButton
                  variant={isEnhancing ? 'primary' : 'default'}
                  icon={
                    isEnhancing ? (
                      <Loader2 className="w-4 h-4 text-[#2563eb] animate-spin" />
                    ) : (
                      <Wand2 className="w-4 h-4 text-[#2563eb]" />
                    )
                  }
                  disabled={isEnhancing || !hasTranscript}
                  tooltip={
                    notReadyReason
                      ? notReadyReason
                      : 'Fix spelling, grammar, and recognition mistakes with AI'
                  }
                  onClick={async () => {
                    let ready = isAiReady;
                    let reason = notReadyReason;
                    try {
                      const fresh = await api.getDefaultLlm();
                      if (fresh) {
                        setDefaultLlmStatus(fresh);
                        ready = fresh.ready;
                        if (!fresh.ready && fresh.reason) {
                          reason = fresh.reason.startsWith('AI not ready')
                            ? fresh.reason
                            : `AI not ready: ${fresh.reason}`;
                        }
                      }
                    } catch (_) {}
                    if (!ready) {
                      setEnhanceError({
                        code: 'not_configured',
                        message: reason || 'AI provider not configured. Open Settings -> AI Model to set up.',
                      });
                      return;
                    }
                    setEnhanceError(null);
                    setIsEnhanceConfirmOpen(!isEnhanceConfirmOpen);
                  }}
                >
                  {isEnhancing
                    ? enhanceProgress
                      ? `Enhancing ${enhanceProgress.done}/${enhanceProgress.total}`
                      : 'Enhancing…'
                    : 'Enhance'}
                </ToolbarButton>

                {/* Enhance Confirmation Popover */}
                {isEnhanceConfirmOpen && (
                  <div className="absolute top-full mt-2 left-0 w-80 max-w-[calc(100vw-2rem)] bg-white dark:bg-neutral-900 border border-[#e5e7eb] dark:border-neutral-700 rounded-2xl shadow-xl p-4 z-50 text-xs animate-in fade-in zoom-in-95 duration-100">
                    <div className="font-bold text-gray-900 dark:text-neutral-100 text-sm mb-1.5 flex items-center gap-1.5">
                      <Wand2 className="w-4 h-4 text-[#2563eb]" />
                      <span>Enhance Transcript</span>
                    </div>
                    <p className="text-gray-600 dark:text-neutral-300 text-xs leading-relaxed mb-2.5">
                      Fix spelling, grammar, and speech-recognition mistakes with{' '}
                      <strong className="text-gray-900 dark:text-neutral-100">
                        {defaultLlmStatus ? `${defaultLlmStatus.provider} (${defaultLlmStatus.model})` : 'AI model'}
                      </strong>
                      ? Your original text is kept and you can undo.
                    </p>
                    {isCloudProvider && (
                      <p className="text-[11px] text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 p-2 rounded-lg mb-3">
                        🔒 Uses your configured cloud API ({defaultLlmStatus?.provider}). Transcript text is sent securely to your provider.
                      </p>
                    )}
                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100 dark:border-neutral-800">
                      <button
                        onClick={() => setIsEnhanceConfirmOpen(false)}
                        className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-neutral-700 text-gray-700 dark:text-neutral-300 font-semibold hover:bg-gray-50 dark:hover:bg-neutral-800 transition cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => {
                          setIsEnhanceConfirmOpen(false);
                          startEnhance();
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#2563eb] text-white font-semibold hover:bg-[#1d4ed8] transition cursor-pointer shadow-xs"
                      >
                        Enhance
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {isEnhancing && (
                <button
                  onClick={handleCancelEnhance}
                  className="px-2.5 py-1 text-xs text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition cursor-pointer font-semibold"
                >
                  Cancel
                </button>
              )}
            </div>
            <div className="text-xs text-[#94a3b8] font-mono whitespace-nowrap pl-2">
              {activeMeeting.transcript.length} lines &bull; {displayDuration}
            </div>
          </div>

          {/* Authoritative Progress Bar during Enhance */}
          {isEnhancing && enhanceProgress && (
            <div className="px-4 py-2 bg-[#f8fafc] dark:bg-neutral-900 border-b border-[#e5e7eb] dark:border-neutral-800 flex-none">
              <OperationProgressBar
                percent={enhanceOp.progress.overallPercent}
                phase={enhanceOp.progress.phase}
                phasePercent={enhanceOp.progress.phasePercent}
                message={
                  enhanceProgress.total > 0
                    ? `Enhancing ${enhanceProgress.done}/${enhanceProgress.total} lines`
                    : enhanceOp.progress.message
                }
                elapsedMs={enhanceOp.progress.elapsedMs}
                waiting={enhanceOp.progress.waiting}
                stalled={enhanceOp.progress.stalled}
                status="running"
              />
            </div>
          )}

          {/* Visible Enhance Error Banner */}
          {enhanceError && (
            <div
              role="alert"
              className="bg-red-50 dark:bg-red-950/30 border-b border-red-200 dark:border-red-900 px-4 py-2.5 flex items-center justify-between gap-2 text-xs flex-none"
            >
              <div className="flex items-center gap-2 text-red-700 dark:text-red-300 min-w-0">
                <AlertCircle className="w-4 h-4 flex-none" />
                <span className="truncate font-medium">{enhanceError.message}</span>
              </div>
              <div className="flex items-center gap-1.5 flex-none">
                {enhanceError.code === 'not_configured' && (
                  <button
                    type="button"
                    onClick={navigateToAIModelSettings}
                    className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8] cursor-pointer"
                  >
                    AI Settings
                  </button>
                )}
                <button
                  type="button"
                  onClick={startEnhance}
                  className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-white border border-red-200 text-red-700 hover:bg-red-100 cursor-pointer"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => setEnhanceError(null)}
                  className="p-1 text-red-400 hover:text-red-600 cursor-pointer"
                  aria-label="Dismiss error"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Enhance Review State Banner */}
          {enhanceReview && (
            <div className="bg-blue-50 dark:bg-blue-950/40 border-b border-blue-200 dark:border-blue-800 px-4 py-2 flex items-center justify-between text-xs animate-in fade-in flex-none">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-600" />
                <span className="font-semibold text-blue-900 dark:text-blue-200">
                  {enhanceReview.changedCount} {enhanceReview.changedCount === 1 ? 'line' : 'lines'} improved
                </span>
                <label className="flex items-center gap-1.5 ml-3 cursor-pointer text-blue-700 dark:text-blue-300 font-medium select-none">
                  <input
                    type="checkbox"
                    checked={enhanceReview.showChanges}
                    onChange={(e) => setEnhanceReview({ ...enhanceReview, showChanges: e.target.checked })}
                    className="rounded text-blue-600 focus:ring-blue-500 w-3.5 h-3.5 cursor-pointer"
                  />
                  <span>Show changes</span>
                </label>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleUndoEnhance}
                  className="px-2.5 py-1 text-xs font-semibold text-gray-700 hover:text-gray-900 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 shadow-2xs cursor-pointer transition flex items-center gap-1"
                  title="Revert all changes and restore original transcript"
                >
                  <RotateCcw className="w-3 h-3 text-gray-500" />
                  <span>Undo</span>
                </button>
                <button
                  onClick={handleAcceptAllEnhance}
                  className="px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-100 hover:bg-blue-200 rounded-lg shadow-2xs cursor-pointer transition flex items-center gap-1"
                  title="Accept improvements and dismiss review bar"
                >
                  <Check className="w-3 h-3 text-blue-700" />
                  <span>Accept all</span>
                </button>
              </div>
            </div>
          )}

          {/* Regenerate Summary prompt after enhancement */}
          {showRegeneratePrompt && (
            <div className="bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 px-4 py-2 flex items-center justify-between text-xs animate-in fade-in flex-none">
              <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
                <RefreshCw className="w-3.5 h-3.5 text-amber-600" />
                <span>Regenerate summary with the improved transcript?</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setShowRegeneratePrompt(false);
                    generateSummaryForActive(activeTemplate, activeLang);
                  }}
                  className="px-2.5 py-1 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg shadow-2xs cursor-pointer transition"
                >
                  Regenerate
                </button>
                <button
                  onClick={() => setShowRegeneratePrompt(false)}
                  className="px-2.5 py-1 text-xs font-semibold text-gray-600 hover:text-gray-800 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 cursor-pointer transition"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Bilingual Transcript Bar (Shown ONLY for AI Interpreter meetings) */}
          {bilingualSegments.length > 0 && (
            <div className="bg-[#eff6ff] border-b border-[#bfdbfe] px-4 py-2 flex items-center justify-between gap-2 flex-wrap text-xs flex-none">
              <div className="flex items-center gap-1.5 font-semibold text-[#1d4ed8]">
                <Languages className="w-3.5 h-3.5" />
                <span>AI Interpreter Bilingual Record ({bilingualSegments.length} segments)</span>
              </div>
              <div className="inline-flex rounded-lg border border-[#bfdbfe] bg-white p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setTranscriptView('bilingual')}
                  className={`px-2 py-0.5 rounded-md cursor-pointer ${
                    transcriptView === 'bilingual' ? 'bg-[#2563eb] text-white' : 'text-[#374151]'
                  }`}
                >
                  Bilingual
                </button>
                <button
                  type="button"
                  onClick={() => setTranscriptView('standard')}
                  className={`px-2 py-0.5 rounded-md cursor-pointer ${
                    transcriptView === 'standard' ? 'bg-[#2563eb] text-white' : 'text-[#374151]'
                  }`}
                >
                  Original Only
                </button>
              </div>
            </div>
          )}

          {/* Transcript Lines Scroll View */}
          <div className="flex-1 overflow-y-auto no-scrollbar p-6 space-y-4">
            {bilingualSegments.length > 0 && transcriptView === 'bilingual' ? (
              bilingualSegments.map((seg) => {
                const mm = String(Math.floor(seg.startTimeMs / 60000)).padStart(2, '0');
                const ss = String(Math.floor((seg.startTimeMs % 60000) / 1000)).padStart(2, '0');
                const isYou = seg.direction === 'outgoing';
                const srcCode = (seg.detectedLanguage || seg.configuredSourceLanguage).toUpperCase();
                const dstCode = (seg.targetLanguage || '').toUpperCase();
                const isOriginalOnly =
                  seg.translationStatus === 'original_only' ||
                  seg.translationStatus === 'not_applicable' ||
                  !dstCode;
                return (
                  <div
                    key={seg.segmentId}
                    className="rounded-xl border border-[#e5e7eb] bg-[#fdfdfe] p-3.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold ${
                          isYou
                            ? 'bg-[#eff6ff] text-[#1e40af] border border-[#bfdbfe]'
                            : 'bg-[#ecfdf5] text-[#065f46] border border-[#a7f3d0]'
                        }`}
                      >
                        {isYou ? 'You' : 'Participant'}{' '}
                        {isOriginalOnly ? `(${srcCode})` : `(${srcCode} \u2192 ${dstCode})`}
                      </span>
                      <span className="text-[#94a3b8] font-mono">{mm}:{ss}</span>
                    </div>
                    <p className="text-[13px] text-[#374151]">
                      <span className="font-semibold text-[11px] text-[#6b7280] mr-1.5">
                        ORIGINAL ({srcCode}):
                      </span>
                      {seg.originalText}
                    </p>
                    {!isOriginalOnly && (seg.translatedText || seg.translationStatus === 'failed' || seg.translationStatus === 'paused') && (
                      <p className="text-[14px] font-medium text-[#111827]">
                        <span className="font-bold text-[11px] text-[#2563eb] mr-1.5">
                          {dstCode}:
                        </span>
                        {seg.translatedText ||
                          (seg.translationStatus === 'failed'
                            ? '(Translation unavailable — original preserved)'
                            : '(Translation paused)')}
                      </p>
                    )}
                  </div>
                );
              })
            ) : (
            activeMeeting.transcript.map((line, idx) => {
              const showSpeaker = !isGenericSpeaker(line.speaker);
              const isChanged = Boolean(line.originalText && line.originalText !== line.text);
              const highlightLine = enhanceReview?.showChanges && isChanged;

              return (
                <div
                  key={line.id || idx}
                  className={`text-[14px] leading-relaxed group transition-colors rounded-lg p-1.5 -mx-1.5 ${
                    highlightLine
                      ? 'bg-blue-50/70 dark:bg-blue-950/30 border-l-2 border-blue-400 pl-2'
                      : ''
                  }`}
                  title={isChanged ? `Original: "${line.originalText}"` : undefined}
                >
                  <div className="flex items-start gap-2.5">
                    <span className="text-xs text-[#9aa2af] font-mono select-none pt-0.5 min-w-[42px]">
                      [{line.time}]
                    </span>
                    <div className="flex-1">
                      {showSpeaker && (
                        <span className="font-bold text-[#1e3a8a] mr-2 text-xs uppercase tracking-wider bg-[#eff6ff] px-1.5 py-0.5 rounded">
                          {line.speaker}
                        </span>
                      )}
                      <span
                        contentEditable
                        suppressContentEditableWarning
                        onBlur={(e) => {
                          const updatedTranscript = [...activeMeeting.transcript];
                          updatedTranscript[idx].text = e.currentTarget.textContent || '';
                          updatedTranscript[idx].enhanced = false;
                          updatedTranscript[idx].originalText = undefined;
                          updateActiveMeeting({ transcript: updatedTranscript });
                          setHasUnsavedChanges(true);
                        }}
                        className="text-[#1f2937] dark:text-neutral-100 hover:bg-yellow-50/60 dark:hover:bg-neutral-800 p-0.5 rounded transition"
                      >
                        {line.text}
                      </span>
                      {isChanged && (
                        <button
                          onClick={() => handleRevertLine(line.id, idx)}
                          className="opacity-0 group-hover:opacity-100 transition text-gray-400 hover:text-blue-600 p-0.5 rounded cursor-pointer ml-1.5 inline-flex items-center align-middle"
                          title={`Revert line to: "${line.originalText}"`}
                        >
                          <RotateCcw className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
            )}
          </div>
        </div>

        {/* ================= RIGHT PANE: MOM DOCUMENT ================= */}
        <div className="flex-1 flex flex-col min-w-[380px] bg-white dark:bg-neutral-900">
          {/* Compact Two-Row MOM Top Toolbar */}
          {/* FIRST ROW: Generate MOM / Regenerate | Template | Models | Language */}
          {/* SECOND ROW: Email | Export | Save | More Options */}
          <div
            ref={toolbarRef}
            className="p-2 sm:p-2.5 border-b border-[#e5e7eb] dark:border-neutral-800 bg-white dark:bg-neutral-900 flex flex-col gap-2 flex-none z-20 shadow-2xs min-w-0"
          >
            {/* FIRST ROW: 4 buttons with equal widths */}
            <div className="grid grid-cols-4 gap-2 w-full">
              {/* 1. Generate MOM / Regenerate Button */}
              <div className="w-full">
                <ToolbarButton
                  onClick={() => generateSummaryForActive(activeTemplate, activeLang)}
                  disabled={isGeneratingSummary}
                  variant="primary"
                  className="w-full px-2 sm:px-2.5 gap-1.5 text-xs sm:text-[13px]"
                  icon={
                    isGeneratingSummary ? (
                      <RefreshCw className="w-3.5 sm:w-4 h-3.5 sm:h-4 text-[#2563eb] animate-spin flex-none" />
                    ) : summary ? (
                      <RefreshCw className="w-3.5 sm:w-4 h-3.5 sm:h-4 text-[#2563eb] flex-none" />
                    ) : (
                      <Sparkles className="w-3.5 sm:w-4 h-3.5 sm:h-4 text-[#2563eb] flex-none" />
                    )
                  }
                  title={summary ? 'Regenerate AI Minutes of Meeting' : 'Generate AI Minutes of Meeting'}
                  tooltip={summary ? 'Regenerate AI Minutes of Meeting' : 'Generate AI Minutes of Meeting'}
                >
                  <span className="whitespace-nowrap truncate">
                    {isGeneratingSummary ? 'Generating…' : summary ? (activeTemplate !== summary.template ? 'Regenerate MOM' : 'Regenerate') : 'Generate MOM'}
                  </span>
                </ToolbarButton>
              </div>

              {/* 2. MOM Template Selector */}
              <div className="relative w-full">
                <ToolbarSelect
                  isOpen={templateMenuOpen}
                  variant="default"
                  className="w-full px-2 sm:px-2.5 gap-1.5 text-xs sm:text-[13px]"
                  icon={<FileText className="w-3.5 sm:w-4 h-3.5 sm:h-4 text-[#2563eb] flex-none" />}
                  label={<span className="truncate">{activeTemplate}</span>}
                  tooltip={`Active Template: ${activeTemplate}`}
                  onClick={() => {
                    setTemplateMenuOpen(!templateMenuOpen);
                    setLangMenuOpen(false);
                    setModelsPopoverOpen(false);
                    setExportMenuOpen(false);
                    setOptionsMenuOpen(false);
                  }}
                />
                {templateMenuOpen && (
                  <div className="absolute top-full mt-1.5 left-0 w-72 sm:w-80 max-w-[calc(100vw-2rem)] bg-white dark:bg-neutral-900 border border-[#e2e8f0] dark:border-neutral-700 rounded-2xl shadow-xl py-1.5 z-50 text-xs animate-in fade-in zoom-in-95 duration-100 max-h-80 overflow-y-auto no-scrollbar">
                    <div className="px-3 py-1 text-[10px] font-bold text-[#94a3b8] uppercase tracking-wider">MOM Templates</div>
                    {templateList.map((tpl) => {
                      const isSelected = activeTemplate === tpl.name;
                      return (
                        <div
                          key={tpl.id || tpl.name}
                          onClick={() => handleTemplateSelect(tpl.name)}
                          className={`flex items-center justify-between px-3 py-2 cursor-pointer hover:bg-[#f8fafc] dark:hover:bg-neutral-800 transition ${
                            isSelected ? 'text-[#2563eb] font-bold bg-[#eff6ff] dark:bg-blue-950/40' : 'text-[#374151] dark:text-neutral-200'
                          }`}
                        >
                          <div className="min-w-0 pr-2">
                            <div className="font-semibold text-xs truncate">{tpl.name}</div>
                            {tpl.category && <div className="text-[10px] text-[#6b7280] dark:text-neutral-400">{tpl.category}</div>}
                          </div>
                          {isSelected && <Check className="w-3.5 h-3.5 text-[#2563eb] flex-none" />}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 3. Models Button & Compact Popover */}
              <div className="relative w-full">
                <ToolbarSelect
                  isOpen={modelsPopoverOpen}
                  variant="default"
                  chevron={false}
                  className="w-full px-2 sm:px-2.5 gap-1.5 text-xs sm:text-[13px]"
                  icon={<Cpu className="w-3.5 sm:w-4 h-3.5 sm:h-4 text-[#2563eb] flex-none" />}
                  label={
                    <span className="truncate">
                      Model: {activeMomModel.modelName || activeMomModel.modelId || 'dots-...'}
                    </span>
                  }
                  title={`Summary Model: ${activeMomModel.modelName || activeMomModel.modelId || 'Built-in AI'} (${activeMomModel.providerName || 'Local'})`}
                  tooltip={`Summary Model: ${activeMomModel.modelName || activeMomModel.modelId || 'Built-in AI'} (${activeMomModel.providerName || 'Local'})`}
                  onClick={() => {
                    setModelsPopoverOpen(!modelsPopoverOpen);
                    setTemplateMenuOpen(false);
                    setLangMenuOpen(false);
                    setExportMenuOpen(false);
                    setOptionsMenuOpen(false);
                  }}
                />
                {modelsPopoverOpen && (
                  <div className="absolute top-full mt-1.5 left-0 sm:left-auto sm:right-0 w-84 sm:w-96 max-w-[calc(100vw-2rem)] bg-white dark:bg-neutral-900 border border-[#e2e8f0] dark:border-neutral-700 rounded-2xl shadow-xl p-4 z-50 text-xs animate-in fade-in zoom-in-95 duration-100 space-y-3 max-h-96 overflow-y-auto no-scrollbar">
                    <div className="flex items-center justify-between border-b border-gray-100 dark:border-neutral-800 pb-2">
                      <span className="font-bold text-gray-900 dark:text-neutral-100 text-[11px] uppercase tracking-wider flex items-center gap-1.5">
                        <Cpu className="w-3.5 h-3.5 text-[#2563eb]" />
                        Meeting Model Details
                      </span>
                      <button
                        onClick={() => setModelsPopoverOpen(false)}
                        className="text-gray-400 hover:text-gray-600 dark:hover:text-neutral-300 p-0.5 rounded cursor-pointer"
                        title="Close popover"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Available Models */}
                    <div className="space-y-1">
                      <div className="text-[10px] font-bold text-gray-400 uppercase tracking-wider px-1">
                        Choose Summary Model
                      </div>
                      {AI_PROVIDERS_CONFIG.flatMap(prov => {
                        const cred = settings?.aiProviders?.[prov.id];
                        const isBuiltin = prov.id === 'builtin-ai' || prov.id === 'builtin';
                        const isConnected = cred?.status === 'connected' || (isBuiltin && isAiReady) || Boolean(cred?.apiKey);
                        if (!isBuiltin && !isConnected) return [];

                        return getAvailableModelsForProvider(settings, prov.id).map(m => {
                          const isSelected = (settings?.activeAIProvider === prov.id || (!settings?.activeAIProvider && isBuiltin)) && settings?.selectedModel === m.id;
                          return (
                            <div
                              key={`${prov.id}-${m.id}`}
                              onClick={async () => {
                                try {
                                  await updateSettings({
                                    activeAIProvider: prov.id,
                                    selectedModel: m.id,
                                    summaryProvider: prov.id,
                                    summaryModel: m.id,
                                  });
                                  showToast('AI Model Selected', `Active summary model set to ${m.name}`, 'success');
                                  setModelsPopoverOpen(false);
                                } catch (err: unknown) {
                                  showToast('Model Selection Error', getErrorMessage(err) || 'Failed to select model', 'error');
                                }
                              }}
                              className={`flex items-center justify-between px-3 py-2 rounded-xl cursor-pointer transition ${
                                isSelected
                                  ? 'bg-[#eff6ff] dark:bg-blue-950/40 text-[#2563eb] font-bold border border-blue-200 dark:border-blue-900'
                                  : 'hover:bg-gray-50 dark:hover:bg-neutral-800 text-gray-700 dark:text-neutral-200 border border-transparent'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className={`w-2 h-2 rounded-full flex-none ${isConnected ? 'bg-emerald-500' : 'bg-gray-300'}`} />
                                <div className="truncate">
                                  <span className="font-medium text-xs">{m.name}</span>
                                  <span className="text-[10px] text-gray-400 ml-1.5">({prov.name})</span>
                                </div>
                              </div>
                              {isSelected && <Check className="w-3.5 h-3.5 text-[#2563eb] flex-none ml-2" />}
                            </div>
                          );
                        });
                      })}
                    </div>

                    {/* Execution Details */}
                    <div className="pt-2 border-t border-gray-100 dark:border-neutral-800 space-y-1.5 text-[11px] text-gray-500 dark:text-neutral-400">
                      <div className="flex justify-between">
                        <span>Transcription:</span>
                        <span className="font-semibold text-gray-800 dark:text-neutral-200 text-right truncate max-w-[190px]">
                          {activeTranscriptionModel?.name || 'Parakeet TDT 0.6B v3 INT8'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Summary Model:</span>
                        <span className="font-semibold text-gray-800 dark:text-neutral-200 text-right truncate max-w-[190px]">
                          {summary?.modelUsed || (activeMomModel.modelId ? (activeMomModel.modelName || activeMomModel.modelId) : 'Qwen 3.5 4B')}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Provider / Engine:</span>
                        <span className="font-semibold text-gray-800 dark:text-neutral-200 text-right truncate max-w-[190px]">
                          {activeMomModel.providerName || (activeMomModel.providerId === 'builtin-ai' ? 'On-Device Neural Engine (Metal)' : 'Cloud AI')}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Duration:</span>
                        <span className="font-mono font-semibold text-gray-800 dark:text-neutral-200">
                          {displayDuration}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Transcripts:</span>
                        <span className="font-mono font-semibold text-gray-800 dark:text-neutral-200">
                          {activeMeeting.transcript?.length || 0} lines
                        </span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-gray-100 dark:border-neutral-800 flex justify-end">
                      <button
                        onClick={() => {
                          setModelsPopoverOpen(false);
                          navigateToAIModelSettings();
                        }}
                        className="text-[11px] font-bold text-[#2563eb] hover:underline cursor-pointer flex items-center gap-1"
                      >
                        Configure AI Models &rarr;
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 4. Language Selector */}
              <div className="relative w-full">
                <ToolbarSelect
                  isOpen={langMenuOpen}
                  variant="default"
                  className="w-full px-2 sm:px-2.5 gap-1.5 text-xs sm:text-[13px]"
                  icon={<Globe className="w-3.5 sm:w-4 h-3.5 sm:h-4 text-[#15803d] flex-none" />}
                  label={<span className="truncate">{activeLang}</span>}
                  tooltip={`Transcription and MOM language: ${activeLang}`}
                  onClick={() => {
                    setLangMenuOpen(!langMenuOpen);
                    setTemplateMenuOpen(false);
                    setModelsPopoverOpen(false);
                    setExportMenuOpen(false);
                    setOptionsMenuOpen(false);
                  }}
                />
                {langMenuOpen && (
                  <div className="absolute top-full mt-1.5 right-0 w-48 bg-white dark:bg-neutral-900 border border-[#e2e8f0] dark:border-neutral-700 rounded-xl shadow-xl py-1 z-50 text-xs animate-in fade-in zoom-in-95 duration-100 max-h-72 overflow-y-auto no-scrollbar">
                    {languages.map((lang) => (
                      <div
                        key={lang}
                        onClick={() => handleLanguageSelect(lang)}
                        className={`flex items-center justify-between px-3 py-2 cursor-pointer hover:bg-[#f8fafc] dark:hover:bg-neutral-800 ${
                          activeLang === lang ? 'text-[#2563eb] font-bold bg-[#eff6ff] dark:bg-blue-950/40' : 'text-[#374151] dark:text-neutral-200'
                        }`}
                      >
                        <span>{lang}</span>
                        {activeLang === lang && <Check className="w-3.5 h-3.5" />}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* SECOND ROW: 4 buttons with equal widths */}
            <div className="grid grid-cols-4 gap-2 w-full">
              {/* 5. Email Draft Button */}
              <div className="w-full">
                <ToolbarButton
                  onClick={() => openModal('email')}
                  variant="primary"
                  className="w-full px-2 sm:px-2.5 gap-1.5 text-xs sm:text-[13px]"
                  icon={<Mail className="w-3.5 sm:w-4 h-3.5 sm:h-4 text-[#1d4ed8] flex-none" />}
                  title="Generate follow-up email draft"
                  tooltip="Generate follow-up email draft"
                >
                  <span className="truncate">Email Draft</span>
                </ToolbarButton>
              </div>

              {/* 6. Export Dropdown */}
              <div className="relative w-full">
                <ToolbarSelect
                  isOpen={exportMenuOpen}
                  variant="default"
                  className="w-full px-2 sm:px-2.5 gap-1.5 text-xs sm:text-[13px]"
                  icon={<Download className="w-3.5 sm:w-4 h-3.5 sm:h-4 text-[#64748b] flex-none" />}
                  label={<span className="truncate">Export MOM</span>}
                  title="Export document (.doc, .pdf, .md)"
                  tooltip="Export document (.doc, .pdf, .md, print)"
                  onClick={() => {
                    setExportMenuOpen(!exportMenuOpen);
                    setTemplateMenuOpen(false);
                    setModelsPopoverOpen(false);
                    setLangMenuOpen(false);
                    setOptionsMenuOpen(false);
                  }}
                />
                {exportMenuOpen && (
                  <div
                    ref={exportMenuRef}
                    onKeyDown={handleExportMenuKeyDown}
                    role="menu"
                    aria-orientation="vertical"
                    className="absolute top-full mt-1.5 left-0 w-60 bg-white dark:bg-neutral-900 border border-[#e2e8f0] dark:border-neutral-700 rounded-2xl shadow-xl py-1.5 z-50 text-xs animate-in fade-in zoom-in-95 duration-100"
                  >
                    <div className="px-3 py-1 text-[10px] font-bold text-[#94a3b8] uppercase tracking-wider">Export Document</div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={async () => {
                        setExportMenuOpen(false);
                        try {
                          const savedPath = await exportService.exportToMarkdown(activeMeeting);
                          showToast('Markdown Downloaded', `Saved to ${savedPath}`, 'success');
                          sendDesktopNotification('MOM Report Downloaded', `Saved Markdown (.md) to ${savedPath}`);
                        } catch (err: unknown) {
                          showToast('Export Error', getErrorMessage(err) || 'Failed to export Markdown', 'error');
                        }
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-gray-700 dark:text-neutral-200 hover:bg-gray-50 dark:hover:bg-neutral-800 hover:text-blue-600 transition font-medium cursor-pointer"
                    >
                      <Download className="w-4 h-4 text-[#0284c7] flex-none" />
                      <div className="flex flex-col">
                        <span className="font-semibold text-xs">Markdown (.md)</span>
                        <span className="text-[10px] text-gray-400">Lightweight plain text</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={async () => {
                        setExportMenuOpen(false);
                        try {
                          const savedPath = await exportService.exportToWord(activeMeeting);
                          showToast('Word Document Downloaded', `Saved to ${savedPath}`, 'success');
                          sendDesktopNotification('MOM Report Downloaded', `Saved Word Document (.doc) to ${savedPath}`);
                        } catch (err: unknown) {
                          showToast('Export Error', getErrorMessage(err) || 'Failed to export Word document', 'error');
                        }
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-gray-700 dark:text-neutral-200 hover:bg-gray-50 dark:hover:bg-neutral-800 hover:text-blue-600 transition font-medium cursor-pointer"
                    >
                      <FileText className="w-4 h-4 text-[#2563eb] flex-none" />
                      <div className="flex flex-col">
                        <span className="font-semibold text-xs">Word Document (.doc)</span>
                        <span className="text-[10px] text-gray-400">Formatted for Word & Docs</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      disabled={isExportingPDF}
                      onClick={async () => {
                        if (isExportingPDF) return;
                        setIsExportingPDF(true);
                        try {
                          const result = await exportService.exportToPDF(activeMeeting);
                          const savedPath = typeof result === 'string' ? result : result.savedPath;
                          setExportMenuOpen(false);
                          showToast('MOM PDF Report Ready', `Saved vector PDF to ${savedPath}`, 'success');
                          sendDesktopNotification('MOM Report Downloaded', `Saved PDF report to ${savedPath}`);
                        } catch (err: unknown) {
                          showToast('Export Error', getErrorMessage(err) || 'Failed to export PDF', 'error');
                        } finally {
                          setIsExportingPDF(false);
                        }
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-gray-700 dark:text-neutral-200 hover:bg-gray-50 dark:hover:bg-neutral-800 hover:text-blue-600 transition font-medium cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-4 h-4 text-[#e2564c] flex-none" />
                      <div className="flex flex-col">
                        <span className="font-semibold text-xs">{isExportingPDF ? 'Generating PDF…' : 'PDF Document (.pdf)'}</span>
                        <span className="text-[10px] text-gray-400">Professional vector report</span>
                      </div>
                    </button>

                    <div className="h-px bg-gray-100 dark:bg-neutral-800 my-1" />

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setExportMenuOpen(false);
                        try {
                          exportService.printMeeting(activeMeeting);
                          showToast('Print Dialog Opened', 'Select your printer or choose Save as PDF', 'info');
                        } catch (err: unknown) {
                          showToast('Print Unavailable', 'Printing is not available here.', 'info');
                        }
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-gray-700 dark:text-neutral-200 hover:bg-gray-50 dark:hover:bg-neutral-800 hover:text-blue-600 transition font-medium cursor-pointer"
                    >
                      <Printer className="w-4 h-4 text-[#15803d] flex-none" />
                      <div className="flex flex-col">
                        <span className="font-semibold text-xs">Print Document</span>
                        <span className="text-[10px] text-gray-400">System print & PDF dialog</span>
                      </div>
                    </button>

                    {bilingualSegments.length > 0 && (
                      <>
                        <div className="h-px bg-gray-100 dark:bg-neutral-800 my-1" />
                        <div className="px-3 py-1 text-[10px] font-bold text-[#94a3b8] uppercase tracking-wider">
                          Bilingual Export
                        </div>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={async () => {
                            setExportMenuOpen(false);
                            try {
                              const savedPath = await exportService.exportBilingualMarkdown(
                                activeMeeting.title,
                                bilingualSegments
                              );
                              showToast('Bilingual Transcript Exported', `Saved to ${savedPath}`, 'success');
                            } catch (err: unknown) {
                              showToast('Export Error', getErrorMessage(err) || 'Failed to export bilingual Markdown', 'error');
                            }
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-gray-700 dark:text-neutral-200 hover:bg-gray-50 dark:hover:bg-neutral-800 hover:text-blue-600 transition font-medium cursor-pointer"
                        >
                          <Languages className="w-4 h-4 text-[#2563eb] flex-none" />
                          <div className="flex flex-col">
                            <span className="font-semibold text-xs">Bilingual Transcript (.md)</span>
                            <span className="text-[10px] text-gray-400">Original + translated dialogue</span>
                          </div>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={async () => {
                            setExportMenuOpen(false);
                            try {
                              const savedPath = await exportService.exportBilingualSrt(
                                activeMeeting.title,
                                bilingualSegments
                              );
                              showToast('SRT Subtitles Exported', `Saved to ${savedPath}`, 'success');
                            } catch (err: unknown) {
                              showToast('Export Error', getErrorMessage(err) || 'Failed to export SRT', 'error');
                            }
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-gray-700 dark:text-neutral-200 hover:bg-gray-50 dark:hover:bg-neutral-800 hover:text-blue-600 transition font-medium cursor-pointer"
                        >
                          <Download className="w-4 h-4 text-[#0284c7] flex-none" />
                          <div className="flex flex-col">
                            <span className="font-semibold text-xs">Bilingual Subtitles (.srt)</span>
                            <span className="text-[10px] text-gray-400">SubRip captions format</span>
                          </div>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={async () => {
                            setExportMenuOpen(false);
                            try {
                              const savedPath = await exportService.exportBilingualVtt(
                                activeMeeting.title,
                                bilingualSegments
                              );
                              showToast('WebVTT Subtitles Exported', `Saved to ${savedPath}`, 'success');
                            } catch (err: unknown) {
                              showToast('Export Error', getErrorMessage(err) || 'Failed to export VTT', 'error');
                            }
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-gray-700 dark:text-neutral-200 hover:bg-gray-50 dark:hover:bg-neutral-800 hover:text-blue-600 transition font-medium cursor-pointer"
                        >
                          <Download className="w-4 h-4 text-[#1d4ed8] flex-none" />
                          <div className="flex flex-col">
                            <span className="font-semibold text-xs">WebVTT Subtitles (.vtt)</span>
                            <span className="text-[10px] text-gray-400">HTML5 video tracks format</span>
                          </div>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* 7. Save Document Button */}
              <div className="w-full">
                <ToolbarButton
                  onClick={handleSaveMeeting}
                  variant="navy"
                  className="w-full px-2 sm:px-2.5 gap-1.5 text-xs sm:text-[13px]"
                  hasDot={hasUnsavedChanges}
                  icon={<Save className="w-3.5 sm:w-4 h-3.5 sm:h-4 text-white flex-none" />}
                  title="Save meeting document locally"
                  tooltip="Save meeting document locally"
                >
                  <span className="truncate text-white">Save Document</span>
                </ToolbarButton>
              </div>

              {/* 8. More Actions Dropdown */}
              <div className="relative w-full">
                <ToolbarSelect
                  isOpen={optionsMenuOpen}
                  variant="default"
                  className="w-full px-2 sm:px-2.5 gap-1.5 text-xs sm:text-[13px]"
                  icon={<MoreVertical className="w-3.5 sm:w-4 h-3.5 sm:h-4 text-[#64748b] flex-none" />}
                  label={<span className="truncate">More Actions</span>}
                  title="More meeting actions"
                  tooltip="More meeting actions (Rename, Copy, Delete)"
                  aria-haspopup="menu"
                  onClick={() => {
                    setOptionsMenuOpen(!optionsMenuOpen);
                    setLangMenuOpen(false);
                    setTemplateMenuOpen(false);
                    setModelsPopoverOpen(false);
                    setExportMenuOpen(false);
                  }}
                />
                {optionsMenuOpen && (
                  <div
                    ref={optionsMenuRef}
                    role="menu"
                    aria-orientation="vertical"
                    className="absolute top-full mt-1.5 right-0 w-56 sm:w-64 max-w-[calc(100vw-2rem)] bg-white dark:bg-neutral-900 border border-[#e2e8f0] dark:border-neutral-700 rounded-2xl shadow-xl py-1.5 z-50 text-xs animate-in fade-in zoom-in-95 duration-100"
                  >
                    {/* Rename Meeting */}
                    <button
                      role="menuitem"
                      onClick={() => {
                        setOptionsMenuOpen(false);
                        openRenameModal(activeMeeting);
                      }}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-gray-700 dark:text-neutral-200 hover:bg-gray-50 dark:hover:bg-neutral-800 hover:text-blue-600 transition font-medium cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4 text-[#2563eb]" />
                      <span>Rename Meeting</span>
                    </button>

                    {/* Copy Full MOM */}
                    <button
                      role="menuitem"
                      onClick={() => {
                        setOptionsMenuOpen(false);
                        handleCopyMOM();
                      }}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-gray-700 dark:text-neutral-200 hover:bg-gray-50 dark:hover:bg-neutral-800 transition font-medium cursor-pointer"
                    >
                      <Copy className="w-4 h-4 text-[#64748b]" />
                      <span>Copy Full MOM</span>
                    </button>

                    <div className="h-px bg-gray-100 dark:bg-neutral-800 my-1" />

                    {/* Delete Meeting */}
                    <button
                      role="menuitem"
                      onClick={() => {
                        setOptionsMenuOpen(false);
                        openDeleteModal(activeMeeting);
                      }}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition font-medium cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4 text-red-500" />
                      <span>Delete Meeting</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Missing Model Alert Banner (placed below top toolbar so toolbar remains flush at y=0) */}
          {!activeMomModel.isUsable && (
            <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs animate-in fade-in flex-none">
              <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
                {activeMomModel.status === 'loading' ? (
                  <Loader2 className="w-4 h-4 text-[#2563eb] animate-spin flex-none" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-amber-600 flex-none" />
                )}
                <span className="font-semibold">
                  AI not ready: {activeMomModel.error || 'Open Settings → AI Model to download or configure.'}
                </span>
              </div>
              {activeMomModel.status !== 'loading' && (
                <button
                  onClick={navigateToAIModelSettings}
                  className="px-3 py-1.5 bg-[#2563eb] hover:bg-[#1d4ed8] text-white font-bold rounded-lg shrink-0 transition flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer active:scale-95"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Install Model</span>
                </button>
              )}
            </div>
          )}

          {/* Template Regeneration Confirmation Dialog */}
          {pendingTemplateConfirm && (
            <div
              role="dialog"
              aria-label="Confirm template change"
              className="mx-4 mt-3 p-3.5 rounded-xl bg-[#eff6ff] dark:bg-blue-950/30 border border-[#bfdbfe] dark:border-blue-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs flex-none"
            >
              <div className="space-y-0.5 text-[#1e3a8a] dark:text-blue-200">
                <p className="font-bold">
                  Regenerate this MOM with &ldquo;{pendingTemplateConfirm}&rdquo;?
                </p>
                <p className="text-[11px] text-[#1d4ed8] dark:text-blue-300">
                  Your manual edits to the current MOM will be replaced. Undo is available.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-none">
                <button
                  type="button"
                  onClick={handleConfirmTemplateRegenerate}
                  className="px-3 py-1.5 rounded-lg bg-[#2563eb] hover:bg-[#1d4ed8] text-white font-bold cursor-pointer"
                >
                  Regenerate
                </button>
                <button
                  type="button"
                  onClick={() => setPendingTemplateConfirm(null)}
                  className="px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Restore Previous Version Banner after Template Change */}
          {!isGeneratingSummary && activeMeeting && hasPreviousSummary(activeMeeting.id) && (
            <div className="mx-4 mt-3 px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between text-xs flex-none">
              <span className="text-amber-900 font-medium">
                Replaced previous MOM with &ldquo;{activeTemplate}&rdquo;.
              </span>
              <button
                type="button"
                onClick={() => restorePreviousSummary(activeMeeting.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 font-semibold cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Restore previous version</span>
              </button>
            </div>
          )}

          {/* If No Summary Generated Yet */}
          {!summary ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
              {isGeneratingSummary ? (
                <div className="flex flex-col items-center space-y-5 max-w-sm w-full">
                  {/* Equalizer animation */}
                  <div className="flex items-center justify-center gap-1.5 h-10">
                    <span className="w-1 bg-[#2563eb] rounded-full animate-eq-1 shadow-xs" />
                    <span className="w-1 bg-[#3b82f6] rounded-full animate-eq-2 shadow-xs" />
                    <span className="w-1 bg-[#1d4ed8] rounded-full animate-eq-3 shadow-xs" />
                    <span className="w-1 bg-[#2563eb] rounded-full animate-eq-4 shadow-xs" />
                    <span className="w-1 bg-[#3b82f6] rounded-full animate-eq-5 shadow-xs" />
                    <span className="w-1 bg-[#1d4ed8] rounded-full animate-eq-6 shadow-xs" />
                  </div>

                  {/* Progress percentage */}
                  <div className="space-y-1">
                    <div className="flex items-baseline justify-center gap-1">
                      <span className="text-4xl font-black text-[#111827] tabular-nums font-sans">
                        {summaryProgress}
                      </span>
                      <span className="text-xl font-extrabold text-[#2563eb]">%</span>
                    </div>
                    <p className="text-xs font-bold text-[#4b5563] flex items-center justify-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 text-[#2563eb] animate-spin" />
                      <span>{summaryPhase}</span>
                    </p>
                  </div>

                  {/* Progress Bar */}
                  <div className="w-full space-y-1.5">
                    <div className="w-full h-2.5 bg-[#e2e8f0] rounded-full overflow-hidden p-0.5 relative">
                      <div
                        className="h-full bg-[linear-gradient(135deg,#3b82f6,#1d4ed8)] rounded-full transition-[width] duration-100 ease-linear relative overflow-hidden"
                        style={{ width: `${summaryProgress}%` }}
                      >
                        <div className="absolute inset-0 bg-white/30 animate-shimmer w-1/2" />
                      </div>
                    </div>
                    <div className="flex justify-between text-[10px] font-mono text-[#9aa2af]">
                      <span>Reading</span>
                      <span>Extracting</span>
                      <span>Writing</span>
                      <span>Checking</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-center gap-3">
                    <span className="text-[11px] font-mono text-[#6b7280] tabular-nums">
                      Elapsed: {summaryElapsedSec}s
                    </span>
                    <button
                      type="button"
                      onClick={cancelSummaryGeneration}
                      className="px-3 py-1 rounded-lg text-xs font-semibold text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 transition cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>

                  <p className="text-[11px] text-[#9aa2af]">
                    {activeMomModel.providerName || 'AI Provider'} &bull; {activeMomModel.modelId || 'Default Model'}
                  </p>
                </div>
              ) : (
                <>
                  <div className="w-16 h-16 rounded-2xl bg-[#f3f4f6] flex items-center justify-center text-[#9aa2af] mb-4 shadow-sm">
                    <Sparkles className="w-7 h-7 text-[#2563eb]" />
                  </div>
                  <h2 className="text-lg font-bold text-[#111827] mb-2">No Summary Generated Yet</h2>
                  <p className="text-xs text-[#6b7280] max-w-sm mb-6 leading-relaxed">
                    Generate a structured AI MOM summary of this transcript using <b>{activeTemplate}</b>.
                  </p>
                  <button
                    onClick={() => generateSummaryForActive(activeTemplate, activeLang)}
                    disabled={isGeneratingSummary}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563eb] hover:bg-[#1d4ed8] text-white font-bold text-sm shadow-md transition active:scale-95 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Sparkles className="w-4 h-4 text-yellow-300" />
                    <span>Generate Summary</span>
                  </button>
                </>
              )}
            </div>
          ) : (
            /* Minutes of Meeting Document View */
            <div className="flex-1 flex flex-col h-full overflow-hidden">
              {/* Regenerating 1% - 100% Progress Banner */}
              {isGeneratingSummary && (
                <div className="bg-[#eff6ff] border-b border-[#bfdbfe] px-6 py-3 space-y-2 animate-in fade-in slide-in-from-top-2 duration-150">
                  <div className="flex items-center justify-between text-xs font-bold text-[#1e3a8a]">
                    <span className="flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563eb]" />
                      <span>{summaryPhase}</span>
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-[#64748b] text-[11px] tabular-nums">{summaryElapsedSec}s</span>
                      <span className="font-mono text-[#2563eb] text-sm tabular-nums font-black">{summaryProgress}%</span>
                      <button
                        type="button"
                        onClick={cancelSummaryGeneration}
                        className="px-2 py-0.5 rounded-md text-[11px] font-semibold text-red-600 hover:text-red-700 bg-white border border-red-200 hover:bg-red-50 transition cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                  <div className="w-full h-2 bg-[#dbeafe] rounded-full overflow-hidden relative">
                    <div
                      className="h-full bg-[linear-gradient(135deg,#3b82f6,#1d4ed8)] rounded-full transition-[width] duration-100 ease-linear relative overflow-hidden"
                      style={{ width: `${summaryProgress}%` }}
                    >
                      <div className="absolute inset-0 bg-white/30 animate-shimmer w-1/2" />
                    </div>
                  </div>
                </div>
              )}

              {/* Editable Document Body */}
              {(() => {
                const tmpl = getTemplateConfig(activeTemplate);
                return (
                  <div className="flex-1 overflow-y-auto no-scrollbar p-4 sm:p-6 lg:p-8 space-y-6 max-w-3xl mx-auto w-full">
                    {/* 1. Header & Title */}
                    <div className="group/title relative">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#f3f4f6] text-[#374151] border border-[#e5e7eb]">
                          <FileText className="w-3.5 h-3.5 text-[#64748b]" />
                          <span>{activeTemplate}</span>
                        </span>
                      </div>

                      <div className="flex items-start justify-between gap-2">
                        <h1
                          contentEditable
                          suppressContentEditableWarning
                          onBlur={(e) => {
                            const newTitle = e.currentTarget.textContent || activeMeeting.title;
                            updateActiveMeeting({ title: newTitle });
                          }}
                          className="text-2xl font-black text-[#111827] hover:bg-yellow-50/70 p-1 -ml-1 rounded transition flex-1 min-w-0"
                        >
                          {activeMeeting.title}
                        </h1>
                        {confirmDeleteKey === 'title' ? (
                          <div className="flex items-center gap-1.5 pt-1 flex-none">
                            <button
                              type="button"
                              onClick={() =>
                                applyMomEditWithUndo(
                                  { ...summary, title: 'Untitled Meeting' },
                                  'Meeting title',
                                  'Untitled Meeting'
                                )
                              }
                              className="px-2 py-0.5 text-[11px] font-bold rounded bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                            >
                              Delete title?
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(null)}
                              className="px-2 py-0.5 text-[11px] font-semibold rounded border border-gray-200 text-gray-600 hover:bg-gray-50 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey('title')}
                            aria-label="Delete meeting title"
                            title="Delete meeting title"
                            className="opacity-0 group-hover/title:opacity-100 focus-visible:opacity-100 p-1.5 text-gray-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition cursor-pointer flex-none mt-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-3 text-xs text-[#9aa2af] mt-1 font-mono">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3 text-[#94a3b8]" /> {summary.date} &bull; {activeMeeting.duration}
                        </span>
                      </div>
                    </div>

                    {/* 2. Participants */}
                    <div className="flex items-center gap-2 flex-wrap text-xs text-[#4b5563]">
                      <div className="flex items-center gap-1.5 font-bold text-[#111827]">
                        <User className="w-3.5 h-3.5 text-[#6b7280]" />
                        <span>Participants:</span>
                      </div>

                      {(summary.attendees || []).length === 0 ? (
                        <span className="text-xs italic text-[#9aa2af]">
                          Participants not identified
                        </span>
                      ) : (
                        (summary.attendees || []).map((att, idx) => {
                          const pMeta = summary.participants?.[idx];
                          return (
                            <span
                              key={`${att}-${idx}`}
                              title={pMeta?.evidence ? `Evidence: ${pMeta.evidence}` : undefined}
                              className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-0.5 rounded-full text-xs font-medium bg-[#f3f4f6] text-[#374151] border border-[#e5e7eb] group transition"
                            >
                              <span
                                contentEditable
                                suppressContentEditableWarning
                                onBlur={(e) => handleUpdateAttendee(idx, e.currentTarget.textContent || '')}
                                className="hover:bg-yellow-50/70 px-0.5 rounded transition cursor-text outline-none"
                              >
                                {att}
                              </span>
                              {pMeta?.role && (
                                <span className="text-[10px] text-[#6b7280] bg-white px-1.5 py-0.2 rounded-full border border-[#e5e7eb]">
                                  {pMeta.role}
                                </span>
                              )}
                              <button
                                onClick={() => handleDeleteAttendee(idx)}
                                className="text-gray-400 hover:text-red-500 rounded-full p-0.5 transition cursor-pointer"
                                title={`Remove ${att}`}
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          );
                        })
                      )}

                      <button
                        onClick={handleAddAttendee}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border border-dashed border-gray-300 hover:border-blue-400 bg-white hover:bg-blue-50 text-[11px] font-bold text-gray-500 hover:text-blue-600 transition cursor-pointer"
                        title="Add participant"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Add Person</span>
                      </button>
                    </div>

                    {/* 3. Summary Block */}
                    {summary.summary && summary.summary.trim().length > 0 && (
                      <div className="group/sec">
                        <div className="flex items-center justify-between mb-2">
                          <h3 className="text-xs font-black text-[#111827] uppercase tracking-wide">
                            {tmpl.summaryLabel}
                          </h3>
                          {confirmDeleteKey === 'sec-summary' ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  applyMomEditWithUndo(
                                    deleteSection(summary, 'summary'),
                                    `${tmpl.summaryLabel} section`
                                  )
                                }
                                className="px-2 py-0.5 text-[11px] font-bold rounded bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                              >
                                Delete section?
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(null)}
                                className="px-2 py-0.5 text-[11px] font-semibold rounded border border-gray-200 text-gray-600 hover:bg-gray-50 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey('sec-summary')}
                              aria-label={`Delete ${tmpl.summaryLabel} section`}
                              title={`Delete ${tmpl.summaryLabel} section`}
                              className="opacity-0 group-hover/sec:opacity-100 focus-visible:opacity-100 p-1 text-gray-400 hover:text-red-600 rounded hover:bg-red-50 transition cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <div className="space-y-2.5">
                          {splitParagraphs(summary.summary).map((para, pIdx) => (
                            <div
                              key={pIdx}
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (
                                  e.key === 'Delete' &&
                                  e.target === e.currentTarget
                                ) {
                                  e.preventDefault();
                                  applyMomEditWithUndo(
                                    deleteSummaryParagraph(summary, pIdx),
                                    'paragraph'
                                  );
                                }
                              }}
                              className="group/para flex items-start justify-between gap-2 rounded-lg p-1.5 -ml-1.5 hover:bg-[#f8fafc] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]/30"
                            >
                              <p className="text-[14.5px] leading-relaxed text-[#374151] flex-1">
                                {splitSentences(para).map((sentence, sIdx) => (
                                  <span
                                    key={sIdx}
                                    className="group/sent inline-flex items-baseline gap-0.5 mr-1.5 rounded px-0.5 hover:bg-yellow-50/70 transition"
                                  >
                                    <span
                                      contentEditable
                                      suppressContentEditableWarning
                                      onBlur={(e) => {
                                        const edited = (e.currentTarget.textContent || '').trim();
                                        const allParas = splitParagraphs(summary.summary);
                                        const sents = splitSentences(allParas[pIdx] || '');
                                        if (edited) sents[sIdx] = edited;
                                        else sents.splice(sIdx, 1);
                                        if (sents.length === 0) allParas.splice(pIdx, 1);
                                        else allParas[pIdx] = sents.join(' ');
                                        updateActiveSummary({ summary: allParas.join('\n\n') });
                                      }}
                                      className="outline-none"
                                    >
                                      {sentence}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        applyMomEditWithUndo(
                                          deleteSummarySentence(summary, pIdx, sIdx),
                                          'sentence'
                                        )
                                      }
                                      aria-label={`Delete sentence ${sIdx + 1}`}
                                      title="Delete sentence"
                                      className="opacity-0 group-hover/sent:opacity-100 focus-visible:opacity-100 inline-flex items-center justify-center text-gray-400 hover:text-red-600 p-0.5 rounded cursor-pointer align-middle transition"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </span>
                                ))}
                              </p>
                              <button
                                type="button"
                                onClick={() =>
                                  applyMomEditWithUndo(
                                    deleteSummaryParagraph(summary, pIdx),
                                    'paragraph'
                                  )
                                }
                                aria-label={`Delete summary paragraph ${pIdx + 1}`}
                                title="Delete paragraph"
                                className="opacity-0 group-hover/para:opacity-100 focus-visible:opacity-100 p-1 text-gray-400 hover:text-red-600 rounded hover:bg-red-50 transition cursor-pointer flex-none mt-0.5"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 4. Key Decisions */}
                    {summary.keyDecisions && summary.keyDecisions.length > 0 && (
                      <div className="group/sec">
                        <div className="flex items-center justify-between mb-2">
                          <h3 className="text-xs font-black text-[#111827] uppercase tracking-wide">
                            {tmpl.decisionsLabel}
                          </h3>
                          <div className="flex items-center gap-2">
                            <button
                              onClick={handleAddDecision}
                              className="text-xs text-[#2563eb] hover:underline font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" /> Add item
                            </button>
                            {confirmDeleteKey === 'sec-decisions' ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    applyMomEditWithUndo(
                                      deleteSection(summary, 'decisions'),
                                      `${tmpl.decisionsLabel} section`
                                    )
                                  }
                                  className="px-2 py-0.5 text-[11px] font-bold rounded bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                                >
                                  Delete section?
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteKey(null)}
                                  className="px-2 py-0.5 text-[11px] font-semibold rounded border border-gray-200 text-gray-600 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey('sec-decisions')}
                                aria-label={`Delete ${tmpl.decisionsLabel} section`}
                                title={`Delete ${tmpl.decisionsLabel} section`}
                                className="opacity-0 group-hover/sec:opacity-100 focus-visible:opacity-100 p-1 text-gray-400 hover:text-red-600 rounded hover:bg-red-50 transition cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        <ul className="list-disc pl-5 space-y-1.5 text-[14px] text-[#374151]">
                          {summary.keyDecisions.map((decision, idx) => (
                            <li
                              key={idx}
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Delete' && e.target === e.currentTarget) {
                                  e.preventDefault();
                                  applyMomEditWithUndo(deleteDecisionAt(summary, idx), 'decision');
                                }
                              }}
                              className="leading-relaxed group/row rounded pr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]/30"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span
                                  contentEditable
                                  suppressContentEditableWarning
                                  onBlur={(e) => {
                                    const updated = [...summary.keyDecisions];
                                    updated[idx] = e.currentTarget.textContent || '';
                                    updateActiveSummary({ keyDecisions: updated });
                                  }}
                                  className="hover:bg-yellow-50/70 p-0.5 rounded transition flex-1"
                                >
                                  {decision}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => applyMomEditWithUndo(deleteDecisionAt(summary, idx), 'decision')}
                                  aria-label={`Delete decision ${idx + 1}`}
                                  title="Delete decision"
                                  className="opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 p-1 text-gray-400 hover:text-red-600 rounded hover:bg-red-50 transition cursor-pointer flex-none"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* 5. Action Items Table */}
                    {summary.actionItems && summary.actionItems.length > 0 && (
                      <div className="group/sec">
                      <div className="flex items-center justify-between mb-2">
                        <h3 className="text-xs font-black text-[#111827] uppercase tracking-wide">
                          {tmpl.actionItemsLabel}
                        </h3>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={handleAddActionItem}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#2563eb] bg-[#eff6ff] hover:bg-[#dbeafe] px-2.5 py-1 rounded-lg transition cursor-pointer"
                          >
                            <Plus className="w-3 h-3" /> Add row
                          </button>
                          {confirmDeleteKey === 'sec-actions' ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  applyMomEditWithUndo(
                                    deleteSection(summary, 'actions'),
                                    `${tmpl.actionItemsLabel} section`
                                  )
                                }
                                className="px-2 py-0.5 text-[11px] font-bold rounded bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                              >
                                Delete section?
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(null)}
                                className="px-2 py-0.5 text-[11px] font-semibold rounded border border-gray-200 text-gray-600 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey('sec-actions')}
                              aria-label={`Delete ${tmpl.actionItemsLabel} section`}
                              title={`Delete ${tmpl.actionItemsLabel} section`}
                              className="opacity-0 group-hover/sec:opacity-100 focus-visible:opacity-100 p-1 text-gray-400 hover:text-red-600 rounded hover:bg-red-50 transition cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="border border-[#e5e7eb] rounded-xl overflow-x-auto no-scrollbar shadow-xs w-full">
                        <datalist id="mom-participant-owners">
                          {(summary.attendees || []).map((name, pIdx) => (
                            <option key={`${name}-${pIdx}`} value={name} />
                          ))}
                          <option value="Unassigned" />
                        </datalist>
                        <table className="w-full min-w-[500px] text-left text-xs border-collapse">
                          <thead className="bg-[#f9fafb] border-b border-[#e5e7eb] text-[#6b7280] font-bold uppercase tracking-wider">
                            <tr>
                              <th className="p-3 w-10 text-center">Done</th>
                              <th className="p-3 w-32">{tmpl.tableCols.owner}</th>
                              <th className="p-3">{tmpl.tableCols.task}</th>
                              <th className="p-3 w-32">{tmpl.tableCols.due}</th>
                              <th className="p-3 w-40">{tmpl.tableCols.notes}</th>
                              <th className="p-3 w-10 text-center"></th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#e5e7eb] text-[#374151]">
                            {summary.actionItems.map((act, idx) => (
                              <tr
                                key={act.id || idx}
                                tabIndex={0}
                                onKeyDown={(e) => {
                                  if (e.key === 'Delete' && e.target === e.currentTarget) {
                                    e.preventDefault();
                                    handleDeleteActionItem(idx);
                                  }
                                }}
                                className={`group/row hover:bg-[#f9fafb] transition ${
                                  act.completed ? 'bg-green-50/40 opacity-70' : ''
                                }`}
                              >
                                <td className="p-3 text-center">
                                  <input
                                    type="checkbox"
                                    checked={!!act.completed}
                                    onChange={() => handleToggleActionCompleted(idx)}
                                    className="w-4 h-4 text-[#2563eb] rounded border-gray-300 focus:ring-[#2563eb] cursor-pointer"
                                  />
                                </td>
                                <td className="p-3 font-semibold text-[#111827]">
                                  <input
                                    type="text"
                                    list="mom-participant-owners"
                                    value={act.owner}
                                    onChange={(e) => {
                                      const updated = [...summary.actionItems];
                                      updated[idx] = { ...updated[idx], owner: e.target.value };
                                      updateActiveSummary({ actionItems: updated });
                                    }}
                                    className="w-full bg-transparent hover:bg-yellow-50/70 focus:bg-white focus:ring-1 focus:ring-[#2563eb] px-1 py-0.5 rounded transition outline-none"
                                  />
                                </td>
                                <td className="p-3">
                                  <span
                                    contentEditable
                                    suppressContentEditableWarning
                                    onBlur={(e) => {
                                      const updated = [...summary.actionItems];
                                      updated[idx].task = e.currentTarget.textContent || '';
                                      updateActiveSummary({ actionItems: updated });
                                    }}
                                    className={`hover:bg-yellow-50/70 p-1 rounded transition block ${
                                      act.completed ? 'line-through text-gray-500' : ''
                                    }`}
                                  >
                                    {act.task}
                                  </span>
                                </td>
                                <td className="p-3 font-mono text-[11px] text-[#4b5563]">
                                  <span
                                    contentEditable
                                    suppressContentEditableWarning
                                    onBlur={(e) => {
                                      const updated = [...summary.actionItems];
                                      updated[idx].due = e.currentTarget.textContent || '';
                                      updateActiveSummary({ actionItems: updated });
                                    }}
                                    className="hover:bg-yellow-50/70 p-1 rounded transition block"
                                  >
                                    {act.due}
                                  </span>
                                </td>
                                <td className="p-3 text-[11px] text-[#6b7280]">
                                  <span
                                    contentEditable
                                    suppressContentEditableWarning
                                    onBlur={(e) => {
                                      const updated = [...summary.actionItems];
                                      updated[idx].notes = e.currentTarget.textContent || '';
                                      updateActiveSummary({ actionItems: updated });
                                    }}
                                    className="hover:bg-yellow-50/70 p-1 rounded transition block"
                                  >
                                    {act.notes}
                                  </span>
                                </td>
                                <td className="p-3 text-center">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteActionItem(idx)}
                                    aria-label={`Delete action item ${idx + 1}`}
                                    title="Delete action item"
                                    className="opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 text-gray-400 hover:text-red-600 transition p-1 rounded hover:bg-red-50 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                    {/* 6. Discussion Highlights */}
                    {summary.discussionHighlights && summary.discussionHighlights.length > 0 && (
                      <div className="group/sec">
                        <div className="flex items-center justify-between mb-2">
                          <h3 className="text-xs font-black text-[#111827] uppercase tracking-wide">
                            {tmpl.highlightsLabel}
                          </h3>
                          <div className="flex items-center gap-2">
                            <button
                              onClick={handleAddHighlight}
                              className="text-xs text-[#2563eb] hover:underline font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" /> Add highlight
                            </button>
                            {confirmDeleteKey === 'sec-highlights' ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    applyMomEditWithUndo(
                                      deleteSection(summary, 'highlights'),
                                      `${tmpl.highlightsLabel} section`
                                    )
                                  }
                                  className="px-2 py-0.5 text-[11px] font-bold rounded bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                                >
                                  Delete section?
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteKey(null)}
                                  className="px-2 py-0.5 text-[11px] font-semibold rounded border border-gray-200 text-gray-600 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey('sec-highlights')}
                                aria-label={`Delete ${tmpl.highlightsLabel} section`}
                                title={`Delete ${tmpl.highlightsLabel} section`}
                                className="opacity-0 group-hover/sec:opacity-100 focus-visible:opacity-100 p-1 text-gray-400 hover:text-red-600 rounded hover:bg-red-50 transition cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        <ul className="list-disc pl-5 space-y-1.5 text-[14px] text-[#374151]">
                          {summary.discussionHighlights.map((highlight, idx) => (
                            <li
                              key={idx}
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Delete' && e.target === e.currentTarget) {
                                  e.preventDefault();
                                  applyMomEditWithUndo(deleteHighlightAt(summary, idx), 'highlight');
                                }
                              }}
                              className="leading-relaxed group/row rounded pr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]/30"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span
                                  contentEditable
                                  suppressContentEditableWarning
                                  onBlur={(e) => {
                                    const updated = [...summary.discussionHighlights];
                                    updated[idx] = e.currentTarget.textContent || '';
                                    updateActiveSummary({ discussionHighlights: updated });
                                  }}
                                  className="hover:bg-yellow-50/70 p-0.5 rounded transition flex-1"
                                >
                                  {highlight}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => applyMomEditWithUndo(deleteHighlightAt(summary, idx), 'highlight')}
                                  aria-label={`Delete highlight ${idx + 1}`}
                                  title="Delete highlight"
                                  className="opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 p-1 text-gray-400 hover:text-red-600 rounded hover:bg-red-50 transition cursor-pointer flex-none"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* 7. Next Steps */}
                    {summary.nextSteps && summary.nextSteps.length > 0 && (
                      <div className="group/sec">
                        <div className="flex items-center justify-between mb-2">
                          <h3 className="text-xs font-black text-[#111827] uppercase tracking-wide">
                            {tmpl.nextStepsLabel}
                          </h3>
                          {confirmDeleteKey === 'sec-nextsteps' ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  applyMomEditWithUndo(
                                    deleteSection(summary, 'nextSteps'),
                                    `${tmpl.nextStepsLabel} section`
                                  )
                                }
                                className="px-2 py-0.5 text-[11px] font-bold rounded bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                              >
                                Delete section?
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(null)}
                                className="px-2 py-0.5 text-[11px] font-semibold rounded border border-gray-200 text-gray-600 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey('sec-nextsteps')}
                              aria-label={`Delete ${tmpl.nextStepsLabel} section`}
                              title={`Delete ${tmpl.nextStepsLabel} section`}
                              className="opacity-0 group-hover/sec:opacity-100 focus-visible:opacity-100 p-1 text-gray-400 hover:text-red-600 rounded hover:bg-red-50 transition cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <ul className="list-disc pl-5 space-y-1 text-[13.5px] text-[#4b5563]">
                          {summary.nextSteps.map((step, idx) => (
                            <li
                              key={idx}
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Delete' && e.target === e.currentTarget) {
                                  e.preventDefault();
                                  applyMomEditWithUndo(deleteNextStepAt(summary, idx), 'next step');
                                }
                              }}
                              className="group/row rounded pr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]/30"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span
                                  contentEditable
                                  suppressContentEditableWarning
                                  onBlur={(e) => {
                                    const updated = [...(summary.nextSteps || [])];
                                    updated[idx] = e.currentTarget.textContent || '';
                                    updateActiveSummary({ nextSteps: updated });
                                  }}
                                  className="hover:bg-yellow-50/70 p-0.5 rounded transition flex-1"
                                >
                                  {step}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => applyMomEditWithUndo(deleteNextStepAt(summary, idx), 'next step')}
                                  aria-label={`Delete next step ${idx + 1}`}
                                  title="Delete next step"
                                  className="opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 p-1 text-gray-400 hover:text-red-600 rounded hover:bg-red-50 transition cursor-pointer flex-none"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* 8. Additional Custom Template Sections */}
                    {summary.sectionsData && Object.entries(summary.sectionsData).map(([secName, secVal], sIdx) => {
                      const sectionItems = Array.isArray(secVal) ? secVal as unknown[] : null;
                      const normKey = secName.toLowerCase();
                      if (
                        normKey.includes('summary') ||
                        normKey.includes('decision') ||
                        normKey.includes('action') ||
                        normKey.includes('highlight') ||
                        normKey.includes('next step') ||
                        normKey.includes('next-step')
                      ) {
                        return null;
                      }
                      if (!secVal || (sectionItems && sectionItems.length === 0)) return null;
                      return (
                        <div key={sIdx} className="space-y-2 group/sec">
                          <div className="flex items-center justify-between">
                            <h3 className="text-xs font-black text-[#111827] uppercase tracking-wide flex items-center gap-2">
                              <span className="w-2 h-2 rounded-full bg-[#2563eb]" />
                              <span>{secName}</span>
                            </h3>
                            {confirmDeleteKey === `sec-custom-${secName}` ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    applyMomEditWithUndo(
                                      deleteSection(summary, 'custom', secName),
                                      `${secName} section`
                                    )
                                  }
                                  className="px-2 py-0.5 text-[11px] font-bold rounded bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                                >
                                  Delete section?
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteKey(null)}
                                  className="px-2 py-0.5 text-[11px] font-semibold rounded border border-gray-200 text-gray-600 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(`sec-custom-${secName}`)}
                                aria-label={`Delete ${secName} section`}
                                title={`Delete ${secName} section`}
                                className="opacity-0 group-hover/sec:opacity-100 focus-visible:opacity-100 p-1 text-gray-400 hover:text-red-600 rounded hover:bg-red-50 transition cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          {sectionItems ? (
                            <ul className="list-disc pl-5 space-y-1.5 text-[14px] text-[#374151]">
                              {sectionItems.map((item, iIdx) => (
                                <li key={iIdx} className="leading-relaxed group/row">
                                  <div className="flex items-start justify-between gap-2">
                                    <span className="flex-1">
                                      {typeof item === 'object' && item !== null ? JSON.stringify(item) : String(item)}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        applyMomEditWithUndo(
                                          deleteCustomSectionItem(summary, secName, iIdx),
                                          'item'
                                        )
                                      }
                                      aria-label={`Delete ${secName} item ${iIdx + 1}`}
                                      title="Delete item"
                                      className="opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 p-1 text-gray-400 hover:text-red-600 rounded hover:bg-red-50 transition cursor-pointer flex-none"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <div className="flex items-start justify-between gap-2 group/row">
                              <p className="text-[14.5px] leading-relaxed text-[#374151] flex-1">
                                {String(secVal)}
                              </p>
                              <button
                                type="button"
                                onClick={() =>
                                  applyMomEditWithUndo(
                                    deleteSection(summary, 'custom', secName),
                                    'paragraph'
                                  )
                                }
                                aria-label={`Delete ${secName} paragraph`}
                                title="Delete paragraph"
                                className="opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 p-1 text-gray-400 hover:text-red-600 rounded hover:bg-red-50 transition cursor-pointer flex-none"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* Floating 8s Undo Toast/Bar inside MOM pane */}
                    {undoBannerLabel && momUndoStack.length > 0 && (
                      <div
                        role="status"
                        aria-live="polite"
                        className="sticky bottom-3 mx-auto w-fit bg-[#0f172a] text-white px-4 py-2 rounded-xl shadow-lg border border-slate-700 flex items-center gap-3 text-xs z-30 animate-in fade-in slide-in-from-bottom-2"
                      >
                        <span className="font-medium">{undoBannerLabel}</span>
                        <button
                          type="button"
                          onClick={handleUndoMomEdit}
                          className="px-2.5 py-1 rounded-lg bg-[#2563eb] hover:bg-[#1d4ed8] text-white font-bold cursor-pointer transition"
                        >
                          Undo (⌘Z)
                        </button>
                        <button
                          type="button"
                          onClick={() => setUndoBannerLabel(null)}
                          aria-label="Dismiss undo notice"
                          className="text-slate-400 hover:text-white p-0.5 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}
        </div>

      </div>
    </div>
  );
};

