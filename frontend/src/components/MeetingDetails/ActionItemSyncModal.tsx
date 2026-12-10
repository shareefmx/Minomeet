'use client';
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { getErrorMessage, isAbortError } from '@/utils/errors';
import React, { useState, useEffect } from 'react';
import packageJson from '../../../package.json';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import {
  CheckSquare,
  Send,
  Copy,
  Plus,
  Trash2,
  ExternalLink,
  Loader2,
  CheckCircle2,
  Share2,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';

export interface ActionItem {
  id: string;
  text: string;
  assignee: string;
  priority: 'low' | 'medium' | 'high';
  completed: boolean;
}

interface ActionItemSyncModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  meetingId: string;
  meetingTitle: string;
  summaryText?: string;
  onUpdateActionItems?: (items: ActionItem[]) => void;
}

const STORAGE_WEBHOOK_KEY = 'minomeet_action_items_webhook_url';
const STORAGE_ITEMS_KEY_PREFIX = 'minomeet_actions_';

export function ActionItemSyncModal({
  open,
  onOpenChange,
  meetingId,
  meetingTitle,
  summaryText = '',
}: ActionItemSyncModalProps) {
  const [items, setItems] = useState<ActionItem[]>([]);
  const [webhookUrl, setWebhookUrl] = useState<string>('');
  const [isSending, setIsSending] = useState(false);
  const [newItemText, setNewItemText] = useState('');
  const [newItemAssignee, setNewItemAssignee] = useState('');

  // Load saved webhook URL
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(STORAGE_WEBHOOK_KEY);
      if (saved) setWebhookUrl(saved);
    }
  }, []);

  // Parse action items from summary text or load stored ones
  useEffect(() => {
    if (!open) return;

    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem(`${STORAGE_ITEMS_KEY_PREFIX}${meetingId}`);
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setItems(parsed);
            return;
          }
        } catch (e) {
          console.error('Failed to parse cached action items', e);
        }
      }
    }

    // Auto-extract from summaryText
    const extracted: ActionItem[] = [];
    if (summaryText) {
      const lines = summaryText.split('\n');
      let inActionSection = false;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (/action items|next steps|todo|follow-up/i.test(line)) {
          inActionSection = true;
          continue;
        }

        // Match bullet items or checkboxes
        const match = line.match(/^[-*]\s*(?:\[([ xX])\])?\s*(.+)$/);
        if (match && (inActionSection || line.toLowerCase().includes('assign') || line.toLowerCase().includes('will '))) {
          const rawText = match[2].trim();
          // Attempt to extract assignee e.g. "John: review PR" or "Review PR (Assignee: John)"
          let assignee = '';
          let cleanText = rawText;

          const assigneeMatch = rawText.match(/\((?:assignee|owner):\s*([^)]+)\)/i) || rawText.match(/^([A-Z][a-z]+):\s*(.+)$/);
          if (assigneeMatch) {
            assignee = assigneeMatch[1].trim();
            cleanText = rawText.replace(/\((?:assignee|owner):\s*[^)]+\)/i, '').replace(/^([A-Z][a-z]+):\s*/, '').trim();
          }

          extracted.push({
            id: `item_${Date.now()}_${i}`,
            text: cleanText || rawText,
            assignee: assignee || 'Unassigned',
            priority: 'medium',
            completed: match[1] === 'x' || match[1] === 'X',
          });
        }
      }
    }

    if (extracted.length === 0) {
      // Default placeholder if none found
      setItems([
        {
          id: `item_1`,
          text: `Follow up on key decisions discussed in ${meetingTitle}`,
          assignee: 'Team',
          priority: 'high',
          completed: false,
        },
      ]);
    } else {
      setItems(extracted);
    }
  }, [open, meetingId, summaryText, meetingTitle]);

  const saveItems = (updated: ActionItem[]) => {
    setItems(updated);
    if (typeof window !== 'undefined') {
      localStorage.setItem(`${STORAGE_ITEMS_KEY_PREFIX}${meetingId}`, JSON.stringify(updated));
    }
  };

  const handleToggleCompleted = (id: string) => {
    saveItems(
      items.map((it) => (it.id === id ? { ...it, completed: !it.completed } : it))
    );
  };

  const handleRemoveItem = (id: string) => {
    saveItems(items.filter((it) => it.id !== id));
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItemText.trim()) return;

    const newItem: ActionItem = {
      id: `item_${Date.now()}`,
      text: newItemText.trim(),
      assignee: newItemAssignee.trim() || 'Unassigned',
      priority: 'medium',
      completed: false,
    };

    saveItems([...items, newItem]);
    setNewItemText('');
    setNewItemAssignee('');
  };

  const handleCopyMarkdown = () => {
    const md = items
      .map(
        (it) =>
          `- [${it.completed ? 'x' : ' '}] **${it.text}** (Assignee: ${it.assignee}, Priority: ${it.priority.toUpperCase()})`
      )
      .join('\n');

    navigator.clipboard.writeText(`### Action Items for ${meetingTitle}\n\n${md}`);
    toast.success('Action items copied as Markdown task list!');
  };

  const handleCopyJson = () => {
    const payload = {
      meeting_id: meetingId,
      meeting_title: meetingTitle,
      exported_at: new Date().toISOString(),
      action_items: items,
    };
    navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
    toast.success('Action items copied as structured JSON!');
  };

  const handleSendWebhook = async () => {
    if (!webhookUrl.trim()) {
      toast.error('Please enter a valid webhook endpoint URL');
      return;
    }

    try {
      const parsed = new URL(webhookUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        toast.error('Webhook URL must use HTTP or HTTPS');
        return;
      }
      const host = parsed.hostname.toLowerCase();
      if (host === '169.254.169.254' || host.startsWith('169.254.') || host === 'metadata.google.internal' || host === '0.0.0.0') {
        toast.error('Cloud metadata or unspecified hosts are not permitted for webhooks.');
        return;
      }
      if (parsed.protocol === 'http:' && host !== 'localhost' && host !== '127.0.0.1') {
        toast.error('HTTP is only permitted for localhost development. Please use HTTPS for remote endpoints.');
        return;
      }
    } catch {
      toast.error('Invalid URL format. Please enter an HTTP/HTTPS endpoint');
      return;
    }

    setIsSending(true);
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_WEBHOOK_KEY, webhookUrl);
    }

    try {
      const payload = {
        source: 'Minomeet AI Desktop',
        version: packageJson.version,
        event: 'meeting.action_items_exported',
        meeting_id: meetingId,
        meeting_title: meetingTitle,
        timestamp: new Date().toISOString(),
        total_items: items.length,
        completed_items: items.filter((i) => i.completed).length,
        action_items: items,
      };

      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      toast.success('Action items dispatched to webhook successfully!');
    } catch (err: unknown) {
      console.error('Webhook dispatch error', err);
      toast.error(`Webhook dispatch failed: ${getErrorMessage(err) || 'Unknown network error'}`);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-6 overflow-hidden">
        <DialogHeader className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-900/30 text-blue-600">
              <CheckSquare className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold text-gray-900 dark:text-white">
                Action Items & Integrations
              </DialogTitle>
              <DialogDescription className="text-xs text-gray-500">
                Track decisions, assign owners, and dispatch to Slack, Notion, or custom Webhooks.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Task List */}
        <div className="flex-1 overflow-y-auto space-y-2 py-3 pr-1">
          {items.map((item) => (
            <div
              key={item.id}
              className={`flex items-center justify-between p-2.5 rounded-lg border transition-all ${
                item.completed
                  ? 'bg-gray-50/80 dark:bg-slate-900/40 border-gray-200 dark:border-slate-800 opacity-60'
                  : 'bg-white dark:bg-slate-800 border-gray-200 dark:border-slate-700 shadow-sm'
              }`}
            >
              <div className="flex items-center gap-3 flex-1 min-w-0 pr-2">
                <Checkbox
                  checked={item.completed}
                  onCheckedChange={() => handleToggleCompleted(item.id)}
                  id={`cb_${item.id}`}
                  className="data-[state=checked]:bg-blue-600 data-[state=checked]:border-blue-600"
                />
                <div className="flex-1 min-w-0">
                  <label
                    htmlFor={`cb_${item.id}`}
                    className={`text-xs font-medium cursor-pointer block truncate ${
                      item.completed
                        ? 'line-through text-gray-400 dark:text-gray-500'
                        : 'text-gray-800 dark:text-gray-200'
                    }`}
                  >
                    {item.text}
                  </label>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-[10px] text-gray-500 dark:text-gray-400 bg-gray-100 dark:bg-slate-700/60 px-1.5 py-0.5 rounded">
                      👤 {item.assignee}
                    </span>
                    <span
                      className={`text-[9px] font-semibold uppercase px-1.5 py-0.5 rounded ${
                        item.priority === 'high'
                          ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400'
                          : 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400'
                      }`}
                    >
                      {item.priority}
                    </span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleRemoveItem(item.id)}
                className="text-gray-400 hover:text-rose-500 p-1 rounded transition-colors"
                title="Delete item"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}

          {/* Quick Add Row */}
          <form onSubmit={handleAddItem} className="flex gap-2 pt-2">
            <Input
              value={newItemText}
              onChange={(e) => setNewItemText(e.target.value)}
              placeholder="New action item or task..."
              className="text-xs h-8 flex-1"
            />
            <Input
              value={newItemAssignee}
              onChange={(e) => setNewItemAssignee(e.target.value)}
              placeholder="Assignee (e.g. Alex)"
              className="text-xs h-8 w-28"
            />
            <Button type="submit" size="sm" variant="outline" className="h-8 px-2.5">
              <Plus className="w-3.5 h-3.5" />
            </Button>
          </form>
        </div>

        {/* Webhook Dispatch Section */}
        <div className="pt-3 border-t border-gray-200 dark:border-slate-800 space-y-2">
          <Label className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center justify-between">
            <span>Webhook Endpoint (Slack, Zapier, Make, n8n)</span>
            <span className="text-[10px] text-blue-600 font-normal">HTTP POST JSON</span>
          </Label>
          <div className="flex gap-2">
            <Input
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://hooks.slack.com/services/... or https://hook.eu1.make.com/..."
              className="text-xs h-8 flex-1"
            />
            <Button
              onClick={handleSendWebhook}
              disabled={isSending || !webhookUrl}
              size="sm"
              className="h-8 bg-blue-600 hover:bg-blue-700 text-white text-xs px-3"
            >
              {isSending ? (
                <>
                  <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                  Sending...
                </>
              ) : (
                <>
                  <Send className="w-3 h-3 mr-1" />
                  Dispatch
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Footer Actions */}
        <DialogFooter className="pt-3 border-t border-gray-200 dark:border-slate-800 flex items-center justify-between sm:justify-between w-full">
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopyMarkdown}
              className="text-xs h-8"
            >
              <Copy className="w-3 h-3 mr-1.5" />
              Copy Markdown
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopyJson}
              className="text-xs h-8"
            >
              <Share2 className="w-3 h-3 mr-1.5" />
              Copy JSON
            </Button>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onOpenChange(false)}
            className="text-xs h-8"
          >
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
