// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { MOMSummary } from '../types/meeting';

export function splitParagraphs(text: string): string[] {
  if (!text || !text.trim()) return [];
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export function splitSentences(paragraph: string): string[] {
  const clean = (paragraph || '').trim();
  if (!clean) return [];
  const parts = clean
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'\(\[])/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [clean];
}

function clearMatchingSectionDataKeys(
  sectionsData: Record<string, unknown> | undefined,
  patterns: string[],
  value: unknown = undefined
): Record<string, unknown> | undefined {
  if (!sectionsData) return undefined;
  const next: Record<string, unknown> = { ...sectionsData };
  for (const k of Object.keys(next)) {
    const kl = k.toLowerCase();
    if (patterns.some((p) => kl.includes(p))) {
      if (value === undefined) {
        delete next[k];
      } else {
        next[k] = value;
      }
    }
  }
  return next;
}

export function deleteSummaryParagraph(summary: MOMSummary, pIdx: number): MOMSummary {
  const paragraphs = splitParagraphs(summary.summary || '');
  const updated = paragraphs.filter((_, i) => i !== pIdx).join('\n\n');
  return {
    ...summary,
    summary: updated,
    sectionsData: clearMatchingSectionDataKeys(
      summary.sectionsData,
      ['exec-summary', 'summary', 'executive'],
      updated || undefined
    )
  };
}

export function deleteSummarySentence(
  summary: MOMSummary,
  pIdx: number,
  sIdx: number
): MOMSummary {
  const paragraphs = splitParagraphs(summary.summary || '');
  if (pIdx < 0 || pIdx >= paragraphs.length) return summary;
  const sentences = splitSentences(paragraphs[pIdx]).filter((_, i) => i !== sIdx);
  if (sentences.length === 0) {
    paragraphs.splice(pIdx, 1);
  } else {
    paragraphs[pIdx] = sentences.join(' ');
  }
  const updated = paragraphs.join('\n\n');
  return {
    ...summary,
    summary: updated,
    sectionsData: clearMatchingSectionDataKeys(
      summary.sectionsData,
      ['exec-summary', 'summary', 'executive'],
      updated || undefined
    )
  };
}

export function deleteDecisionAt(summary: MOMSummary, idx: number): MOMSummary {
  const updated = (summary.keyDecisions || []).filter((_, i) => i !== idx);
  return {
    ...summary,
    keyDecisions: updated,
    sectionsData: clearMatchingSectionDataKeys(
      summary.sectionsData,
      ['decision'],
      updated.length > 0 ? updated : undefined
    )
  };
}

export function deleteActionItemAt(summary: MOMSummary, idx: number): MOMSummary {
  const updated = (summary.actionItems || []).filter((_, i) => i !== idx);
  return {
    ...summary,
    actionItems: updated,
    sectionsData: clearMatchingSectionDataKeys(
      summary.sectionsData,
      ['action'],
      updated.length > 0 ? updated : undefined
    )
  };
}

export function deleteHighlightAt(summary: MOMSummary, idx: number): MOMSummary {
  const updated = (summary.discussionHighlights || []).filter((_, i) => i !== idx);
  return {
    ...summary,
    discussionHighlights: updated,
    sectionsData: clearMatchingSectionDataKeys(
      summary.sectionsData,
      ['highlight', 'discussion'],
      updated.length > 0 ? updated : undefined
    )
  };
}

export function deleteNextStepAt(summary: MOMSummary, idx: number): MOMSummary {
  const updated = (summary.nextSteps || []).filter((_, i) => i !== idx);
  return {
    ...summary,
    nextSteps: updated,
    sectionsData: clearMatchingSectionDataKeys(
      summary.sectionsData,
      ['next-step', 'next step'],
      updated.length > 0 ? updated : undefined
    )
  };
}

export type MomDeletableSection =
  | 'summary'
  | 'decisions'
  | 'actions'
  | 'highlights'
  | 'nextSteps'
  | 'custom';

export function deleteSection(
  summary: MOMSummary,
  sectionType: MomDeletableSection,
  customKey?: string
): MOMSummary {
  switch (sectionType) {
    case 'summary':
      return {
        ...summary,
        summary: '',
        sectionsData: clearMatchingSectionDataKeys(summary.sectionsData, [
          'exec-summary',
          'summary',
          'executive'
        ])
      };
    case 'decisions':
      return {
        ...summary,
        keyDecisions: [],
        sectionsData: clearMatchingSectionDataKeys(summary.sectionsData, ['decision'])
      };
    case 'actions':
      return {
        ...summary,
        actionItems: [],
        sectionsData: clearMatchingSectionDataKeys(summary.sectionsData, ['action'])
      };
    case 'highlights':
      return {
        ...summary,
        discussionHighlights: [],
        sectionsData: clearMatchingSectionDataKeys(summary.sectionsData, ['highlight', 'discussion'])
      };
    case 'nextSteps':
      return {
        ...summary,
        nextSteps: [],
        sectionsData: clearMatchingSectionDataKeys(summary.sectionsData, ['next-step', 'next step'])
      };
    case 'custom': {
      if (!customKey || !summary.sectionsData) return summary;
      const next = { ...summary.sectionsData };
      delete next[customKey];
      return { ...summary, sectionsData: next };
    }
  }
}

export function deleteCustomSectionItem(
  summary: MOMSummary,
  customKey: string,
  itemIdx: number
): MOMSummary {
  if (!summary.sectionsData || !(customKey in summary.sectionsData)) return summary;
  const val = summary.sectionsData[customKey];
  const next = { ...summary.sectionsData };
  if (Array.isArray(val)) {
    const filtered = val.filter((_, i) => i !== itemIdx);
    if (filtered.length === 0) delete next[customKey];
    else next[customKey] = filtered;
  } else {
    delete next[customKey];
  }
  return { ...summary, sectionsData: next };
}
