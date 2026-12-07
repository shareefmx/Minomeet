// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import { readFileSync } from 'fs';
import { resolve } from 'path';

describe('NotesScreen Right Toolbar: Redesigned 2-Row 4x2 Header Suite', () => {
  const desktopRoot = resolve(__dirname, '../../');
  const notesPath = resolve(desktopRoot, 'src/components/screens/NotesScreen.tsx');
  const notesCode = readFileSync(notesPath, 'utf8');

  it('STAGE 1: First row contains Regenerate, Template, Model, Language in exact order', () => {
    const genIdx = notesCode.indexOf('{/* 1. Generate MOM / Regenerate Button */}');
    const tplIdx = notesCode.indexOf('{/* 2. MOM Template Selector */}');
    const mdlIdx = notesCode.indexOf('{/* 3. Models Button & Compact Popover */}');
    const lngIdx = notesCode.indexOf('{/* 4. Language Selector */}');

    expect(genIdx).toBeGreaterThan(0);
    expect(tplIdx).toBeGreaterThan(genIdx);
    expect(mdlIdx).toBeGreaterThan(tplIdx);
    expect(lngIdx).toBeGreaterThan(mdlIdx);
  });

  it('STAGE 1: Second row contains Email Draft, Export, Save Document, More Actions in exact order', () => {
    const emlIdx = notesCode.indexOf('{/* 5. Email Draft Button */}');
    const expIdx = notesCode.indexOf('{/* 6. Export Dropdown */}');
    const savIdx = notesCode.indexOf('{/* 7. Save Document Button */}');
    const morIdx = notesCode.indexOf('{/* 8. More Actions Dropdown */}');

    expect(emlIdx).toBeGreaterThan(0);
    expect(expIdx).toBeGreaterThan(emlIdx);
    expect(savIdx).toBeGreaterThan(expIdx);
    expect(morIdx).toBeGreaterThan(savIdx);
  });

  it('STAGE 2: More Actions dropdown includes ONLY Rename, Copy MOM, and Delete', () => {
    const moreMenuStartIndex = notesCode.indexOf('{/* 8. More Actions Dropdown */}');
    const moreMenuBlock = notesCode.slice(moreMenuStartIndex);

    // Rename Meeting
    expect(moreMenuBlock).toContain('Rename Meeting');
    expect(moreMenuBlock).toContain('openRenameModal(activeMeeting)');

    // Copy Full MOM
    expect(moreMenuBlock).toContain('Copy Full MOM');
    expect(moreMenuBlock).toContain('handleCopyMOM()');

    // Delete Meeting
    expect(moreMenuBlock).toContain('Delete Meeting');
    expect(moreMenuBlock).toContain('openDeleteModal(activeMeeting)');

    // Email Draft and Export must NOT be inside More Actions dropdown
    expect(moreMenuBlock).not.toContain('openModal(\'email\')');
    expect(moreMenuBlock).not.toContain('exportService.exportToMarkdown');
  });

  it('STAGE 3: Export dropdown lists all formats with correct handlers', () => {
    // 1. Markdown (.md)
    expect(notesCode).toContain('Markdown (.md)');
    expect(notesCode).toContain('exportService.exportToMarkdown(activeMeeting)');

    // 2. Word Document (.doc)
    expect(notesCode).toContain('Word Document (.doc)');
    expect(notesCode).toContain('exportService.exportToWord(activeMeeting)');

    // 3. Vector PDF (.pdf)
    expect(notesCode).toContain('PDF Document (.pdf)');
    expect(notesCode).toContain('exportService.exportToPDF(activeMeeting)');

    // 4. Print Document
    expect(notesCode).toContain('Print Document');
    expect(notesCode).toContain('exportService.printMeeting(activeMeeting)');
  });

  it('STAGE 4: Keyboard accessibility and Escape dismissal for menus and popovers', () => {
    expect(notesCode).toContain("e.key === 'Escape'");
    expect(notesCode).toContain('setTemplateMenuOpen(false)');
    expect(notesCode).toContain('setModelsPopoverOpen(false)');
    expect(notesCode).toContain('setLangMenuOpen(false)');
    expect(notesCode).toContain('setExportMenuOpen(false)');
    expect(notesCode).toContain('setOptionsMenuOpen(false)');
    expect(notesCode).toContain('role="menuitem"');
  });

  it('STAGE 5: Grid layout maintains 4 columns per row for equal widths', () => {
    expect(notesCode).toContain('grid grid-cols-4 gap-2 w-full');
  });
});
