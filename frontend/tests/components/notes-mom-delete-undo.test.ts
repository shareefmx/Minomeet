// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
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
  deleteCustomSectionItem
} from '../../src/utils/momEditHelpers';
import { BUILT_IN_TEMPLATES } from '../../src/utils/momTemplates';
import { renderMomDocumentHtml, renderMomDocumentMarkdown } from '../../src/utils/momDocumentRenderer';
import { Meeting, MOMSummary } from '../../src/types/meeting';

function makeSummary(): MOMSummary {
  return {
    title: 'Weekly Review',
    date: '2026-11-26',
    attendees: ['Alice', 'Bob'],
    summary:
      'First sentence one. Second sentence two.\n\nSecond paragraph content stays here.',
    keyDecisions: ['D-01: Approve release', 'D-02: Freeze schema'],
    actionItems: [
      { id: '1', owner: 'Alice', task: 'Ship release', due: 'Friday', notes: '', completed: false },
      { id: '2', owner: 'Bob', task: 'Monitor alerts', due: 'Saturday', notes: '', completed: false }
    ],
    discussionHighlights: ['Highlight A', 'Highlight B'],
    nextSteps: ['Next step 1', 'Next step 2'],
    template: 'Standard Meeting Notes & MOM',
    templateId: 'std-mom',
    sectionsData: {
      'exec-summary': 'First sentence one. Second sentence two.\n\nSecond paragraph content stays here.',
      'key-decisions': ['D-01: Approve release', 'D-02: Freeze schema'],
      'Risk Register': ['Risk 1', 'Risk 2']
    },
    language: 'English',
    modelUsed: 'Gemini • gemini-2.5-flash',
    generatedAt: '2026-11-26T10:00:00Z'
  };
}

describe('momEditHelpers & export omission', () => {
  it('deletes single sentence without removing sibling sentences or paragraphs', () => {
    const sum = makeSummary();
    const paras = splitParagraphs(sum.summary);
    expect(paras.length).toBe(2);
    expect(splitSentences(paras[0]).length).toBe(2);

    const updated = deleteSummarySentence(sum, 0, 0);
    expect(updated.summary).toBe('Second sentence two.\n\nSecond paragraph content stays here.');
    expect(updated.summary).not.toContain('First sentence one.');
  });

  it('deletes paragraph, decision, action item, highlight, next step, and custom section item', () => {
    let sum = makeSummary();
    sum = deleteSummaryParagraph(sum, 1);
    expect(sum.summary).toBe('First sentence one. Second sentence two.');

    sum = deleteDecisionAt(sum, 0);
    expect(sum.keyDecisions).toEqual(['D-02: Freeze schema']);

    sum = deleteActionItemAt(sum, 0);
    expect(sum.actionItems.length).toBe(1);
    expect(sum.actionItems[0].owner).toBe('Bob');

    sum = deleteHighlightAt(sum, 1);
    expect(sum.discussionHighlights).toEqual(['Highlight A']);

    sum = deleteNextStepAt(sum, 0);
    expect(sum.nextSteps).toEqual(['Next step 2']);

    sum = deleteCustomSectionItem(sum, 'Risk Register', 0);
    expect(sum.sectionsData?.['Risk Register']).toEqual(['Risk 2']);
  });

  it('omits deleted empty sections from exported Markdown and HTML (zero "No notes recorded" noise)', () => {
    let sum = makeSummary();
    sum = deleteSection(sum, 'decisions');
    sum = deleteSection(sum, 'nextSteps');

    const meeting: Meeting = {
      id: 'm-export-omit',
      title: 'Weekly Review',
      createdAt: '2026-11-26T10:00:00Z',
      updatedAt: '2026-11-26T10:00:00Z',
      duration: '10:00',
      transcript: [{ id: 't1', time: '00:01', speaker: 'Alice', text: 'Reviewed status.' }],
      summary: sum,
      summaryStatus: 'completed'
    };

    const tmpl = BUILT_IN_TEMPLATES[0];
    const md = renderMomDocumentMarkdown(tmpl, meeting);
    const html = renderMomDocumentHtml(tmpl, meeting);

    expect(md).not.toContain('### Key Decisions');
    expect(md).not.toContain('### Next Steps');
    expect(md).not.toContain('No notes recorded');
    expect(html).not.toContain('Key Decisions');
    expect(html).not.toContain('Next Steps');
    expect(html).not.toContain('No notes recorded');
  });
});
