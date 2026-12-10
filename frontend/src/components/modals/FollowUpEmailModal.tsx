// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { getErrorMessage, isAbortError } from '@/utils/errors';
import React, { useState, useEffect, useRef } from 'react';
import { useMeeting } from '../../context/MeetingContext';
import { api } from '../../services/api';
import { exportService } from '../../services/export';
import { getEffectiveModelForAgent } from '../../utils/aiModelConfig';
import { notifyAiError, parseAiError } from '../../utils/aiErrorNotifier';
import {
  buildGmailUrl,
  buildOutlookWorkUrl,
  buildOutlookPersonalUrl,
  isUrlTruncated,
  MailParams
} from '../../utils/mailLinks';
import {
  Mail,
  X,
  Copy,
  Check,
  Send,
  Sparkles,
  Loader2,
  Download,
  AlertCircle,
  CheckCircle2,
  Building2,
  Globe,
  UserCheck,
  ChevronDown
} from 'lucide-react';

// Re-export helpers for backward compatibility with existing tests and imports
export {
  buildGmailUrl,
  buildOutlookWorkUrl,
  buildOutlookPersonalUrl,
  isUrlTruncated
};

export function buildMailto(params: { to?: string; cc?: string; subject?: string; body?: string }): string {
  const parts: string[] = [];
  if (params.cc && params.cc.trim()) {
    parts.push(`cc=${encodeURIComponent(params.cc.trim())}`);
  }
  if (params.subject && params.subject.trim()) {
    parts.push(`subject=${encodeURIComponent(params.subject.trim())}`);
  }
  if (params.body) {
    let formattedBody = params.body.replace(/\r?\n/g, '\r\n');
    if (formattedBody.length > 1800) {
      formattedBody = formattedBody.slice(0, 1750) + '\r\n\r\n[Full email text copied to clipboard]';
    }
    parts.push(`body=${encodeURIComponent(formattedBody)}`);
  }
  const to = params.to && params.to.trim() ? encodeURIComponent(params.to.trim()) : '';
  return `mailto:${to}${parts.length > 0 ? '?' + parts.join('&') : ''}`;
}

export function buildWebmailUrls(subject: string, body: string) {
  return {
    gmail: buildGmailUrl({ subject, body }),
    outlook: buildOutlookPersonalUrl({ subject, body }),
    outlookWork: buildOutlookWorkUrl({ subject, body }),
  };
}

export const isTauriEnv = (): boolean => {
  return typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
};

export type WebmailService = 'gmail' | 'outlook-work' | 'outlook-personal' | 'mailto';

interface StatusMessage {
  type: 'success' | 'error';
  text: string;
  details?: string;
  showCopy?: boolean;
}

