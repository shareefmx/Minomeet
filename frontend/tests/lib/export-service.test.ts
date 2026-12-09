// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { afterEach, describe, expect, mock, test } from 'bun:test';

const core = await import('@tauri-apps/api/core');
const invoke = mock(async () => '/native/Downloads/exported.file');
mock.module('@tauri-apps/api/core', () => ({ ...core, invoke }));

const renderer = await import('../../src/utils/momDocumentRenderer');
const printMomDocument = mock();
mock.module('../../src/utils/momDocumentRenderer', () => ({ ...renderer, printMomDocument }));

const pdfBuilder = await import('../../src/utils/momPdfBuilder');
const buildMomPdfDocument = mock(async () => ({
  doc: { output: () => new Uint8Array([37, 80, 68, 70]).buffer },
  filename: 'Roadmap_MOM_2026-12-09.pdf',
  hasUnsupportedUnicode: true,
  detectedScripts: ['Tamil'],
}));
mock.module('../../src/utils/momPdfBuilder', () => ({ ...pdfBuilder, buildMomPdfDocument }));

const { exportService } = await import('../../src/services/export');
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const originalCreateObjectUrl = URL.createObjectURL;
const originalRevokeObjectUrl = URL.revokeObjectURL;

function installWindow(tauri: boolean) {
  const value: Record<string, unknown> = {};
  if (tauri) value.__TAURI_INTERNALS__ = {};
  Object.defineProperty(globalThis, 'window', { configurable: true, value });
}

function meeting(title = 'Roadmap / Q4?') {
  return {
    id: 'meeting-1',
    title,
    createdAt: '2026-12-09T10:00:00Z',
    updatedAt: '2026-12-09T11:00:00Z',
    duration: '01:00',
    transcript: [],
  };
}

afterEach(() => {
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
  else Reflect.deleteProperty(globalThis, 'window');
  if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
  else Reflect.deleteProperty(globalThis, 'document');
  if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
  else Reflect.deleteProperty(globalThis, 'navigator');
  URL.createObjectURL = originalCreateObjectUrl;
  URL.revokeObjectURL = originalRevokeObjectUrl;
  invoke.mockReset();
  printMomDocument.mockReset();
  buildMomPdfDocument.mockReset();
  buildMomPdfDocument.mockImplementation(async () => ({
    doc: { output: () => new Uint8Array([37, 80, 68, 70]).buffer },
    filename: 'Roadmap_MOM_2026-12-09.pdf',
    hasUnsupportedUnicode: true,
    detectedScripts: ['Tamil'],
  }));
});

