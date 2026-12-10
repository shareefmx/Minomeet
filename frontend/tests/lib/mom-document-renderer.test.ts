// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, expect, test } from 'bun:test';
import type { MOMTemplate } from '../../src/types/meeting';
import {
  renderMomDocumentHtml,
  renderMomDocumentMarkdown,
  printMomDocument,
  resolveDocumentData,
  sanitizeHexColor,
} from '../../src/utils/momDocumentRenderer';

function makeTemplate(sections: MOMTemplate['sections'], extra: Partial<MOMTemplate> = {}): MOMTemplate {
  return {
    id: 'custom-renderer-test',
    name: 'Release Review',
    category: 'Engineering',
    description: 'Test template',
    sections,
    promptInstructions: '',
    accentColor: '#123abc',
    ...extra,
  };
}

describe('meeting minutes document rendering', () => {
  test('resolves meeting summaries and attendees without restoring deleted sections', () => {
    const template = makeTemplate([]);
    const meeting = {
      id: 'meeting-1',
      title: 'Release planning',
      createdAt: '2026-12-01T09:00:00.000Z',
      duration: '30 mins',
      transcript: [],
      summary: {
        date: 'Dec 1, 2026',
        summary: '  Launch scope agreed  ',
        attendees: ['Ari', 'Sam'],
        participants: [{ name: 'Ari' }, { name: 'Sam', role: 'Engineer' }],
        keyDecisions: [],
        actionItems: [{ task: 'Publish notes' }],
        discussionHighlights: ['Reliability'],
        nextSteps: ['Schedule review'],
        sectionsData: {
          'Executive Summary': 'Manually edited summary',
          'Key Decisions': ['Deleted decision'],
          'Action Items': [],
        },
      },
    } as any;

    const resolved = resolveDocumentData(template, meeting);
    expect(resolved.title).toBe('Release planning');
    expect(resolved.date).toBe('Dec 1, 2026');
    expect(resolved.attendees).toEqual([
      { name: 'Ari', role: 'Facilitator', attendance: 'Present' },
      { name: 'Sam', role: 'Engineer', attendance: 'Present' },
    ]);
    expect(resolved.sections['Executive Summary']).toBe('Manually edited summary');
    expect(resolved.sections['Key Decisions']).toBeUndefined();
    expect(resolved.sections['Action Items']).toEqual([{ task: 'Publish notes' }]);
    expect(resolved.sections['Discussion Highlights']).toEqual(['Reliability']);
  });

  test('resolves sample metadata and creates representative generic sections', () => {
    const sample = resolveDocumentData(makeTemplate([]), {
      title: 'Sample notes',
      metadata: { Date: 'Dec 2', Duration: '20 mins', 'Location / Platform': 'Room 4' },
      attendees: [],
      agenda: [],
      sections: {},
    });
    expect(sample).toMatchObject({ title: 'Sample notes', date: 'Dec 2', duration: '20 mins', location: 'Room 4' });

    const generic = resolveDocumentData(makeTemplate([
      { id: 'actions', title: 'Action Items', type: 'table' },
      { id: 'decisions', title: 'Decisions', type: 'bullets' },
      { id: 'agenda', title: 'Agenda', type: 'numbered' },
      { id: 'overview', title: 'Overview', type: 'text' },
    ]));
    expect(generic.sections['Action Items']).toHaveLength(2);
    expect(generic.sections.Decisions).toHaveLength(3);
    expect(generic.sections.Agenda).toHaveLength(3);
    expect(generic.sections.Overview).toContain('discussion covered core requirements');
  });

  test('renders escaped HTML for text, decisions, attendee statuses, and action tables', () => {
    const template = makeTemplate([
      { id: 'summary', title: 'Executive Summary', type: 'text' },
      { id: 'decisions', title: 'Key Decisions', type: 'bullets' },
      { id: 'actions', title: 'Action Items', type: 'table' },
      { id: 'action-matrix', title: 'Action Item Matrix', type: 'table' },
      { id: 'empty', title: 'Deleted Section', type: 'text' },
    ], { accentColor: 'invalid-color' });
    const sample = {
      title: '<Planning & Delivery>',
      metadata: { Date: 'Dec 3', Duration: '45 mins', 'Chair / Facilitator': 'Ari <Lead>' },
      attendees: [
        { name: 'Ari & Sam', role: 'Owner', attendance: 'Present' },
        { name: 'Jo', role: 'Engineer', attendance: 'Remote' },
        { name: 'Lee', role: 'Guest', attendance: 'Absent' },
      ],
      agenda: ['Review <scope> & risks'],
      sections: {
        'Executive Summary': 'First paragraph <safe>\n\nSecond paragraph & safe',
        'Key Decisions': ['Approved <rollout>', '[D-02] Keep rollback ready'],
        'Action Items': [
          { owner: 'Ari', task: 'Ship & verify', due: 'Friday', status: 'Complete' },
          { owner: 'Jo', task: 'Review logs', due: 'Monday', status: 'In progress' },
          { owner: 'Lee', task: 'Share update', due: 'Tuesday', status: false },
        ],
        'Deleted Section': [],
      },
    };

    const body = renderMomDocumentHtml(template, sample, { embedBodyOnly: true });
    expect(body).toContain('&lt;Planning &amp; Delivery&gt;');
    expect(body).toContain('&lt;safe&gt;');
    expect(body).toContain('[D-01]');
    expect(body).toContain('[D-02] Keep rollback ready');
    expect(body).toContain('<b>Ari</b>');
    expect(body).toContain('background: #dcfce7');
    expect(body).toContain('background: #fef9c3');
    expect(body).toContain('Pending');
    expect(body).toContain('background: #e0f2fe');
    expect(body).toContain('background: #fee2e2');
    expect(body).not.toContain('Deleted Section');
    expect(body).toContain('background-color: #2563eb');
    expect(body).toContain('Review &lt;scope&gt; &amp; risks');

    const standalone = renderMomDocumentHtml(template, sample);
    expect(standalone).toContain('<!DOCTYPE html>');
    expect(standalone).toContain('<html lang="en">');
  });

  test('renders Markdown tables, escaped pipes, decisions, and fallback attendees', () => {
    const template = makeTemplate([
      { id: 'decisions', title: 'Key Decisions', type: 'bullets' },
      { id: 'actions', title: 'Action Items', type: 'table' },
      { id: 'action-matrix', title: 'Action Item Matrix', type: 'table' },
      { id: 'summary', title: 'Executive Summary', type: 'text' },
      { id: 'empty', title: 'Empty', type: 'text' },
    ]);
    const markdown = renderMomDocumentMarkdown(template, {
      title: 'Sprint review',
      attendees: [],
      agenda: ['Confirm release'],
      sections: {
        'Key Decisions': ['Approve release'],
        'Action Items': [{ owner: 'Ari', task: 'Build | publish', due: 'Friday', status: true }],
        'Executive Summary': 'All teams are ready.',
        Empty: '',
      },
    });
    expect(markdown).toContain('_Participants not identified_');
    expect(markdown).toContain('1. Confirm release');
    expect(markdown).toContain('[D-01]** Approve release');
    expect(markdown).toContain('Build \\| publish');
    expect(markdown).toContain('Completed');
    expect(markdown).toContain('### Executive Summary');
    expect(markdown).not.toContain('### Empty');
    expect(markdown).toContain('Generated by Minomeet AI');
  });

  test('accepts supported hex colors and falls back for malformed values', () => {
    expect(sanitizeHexColor(' #ABC ')).toBe('#ABC');
    expect(sanitizeHexColor('#1234')).toBe('#1234');
    expect(sanitizeHexColor('#12345678')).toBe('#12345678');
    expect(sanitizeHexColor('rgb(0, 0, 0)')).toBe('#2563eb');
    expect(sanitizeHexColor(null)).toBe('#2563eb');
  });

  test('prints through a hidden iframe, removes an old frame, and cleans up after printing', () => {
    const names = ['window', 'document', 'setTimeout'] as const;
    const originals = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
    const queued: Array<{ callback: () => void; delay: number | undefined }> = [];
    const removed: unknown[] = [];
    const written: string[] = [];
    const oldFrame = { parentNode: { removeChild: (child: unknown) => removed.push(child) } };
    const frame: any = {
      style: {},
      contentDocument: {
        open: () => {},
        write: (html: string) => written.push(html),
        close: () => {},
      },
      contentWindow: { focus: () => {}, print: () => {} },
      parentNode: null,
    };
    const body = {
      appendChild: (node: any) => { node.parentNode = body; },
      removeChild: (node: any) => { removed.push(node); node.parentNode = null; },
    };
    const windowMock = { print: () => {} };
    const documentMock = {
      getElementById: () => oldFrame,
      createElement: () => frame,
      body,
    };

    try {
      Object.defineProperty(globalThis, 'window', { configurable: true, value: windowMock });
      Object.defineProperty(globalThis, 'document', { configurable: true, value: documentMock });
      Object.defineProperty(globalThis, 'setTimeout', {
        configurable: true,
        value: (callback: () => void, delay?: number) => { queued.push({ callback, delay }); return 1; },
      });

      printMomDocument(makeTemplate([]), { title: 'Printable minutes', sections: {} });
      expect(removed).toEqual([oldFrame]);
      expect(written[0]).toContain('Printable minutes');
      expect(queued[0].delay).toBe(350);

      queued[0].callback();
      expect(queued[1].delay).toBe(4000);
      queued[1].callback();
      expect(removed).toContain(frame);
      expect(frame.parentNode).toBeNull();
    } finally {
      for (const [name, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    }
  });

  test('falls back to window print when the iframe document is absent or printing fails', () => {
    const names = ['window', 'document', 'setTimeout'] as const;
    const originals = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
    let printCount = 0;
    const noDocumentFrame = { style: {}, contentDocument: null, contentWindow: { document: null } };
    const body: any = {
      appendChild: (node: any) => { node.parentNode = body; },
      removeChild: () => { throw new Error('frame cleanup denied'); },
    };
    const documentMock: any = {
      getElementById: () => null,
      createElement: () => noDocumentFrame,
      body,
    };

    try {
      Object.defineProperty(globalThis, 'window', { configurable: true, value: { print: () => { printCount += 1; } } });
      Object.defineProperty(globalThis, 'document', { configurable: true, value: documentMock });
      printMomDocument(makeTemplate([]), { title: 'Fallback minutes', sections: {} });
      expect(printCount).toBe(1);

      const queued: Array<() => void> = [];
      const frame: any = {
        style: {},
        contentDocument: { open: () => {}, write: () => {}, close: () => {} },
        contentWindow: { document: {}, focus: () => {}, print: () => { throw new Error('native print unavailable'); } },
      };
      documentMock.createElement = () => frame;
      Object.defineProperty(globalThis, 'setTimeout', {
        configurable: true,
        value: (callback: () => void) => { queued.push(callback); return 1; },
      });
      printMomDocument(makeTemplate([]), { title: 'Printer fallback', sections: {} });
      queued[0]();
      expect(printCount).toBe(2);
      expect(() => queued[1]()).not.toThrow();
    } finally {
      for (const [name, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    }
  });
});