export const FollowUpEmailModal: React.FC = () => {
  const { modals, closeModal, activeMeeting, showToast, settings, navigateToAIModelSettings, generateMom } = useMeeting();
  const [tone, setTone] = useState<'professional' | 'concise' | 'action-oriented'>('professional');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [loading, setLoading] = useState(false);
  const [needsSummaryPrompt, setNeedsSummaryPrompt] = useState(false);
  const [draftModelUsed, setDraftModelUsed] = useState<string>('');
  const [variantSeed, setVariantSeed] = useState(0);
  const [cooldown, setCooldown] = useState(false);
  const [activeService, setActiveService] = useState<WebmailService | null>(null);
  const [statusMessage, setStatusMessage] = useState<StatusMessage | null>(null);
  const [copied, setCopied] = useState(false);
  const lastLoadedMeetingIdRef = useRef<string | null>(null);
  const hasUserEditedRef = useRef(false);

  // Split button & menu state
  const [menuOpen, setMenuOpen] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [lastMailTarget, setLastMailTarget] = useState<WebmailService>(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('minomeet_last_mail_target');
        if (stored === 'gmail' || stored === 'outlook-work' || stored === 'outlook-personal' || stored === 'mailto') {
          return stored;
        }
      } catch {}
    }
    return 'mailto';
  });
  const [makeDefault, setMakeDefault] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      try {
        return localStorage.getItem('minomeet_mail_target_as_default') === 'true';
      } catch {}
    }
    return false;
  });

  const menuRef = useRef<HTMLDivElement>(null);
  const chevronButtonRef = useRef<HTMLButtonElement>(null);

  const agentModel = getEffectiveModelForAgent(settings, 'follow_up_email');

  useEffect(() => {
    if (!modals.email) {
      lastLoadedMeetingIdRef.current = null;
      hasUserEditedRef.current = false;
      return;
    }
    if (activeMeeting) {
      const sameMeeting = lastLoadedMeetingIdRef.current === activeMeeting.id;
      if (sameMeeting && (hasUserEditedRef.current || body.trim().length > 0)) {
        return;
      }
      lastLoadedMeetingIdRef.current = activeMeeting.id;
      setStatusMessage(null);
      loadEmailDraft(tone, variantSeed, false);
    }
  }, [modals.email, activeMeeting?.id, Boolean(activeMeeting?.summary)]);

  // Click outside to close chevron menu
  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(e.target as Node) &&
        chevronButtonRef.current &&
        !chevronButtonRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [menuOpen]);

  const handleToneChange = (newTone: 'professional' | 'concise' | 'action-oriented') => {
    setTone(newTone);
    setVariantSeed(0);
    setStatusMessage(null);
    hasUserEditedRef.current = false;
    loadEmailDraft(newTone, 0, needsSummaryPrompt);
  };

  const handleRegenerate = () => {
    const nextSeed = variantSeed + 1;
    setVariantSeed(nextSeed);
    setStatusMessage(null);
    hasUserEditedRef.current = false;
    loadEmailDraft(tone, nextSeed, needsSummaryPrompt);
  };

  if (!modals.email || !activeMeeting) return null;

  const loadEmailDraft = async (
    selectedTone: 'professional' | 'concise' | 'action-oriented',
    seed: number = 0,
    allowExcerpt: boolean = false
  ) => {
    if (!agentModel.isUsable) {
      const reasonMsg = agentModel.error || 'AI model not configured in Settings → AI Model.';
      notifyAiError({
        feature: 'Follow-Up Email',
        code: agentModel.status === 'loading' ? 'model_not_loaded' : 'not_configured',
        message: reasonMsg
      });
      setStatusMessage({
        type: 'error',
        text: `AI not ready: ${reasonMsg}`
      });
      return;
    }
    setLoading(true);
    setNeedsSummaryPrompt(false);
    try {
      const res = await api.generateFollowUpEmail(
        activeMeeting.id,
        selectedTone,
        undefined,
        seed,
        allowExcerpt
      );
      if (res.needsSummary && !allowExcerpt) {
        setNeedsSummaryPrompt(true);
        setSubject('');
        setBody('');
        setDraftModelUsed(res.modelUsed || '');
        return;
      }
      setSubject(res.subject);
      setBody(res.body);
      setDraftModelUsed(res.modelUsed || '');
      hasUserEditedRef.current = false;
      if (res.aiError || res.usedFallback) {
        const parsed = res.aiError
          ? parseAiError(res.aiError)
          : parseAiError(res.warning || 'Used fallback template due to AI failure.');
        notifyAiError({
          feature: 'Follow-Up Email',
          code: parsed.code,
          message: parsed.message,
          onRetry: () => loadEmailDraft(selectedTone, seed, allowExcerpt)
        });
        setStatusMessage({
          type: 'error',
          text: `${parsed.message} (Loaded concise fallback draft)`
        });
      }
    } catch (err: unknown) {
      const parsed = parseAiError(err);
      notifyAiError({
        feature: 'Follow-Up Email',
        code: parsed.code,
        message: parsed.message,
        onRetry: () => loadEmailDraft(selectedTone, seed, allowExcerpt)
      });
      setStatusMessage({
        type: 'error',
        text: parsed.message
      });
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    const full = subject.trim() ? `Subject: ${subject}\n\n${body}` : body;
    await exportService.copyToClipboard(full);
    showToast('Email draft copied to clipboard', '', 'success');
  };

  const handleOpen = async (service: WebmailService) => {
    if (cooldown || loading) return;

    // Start 1.5s button cooldown to prevent double opens
    setCooldown(true);
    setTimeout(() => setCooldown(false), 1500);

    setActiveService(service);
    setStatusMessage(null);

    // Respect user's currently displayed/edited text
    const fullText = subject.trim() ? `Subject: ${subject}\n\n${body}` : body;
    const params: MailParams = { subject, body };

    let url = '';
    let serviceLabel = '';

    switch (service) {
      case 'gmail':
        url = buildGmailUrl(params);
        serviceLabel = 'Gmail';
        break;
      case 'outlook-work':
        url = buildOutlookWorkUrl(params);
        serviceLabel = 'Outlook';
        break;
      case 'outlook-personal':
        url = buildOutlookPersonalUrl(params);
        serviceLabel = 'Outlook.com';
        break;
      case 'mailto':
        url = buildMailto(params);
        serviceLabel = 'mail app';
        break;
    }

    const isWebCompanion = !isTauriEnv();

    if (isWebCompanion) {
      let openFailed = false;
      if (service === 'mailto') {
        try {
          const a = document.createElement('a');
          a.href = url;
          a.click();
        } catch (e) {
          window.location.href = url;
        }
      } else {
        const popup = window.open(url, '_blank', 'noopener,noreferrer');
        if (!popup) {
          openFailed = true;
        }
      }

      // Always copy full text to clipboard
      exportService.copyToClipboard(fullText).catch((err) => console.warn('Clipboard write error:', err));

      if (openFailed) {
        setStatusMessage({
          type: 'error',
          text: `Could not open ${serviceLabel}. Popups may be blocked by your browser.`,
          showCopy: true
        });
        setActiveService(null);
        return;
      }
    } else {
      // In Tauri desktop context:
      // 1. Copy full text to clipboard first so no user content is ever lost
      try {
        await exportService.copyToClipboard(fullText);
      } catch (err) {
        console.warn('[FollowUpEmailModal] Clipboard copy failed:', err);
      }

      // 2. Open via native Rust command
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        if (service === 'mailto') {
          await invoke('open_mailto', { url });
        } else {
          await invoke('open_url', { url });
        }
      } catch (err: unknown) {
        console.error(`[FollowUpEmailModal] Failed to launch ${serviceLabel}:`, err);
        setStatusMessage({
          type: 'error',
          text: `Could not open ${serviceLabel}.`,
          details: getErrorMessage(err) || String(err),
          showCopy: true
        });
        setActiveService(null);
        return;
      }
    }

    // Success inline status (under footer in small muted text)
    const truncated = isUrlTruncated(url);
    setStatusMessage({
      type: 'success',
      text: `Opened in ${serviceLabel}. Text also copied.`,
      details: truncated
        ? 'Note: Email body was truncated to fit browser URL length limits; the complete draft was copied to your clipboard.'
        : undefined
    });
    showToast(`Draft opened in ${serviceLabel}`, 'The text was also copied to your clipboard in case your browser truncated it.', 'success');
    setActiveService(null);
  };

  const handleSelectService = (target: WebmailService) => {
    setLastMailTarget(target);
    try {
      localStorage.setItem('minomeet_last_mail_target', target);
    } catch {}
    setMenuOpen(false);
    handleOpen(target);
  };

  // Determine active main action button target
  const mainServiceTarget: WebmailService = (makeDefault && lastMailTarget) ? lastMailTarget : 'mailto';

  // Config mapping for services
  const getServiceInfo = (target: WebmailService) => {
    switch (target) {
      case 'gmail':
        return { label: 'Open Gmail', title: 'Gmail', hint: 'opens in your browser', icon: Globe };
      case 'outlook-work':
        return { label: 'Open Outlook (work or school)', title: 'Outlook, work or school', hint: 'outlook.office.com', icon: Building2 };
      case 'outlook-personal':
        return { label: 'Open Outlook.com (personal)', title: 'Outlook.com, personal', hint: 'outlook.live.com', icon: UserCheck };
      case 'mailto':
      default:
        return { label: 'Open in mail app', title: 'Default mail app', hint: 'System mail client', icon: Send };
    }
  };

  const mainServiceInfo = getServiceInfo(mainServiceTarget);
  const MainServiceIcon = mainServiceInfo.icon;

  // Services listed in the chevron menu
  const menuServices: Array<{ id: WebmailService; title: string; hint: string; icon: React.ComponentType<{ className?: string }> }> =
    makeDefault && lastMailTarget !== 'mailto'
      ? [
          { id: 'mailto', title: 'Default mail app', hint: 'System mail client', icon: Send },
          { id: 'gmail', title: 'Gmail', hint: 'opens in your browser', icon: Globe },
          { id: 'outlook-work', title: 'Outlook, work or school', hint: 'outlook.office.com', icon: Building2 },
          { id: 'outlook-personal', title: 'Outlook.com, personal', hint: 'outlook.live.com', icon: UserCheck },
        ]
      : [
          { id: 'gmail', title: 'Gmail', hint: 'opens in your browser', icon: Globe },
          { id: 'outlook-work', title: 'Outlook, work or school', hint: 'outlook.office.com', icon: Building2 },
          { id: 'outlook-personal', title: 'Outlook.com, personal', hint: 'outlook.live.com', icon: UserCheck },
        ];

  const handleMenuKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setMenuOpen(false);
      chevronButtonRef.current?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setFocusedIndex((prev) => (prev + 1) % menuServices.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setFocusedIndex((prev) => (prev - 1 + menuServices.length) % menuServices.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = menuServices[focusedIndex];
      if (target) {
        handleSelectService(target.id);
      }
    }
  };

  return (
    <div className="fixed inset-0 bg-[#0f1117]/65 backdrop-blur-xs flex items-center justify-center z-50 p-3 sm:p-4">
      <div className="bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-[#e5e7eb] dark:border-neutral-800 w-[calc(100vw-2rem)] max-w-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-2rem)] animate-in fade-in zoom-in duration-150">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4 border-b border-[#e5e7eb] dark:border-neutral-800 flex-none">
          <div className="flex items-center gap-2 font-black text-base text-[#111827] dark:text-neutral-100">
            <Mail className="w-4 h-4 text-[#2563eb]" />
            <span>Generate Follow-Up Email Draft</span>
          </div>
          <button
            onClick={() => closeModal('email')}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-neutral-300 p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-neutral-800 transition cursor-pointer"
            title="Close dialog"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Missing Model Alert Banner */}
        {!agentModel.isUsable && (
          <div className="mx-4 sm:mx-6 my-2.5 p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-amber-900 dark:text-amber-200 flex-none">
            <div className="flex items-center gap-2">
              <span className="font-medium">
                AI not ready: {agentModel.error || 'Configure a model in Settings → AI Model to enable this feature.'}
              </span>
            </div>
            <button
              onClick={navigateToAIModelSettings}
              className="px-3 py-1.5 bg-[#2563eb] hover:bg-[#1d4ed8] text-white font-bold rounded-lg shrink-0 transition flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer active:scale-95"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Install Model</span>
            </button>
          </div>
        )}

        {/* Tone Selector */}
        <div className="px-4 sm:px-6 py-2.5 sm:py-3 bg-[#f8fafd] dark:bg-neutral-800/40 border-b border-[#e5e7eb] dark:border-neutral-800 flex items-center justify-between flex-wrap gap-2 flex-none">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-[#6b7280] dark:text-neutral-400">Email Style / Tone:</span>
            {(['professional', 'concise', 'action-oriented'] as const).map((t) => (
              <button
                key={t}
                onClick={() => handleToneChange(t)}
                className={`px-3 py-1 rounded-lg text-xs font-bold capitalize transition cursor-pointer border ${
                  tone === t
                    ? 'bg-[#2563eb] border-[#2563eb] text-white shadow-2xs'
                    : 'bg-white dark:bg-neutral-800 border-[#d6dbe2] dark:border-neutral-700 text-[#374151] dark:text-neutral-200 hover:bg-[#f3f4f6] dark:hover:bg-neutral-700'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
          {variantSeed > 0 && (
            <span className="text-[11px] font-mono text-[#2563eb] bg-[#eff6ff] dark:bg-blue-950/50 px-2 py-0.5 rounded-md border border-[#bfdbfe] dark:border-blue-900">
              Alternative Version #{variantSeed + 1}
            </span>
          )}
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 space-y-4 flex-1 min-h-0 overflow-y-auto no-scrollbar">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 space-y-3">
              <Loader2 className="w-8 h-8 text-[#2563eb] animate-spin" />
              <p className="text-xs text-[#6b7280] dark:text-neutral-400 font-semibold">
                Synthesizing {tone} draft using {agentModel.modelId || 'AI LLM'}…
              </p>
            </div>
          ) : needsSummaryPrompt ? (
            <div className="py-10 px-4 text-center space-y-4 border border-dashed border-[#cbd5e1] dark:border-neutral-700 rounded-2xl bg-[#f8fafc] dark:bg-neutral-800/40">
              <div className="space-y-1.5 max-w-md mx-auto">
                <h4 className="text-sm font-bold text-[#111827] dark:text-neutral-100">
                  Generate summary first for the best follow-up email
                </h4>
                <p className="text-xs text-[#4b5563] dark:text-neutral-400 leading-relaxed">
                  Follow-up emails work from decisions, owners, and deadlines in your meeting summary so raw transcript lines aren&apos;t pasted in.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={async () => {
                    closeModal('email');
                    if (activeMeeting) {
                      await generateMom(
                        activeMeeting.id,
                        activeMeeting.summary?.templateId || activeMeeting.summary?.template || settings?.defaultTemplateId || settings?.defaultTemplate,
                        { language: activeMeeting.summary?.language || settings?.defaultLanguage }
                      );
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-[#2563eb] hover:bg-[#1d4ed8] text-white text-xs font-bold shadow-xs transition cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Generate summary first</span>
                </button>
                <button
                  type="button"
                  onClick={() => loadEmailDraft(tone, variantSeed, true)}
                  className="px-4 py-2 rounded-xl bg-white dark:bg-neutral-800 border border-[#d1d5db] dark:border-neutral-700 text-[#374151] dark:text-neutral-200 hover:bg-gray-50 dark:hover:bg-neutral-700 text-xs font-semibold transition cursor-pointer"
                >
                  Draft from short transcript excerpt
                </button>
              </div>
            </div>
          ) : (
            <>
              <div>
                <label className="block text-[11px] font-bold uppercase text-[#6b7280] dark:text-neutral-400 mb-1">
                  Subject Line
                </label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => {
                    hasUserEditedRef.current = true;
                    setSubject(e.target.value);
                  }}
                  className="w-full px-3.5 py-2 text-xs font-bold text-[#111827] dark:text-neutral-100 bg-white dark:bg-neutral-800 border border-[#d6dbe2] dark:border-neutral-700 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#2563eb]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-[#6b7280] dark:text-neutral-400 mb-1">
                  Email Body (Editable)
                </label>
                <textarea
                  rows={10}
                  value={body}
                  onChange={(e) => {
                    hasUserEditedRef.current = true;
                    setBody(e.target.value);
                  }}
                  className="w-full p-3.5 text-sm text-[#1f2937] dark:text-neutral-200 font-sans leading-relaxed bg-white dark:bg-neutral-800 border border-[#d6dbe2] dark:border-neutral-700 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#2563eb] resize-none whitespace-pre-wrap"
                />
              </div>
            </>
          )}
        </div>

        {/* Centralized AI Model Section */}
        <div className="px-6 py-2 bg-[#f8fafc] dark:bg-neutral-800/40 border-t border-[#e2e8f0] dark:border-neutral-800 flex items-center justify-between flex-wrap gap-2 text-xs flex-none">
          <div className="flex items-center gap-2">
            <span className="font-bold text-[#475569] dark:text-neutral-400">AI Model:</span>
            <span className="font-semibold text-[#1e293b] dark:text-neutral-200">
              {draftModelUsed || `${agentModel.providerName} • ${agentModel.modelId}`}
            </span>
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                agentModel.status === 'connected'
                  ? 'bg-[#dcfce7] text-[#15803d]'
                  : 'bg-[#f1f5f9] text-[#64748b]'
              }`}
            >
              {agentModel.status === 'connected' ? '● Ready' : '● Not Configured'}
            </span>
          </div>
          <button
            onClick={navigateToAIModelSettings}
            className="text-xs font-bold text-[#2563eb] hover:underline cursor-pointer flex-none"
          >
            Configure in Settings &rarr;
          </button>
        </div>

        {/* Redesigned Footer Actions with Split Button */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 px-4 sm:px-6 py-3.5 bg-[#f9fafb] dark:bg-neutral-900 border-t border-[#e5e7eb] dark:border-neutral-800 flex-none">
          {/* Left: Ghost button "Regenerate" */}
          <button
            type="button"
            onClick={handleRegenerate}
            disabled={loading || cooldown}
            title="Regenerate alternative draft"
            className="h-10 px-3 inline-flex items-center justify-center gap-1.5 text-sm font-semibold text-[#2563eb] hover:bg-blue-50/70 dark:hover:bg-blue-950/40 rounded-xl transition cursor-pointer disabled:opacity-50 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]/40 select-none flex-none self-start sm:self-auto"
          >
            <Sparkles className="w-4 h-4 flex-none" />
            <span className="whitespace-nowrap">Regenerate</span>
            {variantSeed > 0 && (
              <span className="text-xs text-gray-400 dark:text-neutral-500 font-normal ml-0.5">
                Draft #{variantSeed + 1}
              </span>
            )}
          </button>

          {/* Right Group: Copy + Split Button */}
          <div className="flex items-center justify-end gap-2.5 sm:gap-3 flex-wrap sm:flex-nowrap">
            {/* 1. Secondary Button "Copy" */}
            <button
              type="button"
              onClick={async () => {
                if (loading || cooldown) return;
                await handleCopy();
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
              disabled={loading || cooldown}
              title={copied ? 'Copied to clipboard' : 'Copy email'}
              aria-label={copied ? 'Copied to clipboard' : 'Copy email'}
              className="h-10 rounded-xl bg-white dark:bg-neutral-800 border border-[#e5e7eb] dark:border-neutral-700 px-3.5 gap-2 text-sm font-semibold text-[#374151] dark:text-neutral-200 shadow-xs hover:bg-[#f9fafb] dark:hover:bg-neutral-700 hover:border-[#cbd5e1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]/40 inline-flex items-center justify-center cursor-pointer transition disabled:opacity-50 select-none"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-emerald-600 flex-none" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 text-[#6b7280] dark:text-neutral-400 flex-none" />
                  <span>Copy</span>
                </>
              )}
            </button>

            {/* 2. Split Primary Button "Send email" */}
            <div
              role="group"
              aria-label="Send email options"
              className="relative inline-flex items-stretch h-10 rounded-xl shadow-xs bg-gradient-to-r from-[#2563eb] to-[#1d4ed8] hover:from-[#1d4ed8] hover:to-[#1e40af] text-white transition focus-within:ring-2 focus-within:ring-[#2563eb]/40"
            >
              {/* Main Action Segment */}
              <button
                type="button"
                onClick={() => handleOpen(mainServiceTarget)}
                disabled={loading || cooldown}
                title={mainServiceInfo.label}
                className="inline-flex items-center gap-2 px-3.5 h-full text-sm font-semibold text-white rounded-l-xl focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition select-none"
              >
                {activeService === mainServiceTarget ? (
                  <Loader2 className="w-4 h-4 animate-spin flex-none" />
                ) : (
                  <MainServiceIcon className="w-4 h-4 flex-none" />
                )}
                <span className="whitespace-nowrap">{mainServiceInfo.label}</span>
              </button>

              {/* Thin White/30 Divider */}
              <div className="w-px bg-white/30 my-2 self-stretch" aria-hidden="true" />

              {/* Chevron Segment for Popover Menu */}
              <button
                ref={chevronButtonRef}
                type="button"
                onClick={() => {
                  setMenuOpen(!menuOpen);
                  setFocusedIndex(0);
                }}
                disabled={loading || cooldown}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="More mail services"
                title="More mail services"
                className="px-2.5 h-full flex items-center justify-center rounded-r-xl hover:bg-white/10 active:bg-white/20 focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition"
              >
                <ChevronDown className={`w-4 h-4 transition-transform duration-150 ${menuOpen ? 'rotate-180' : ''}`} />
              </button>

              {/* Chevron Menu Popover (Opens upward) */}
              {menuOpen && (
                <div
                  ref={menuRef}
                  role="menu"
                  aria-label="Open draft in"
                  onKeyDown={handleMenuKeyDown}
                  className="absolute bottom-full mb-1.5 right-0 w-64 rounded-xl bg-white dark:bg-neutral-900 border border-[#e5e7eb] dark:border-neutral-700 shadow-md p-1.5 z-50 text-xs animate-in fade-in zoom-in-95 duration-100"
                >
                  <div className="px-2.5 py-1 text-[11px] font-semibold text-gray-400 dark:text-neutral-500 uppercase tracking-wider">
                    Open draft in
                  </div>

                  <div className="space-y-0.5">
                    {menuServices.map((svc, idx) => {
                      const Icon = svc.icon;
                      const isDefaultTarget = makeDefault && lastMailTarget === svc.id;
                      const isFocused = focusedIndex === idx;

                      return (
                        <button
                          key={svc.id}
                          role="menuitem"
                          type="button"
                          tabIndex={isFocused ? 0 : -1}
                          onClick={() => handleSelectService(svc.id)}
                          className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left transition cursor-pointer group ${
                            isFocused ? 'bg-gray-100 dark:bg-neutral-800' : 'hover:bg-gray-50 dark:hover:bg-neutral-800'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Icon className="w-4 h-4 text-[#6b7280] group-hover:text-gray-800 dark:group-hover:text-neutral-200 transition-colors flex-none" />
                            <div className="min-w-0">
                              <div className="font-semibold text-xs text-gray-800 dark:text-neutral-100 truncate">
                                {svc.title}
                              </div>
                              <div className="text-[10.5px] text-gray-400 dark:text-neutral-500 truncate">
                                {svc.hint}
                              </div>
                            </div>
                          </div>
                          {isDefaultTarget && (
                            <Check className="w-3.5 h-3.5 text-[#2563eb] flex-none ml-2" />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Checkbox: Make this my default */}
                  <div className="pt-2 mt-1.5 border-t border-gray-100 dark:border-neutral-800 px-2 pb-1">
                    <label className="flex items-center gap-2 cursor-pointer text-[11px] text-gray-600 dark:text-neutral-400 select-none">
                      <input
                        type="checkbox"
                        checked={makeDefault}
                        onChange={(e) => {
                          const val = e.target.checked;
                          setMakeDefault(val);
                          try {
                            localStorage.setItem('minomeet_mail_target_as_default', String(val));
                          } catch {}
                        }}
                        className="rounded border-gray-300 text-blue-600 focus:ring-blue-500 w-3.5 h-3.5 cursor-pointer"
                      />
                      <span>
                        {makeDefault && lastMailTarget !== 'mailto'
                          ? `Use ${getServiceInfo(lastMailTarget).title} as the main button`
                          : 'Make this my default'}
                      </span>
                    </label>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Small Muted Inline Status Line under footer */}
        {statusMessage && (
          <div
            className={`px-4 sm:px-6 py-2 text-xs border-t flex items-center justify-between gap-3 ${
              statusMessage.type === 'error'
                ? 'bg-rose-50/80 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/40 text-rose-800 dark:text-rose-300'
                : 'bg-[#f8fafc] dark:bg-neutral-900 border-gray-100 dark:border-neutral-800 text-gray-500 dark:text-neutral-400'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {statusMessage.type === 'error' ? (
                <AlertCircle className="w-3.5 h-3.5 text-rose-500 flex-none" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 flex-none" />
              )}
              <span className="truncate">{statusMessage.text}</span>
            </div>
            {statusMessage.type === 'error' && (
              <button
                type="button"
                onClick={handleCopy}
                className="px-2.5 py-1 bg-white dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 hover:bg-gray-50 text-xs font-semibold text-gray-700 dark:text-neutral-200 rounded-lg shadow-2xs flex items-center gap-1 flex-none cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                <span>Copy Email</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