describe('exportService', () => {
  test('saves text natively and falls back to browser download on native failure', async () => {
    installWindow(true);
    invoke.mockResolvedValueOnce('/native/Downloads/notes.md');
    expect(await exportService.saveToDownloads('notes.md', '# Notes', 'text/markdown'))
      .toBe('/native/Downloads/notes.md');
    expect(invoke).toHaveBeenCalledWith('save_file_to_downloads', {
      filename: 'notes.md', content: '# Notes', bytes: null,
    });

    installWindow(false);
    const download = mock();
    const originalDownload = exportService.downloadFile;
    exportService.downloadFile = download;
    try {
      expect(await exportService.saveToDownloads('notes.md', '# Notes', 'text/markdown'))
        .toBe('~/Downloads/notes.md');
      expect(download).toHaveBeenCalledWith('# Notes', 'notes.md', 'text/markdown');
    } finally {
      exportService.downloadFile = originalDownload;
    }

    installWindow(true);
    invoke.mockRejectedValueOnce(new Error('native save failed'));
    const warn = mock();
    const originalWarn = console.warn;
    console.warn = warn;
    exportService.downloadFile = download;
    try {
      expect(await exportService.saveToDownloads('fallback.txt', 'body')).toBe('~/Downloads/fallback.txt');
      expect(download).toHaveBeenCalledWith('body', 'fallback.txt', 'text/plain');
    } finally {
      exportService.downloadFile = originalDownload;
      console.warn = originalWarn;
    }
  });

  test('saves binary bytes natively, rejects native errors, and supports browser fallback', async () => {
    installWindow(true);
    const bytes = new Uint8Array([1, 2, 255]);
    invoke.mockResolvedValueOnce('/native/Downloads/report.pdf');
    expect(await exportService.saveBinaryToDownloads('report.pdf', bytes)).toBe('/native/Downloads/report.pdf');
    expect(invoke).toHaveBeenCalledWith('save_file_to_downloads', {
      filename: 'report.pdf', content: null, bytes: [1, 2, 255],
    });

    invoke.mockRejectedValueOnce(new Error('binary save failed'));
    const originalError = console.error;
    console.error = mock();
    await expect(exportService.saveBinaryToDownloads('report.pdf', bytes)).rejects.toThrow('binary save failed');
    console.error = originalError;

    installWindow(false);
    const download = mock();
    const originalDownload = exportService.downloadBinary;
    exportService.downloadBinary = download;
    try {
      expect(await exportService.saveBinaryToDownloads('report.pdf', bytes)).toBe('~/Downloads/report.pdf');
      expect(download).toHaveBeenCalledWith(bytes, 'report.pdf', 'application/pdf');
    } finally {
      exportService.downloadBinary = originalDownload;
    }
  });

  test('exports word, markdown, PDF, and bilingual formats with safe filenames', async () => {
    installWindow(false);
    const saved: Array<[string, string, string]> = [];
    const originalSaveText = exportService.saveToDownloads;
    const originalSaveBinary = exportService.saveBinaryToDownloads;
    exportService.saveToDownloads = mock(async (filename, content, mimeType) => {
      saved.push([filename, content, mimeType]);
      return `~/Downloads/${filename}`;
    });
    exportService.saveBinaryToDownloads = mock(async (filename, bytes, mimeType) => {
      expect(Array.from(bytes)).toEqual([37, 80, 68, 70]);
      return `~/Downloads/${filename}`;
    });
    try {
      const docPath = await exportService.exportToWord(meeting());
      const markdownPath = await exportService.exportToMarkdown(meeting());
      expect(docPath).toContain('_MOM.doc');
      expect(markdownPath).toContain('_MOM.md');
      expect(saved[0][0]).not.toMatch(/[/:?]/);
      expect(saved[0][2]).toBe('application/msword');
      expect(saved[1][2]).toBe('text/markdown');

      const pdf = await exportService.exportToPDF(meeting());
      expect(pdf).toEqual({
        savedPath: '~/Downloads/Roadmap_MOM_2026-12-09.pdf',
        hasUnsupportedUnicode: true,
        detectedScripts: ['Tamil'],
        filename: 'Roadmap_MOM_2026-12-09.pdf',
      });
      expect(buildMomPdfDocument).toHaveBeenCalledTimes(1);

      const segments = [
        {
          segmentId: 'later', sessionId: 's', streamId: 'mic', direction: 'outgoing', sequenceNumber: 2,
          revision: 0, configuredSourceLanguage: 'en', targetLanguage: 'es', originalText: ' Hello ',
          translatedText: ' Hola ', startTimeMs: 65000, endTimeMs: 67000, translationStatus: 'completed', isFinal: true,
        },
        {
          segmentId: 'earlier', sessionId: 's', streamId: 'mic', direction: 'incoming', sequenceNumber: 1,
          revision: 0, configuredSourceLanguage: 'es', detectedLanguage: 'es', targetLanguage: 'en',
          originalText: 'Buenos días', translatedText: '', startTimeMs: 1000, endTimeMs: 500, translationStatus: 'pending', isFinal: true,
        },
      ] as const;
      const bilingual = exportService.toBilingualMarkdown('Sync', [...segments]);
      expect(bilingual.indexOf('Participant (ES → EN)')).toBeLessThan(bilingual.indexOf('You (EN → ES)'));
      expect(exportService.toBilingualSrt([...segments], 'translated')).toContain('Hola');
      expect(exportService.toBilingualVtt([...segments], 'original')).toContain('Buenos días');
      await exportService.exportBilingualMarkdown('Sync', [...segments]);
      await exportService.exportBilingualSrt('Sync', [...segments], 'both');
      await exportService.exportBilingualVtt('Sync', [...segments], 'translated');
      expect(saved.slice(2).map(([name]) => name)).toEqual([
        'Sync_Bilingual_Transcript.md',
        'Sync_Bilingual_Subtitles.srt',
        'Sync_Bilingual_Subtitles.vtt',
      ]);
    } finally {
      exportService.saveToDownloads = originalSaveText;
      exportService.saveBinaryToDownloads = originalSaveBinary;
    }
  });

  test('prints meeting documents and provides printable HTML', () => {
    const value = meeting('Print test');
    exportService.printMeeting(value as any);
    expect(printMomDocument).toHaveBeenCalledTimes(1);
    expect(printMomDocument.mock.calls[0][1]).toBe(value);
    expect(exportService.getPrintableHtml(value as any)).toContain('Print test');
  });

  test('download helpers clean up object URLs and clipboard fallback reports copy status', async () => {
    const clicked: Array<{ href: string; download: string; click: ReturnType<typeof mock> }> = [];
    const removed: unknown[] = [];
    const documentStub = {
      createElement(tag: string) {
        if (tag === 'textarea') return { value: '', select: mock() };
        const anchor = { href: '', download: '', click: mock() };
        clicked.push(anchor);
        return anchor;
      },
      body: {
        appendChild(element: unknown) { return element; },
        removeChild(element: unknown) { removed.push(element); return element; },
      },
      execCommand: () => true,
    };
    Object.defineProperty(globalThis, 'document', { configurable: true, value: documentStub });
    const created = mock(() => 'blob:test');
    const revoked = mock();
    URL.createObjectURL = created as unknown as typeof URL.createObjectURL;
    URL.revokeObjectURL = revoked as unknown as typeof URL.revokeObjectURL;

    exportService.downloadFile('body', 'notes.txt', 'text/plain');
    exportService.downloadBinary(new Uint8Array([1]), 'file.pdf', 'application/pdf');
    expect(clicked.map(({ download }) => download)).toEqual(['notes.txt', 'file.pdf']);
    expect(clicked.every(({ click }) => click.mock.calls.length === 1)).toBe(true);
    expect(removed).toHaveLength(2);
    expect(created).toHaveBeenCalledTimes(2);
    expect(revoked).toHaveBeenCalledWith('blob:test');

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { clipboard: { writeText: async () => undefined } },
    });
    expect(await exportService.copyToClipboard('copied')).toBe(true);
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { clipboard: { writeText: async () => { throw new Error('unavailable'); } } },
    });
    expect(await exportService.copyToClipboard('fallback')).toBe(true);
  });
});
