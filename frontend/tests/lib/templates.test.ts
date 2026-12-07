// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import {
  BUILT_IN_TEMPLATES,
  BUILT_IN_TEMPLATE_IDS,
  isBuiltInTemplateId,
  migrateTemplates,
  normalizeSections,
  resolveActiveTemplate
} from '../../src/utils/momTemplates';
import {
  resolveDocumentData,
  renderMomDocumentHtml,
  renderMomDocumentMarkdown
} from '../../src/utils/momDocumentRenderer';
import { MOMTemplate } from '../../src/types/meeting';

describe('Templates Rebuild - Full Verification Suite', () => {
  describe('Step 1: Exactly 5 Built-in Templates and Stable IDs', () => {
    it('has exactly 5 canonical built-in templates', () => {
      expect(BUILT_IN_TEMPLATES.length).toBe(5);
    });

    it('canonical template IDs match specification', () => {
      const ids = BUILT_IN_TEMPLATES.map(t => t.id);
      expect(ids).toContain('std-mom');
      expect(ids).toContain('exec-board');
      expect(ids).toContain('eng-standup');
      expect(ids).toContain('client-sales');
      expect(ids).toContain('product-design');
    });

    it('isBuiltInTemplateId correctly recognizes built-ins and custom IDs', () => {
      expect(isBuiltInTemplateId('std-mom')).toBe(true);
      expect(isBuiltInTemplateId('exec-board')).toBe(true);
      expect(isBuiltInTemplateId('eng-standup')).toBe(true);
      expect(isBuiltInTemplateId('client-sales')).toBe(true);
      expect(isBuiltInTemplateId('product-design')).toBe(true);
      expect(isBuiltInTemplateId('custom-999')).toBe(false);
      expect(isBuiltInTemplateId('tmpl-123')).toBe(false);
      expect(isBuiltInTemplateId(undefined)).toBe(false);
    });

    it('migrateTemplates deduplicates and removes obsolete presets', () => {
      const dirty: any[] = [
        ...BUILT_IN_TEMPLATES,
        { id: 'template-standard', name: 'Legacy Standard', sections: ['Summary'] },
        { id: 'template-executive', name: 'Legacy Exec', sections: ['Summary'] },
        { id: 'daily_standup', name: 'Old Daily Standup', sections: ['Summary'] },
        { id: 'std-mom', name: 'Duplicate Std MOM', sections: ['Summary'] },
        { id: 'custom-retro', name: 'Sprint Retrospective', category: 'Custom', sections: ['Went Well'] }
      ];

      const cleaned = migrateTemplates(dirty);
      expect(cleaned.filter(t => isBuiltInTemplateId(t.id)).length).toBe(5);
      expect(cleaned.length).toBe(6);
      expect(cleaned[5].id).toBe('custom-retro');
    });

    it('resolveActiveTemplate resolves by ID, by name, or falls back to std-mom', () => {
      const byId = resolveActiveTemplate(BUILT_IN_TEMPLATES, 'eng-standup');
      expect(byId.id).toBe('eng-standup');

      const byName = resolveActiveTemplate(BUILT_IN_TEMPLATES, undefined, 'Executive Board');
      expect(byName.id).toBe('exec-board');

      const fallback = resolveActiveTemplate(BUILT_IN_TEMPLATES, 'invalid-id', 'invalid-name');
      expect(fallback.id).toBe('std-mom');
    });
  });

  describe('Step 2: Section Normalization', () => {
    it('normalizes legacy string sections into structured MOMTemplateSection objects', () => {
      const input = [
        'Executive Summary',
        'Key Decisions Made',
        'Action Items (Owner, Task, Due Date)'
      ];

      const normalized = normalizeSections(input);
      expect(normalized.length).toBe(3);
      expect(normalized[0].name).toBe('Executive Summary');
      expect(normalized[0].type).toBe('text');
      expect(normalized[1].type).toBe('bullets');
      expect(normalized[2].type).toBe('table');
      expect(normalized[2].columns).toContain('Owner');
      expect(normalized[2].columns).toContain('Task');
    });

    it('preserves already structured MOMTemplateSection objects', () => {
      const input = [
        { name: 'Roadmap Alignments', type: 'bullets' as const },
        { name: 'Task Grid', type: 'table' as const, columns: ['Assignee', 'Status'] }
      ];

      const normalized = normalizeSections(input);
      expect(normalized.length).toBe(2);
      expect(normalized[0].type).toBe('bullets');
      expect(normalized[1].columns).toEqual(['Assignee', 'Status']);
    });
  });

  describe('Step 3: A4 Document Renderer and Preview Verification', () => {
    it('resolves document data with canonical sample document fallbacks', () => {
      const tmpl = BUILT_IN_TEMPLATES[0]; // std-mom
      const doc = resolveDocumentData(tmpl);

      expect(doc.title).toContain('Strategic Execution');
      expect(doc.attendees.length).toBeGreaterThan(0);
      expect(doc.agenda.length).toBeGreaterThan(0);
      expect(doc.docId).toContain('MOM-');
    });

    it('renderMomDocumentHtml generates valid A4 document with accent top bar and metadata', () => {
      const tmpl = BUILT_IN_TEMPLATES[1]; // exec-board (#1d4ed8 blue)
      const html = renderMomDocumentHtml(tmpl, undefined, { embedBodyOnly: true });

      expect(html).toContain('mom-sheet');
      expect(html).toContain('MINUTES OF MEETING');
      expect(html).toContain(tmpl.accentColor || '#1d4ed8');
      expect(html).toContain('Attendees &amp; Quorum');
      expect(html).toContain('[D-01]');
      expect(html).toContain('Minutes approved by:');
    });

    it('renderMomDocumentMarkdown generates complete structured markdown', () => {
      const tmpl = BUILT_IN_TEMPLATES[2]; // eng-standup
      const md = renderMomDocumentMarkdown(tmpl);

      expect(md).toContain('Sprint 44 Platform Core');
      expect(md).toContain('MINUTES OF MEETING');
      expect(md).toContain('### Attendees & Quorum');
      expect(md).toContain('### Sprint Tasks & Backlog Assignments');
      expect(md).toContain('| Owner | Task | Due Date | Status |');
      expect(md).toContain('Minutes approved by:');
    });
  });
});
