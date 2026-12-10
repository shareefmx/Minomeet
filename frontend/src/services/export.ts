// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { Meeting, MOMTemplate } from '../types/meeting';
import { InterpreterTranscriptSegment } from '../types/interpreter';
import { invoke } from '@tauri-apps/api/core';
import { BUILT_IN_TEMPLATES } from '../utils/momTemplates';
import { renderMomDocumentHtml, renderMomDocumentMarkdown, printMomDocument } from '../utils/momDocumentRenderer';
import { buildMomPdfDocument, MomPdfBuildResult } from '../utils/momPdfBuilder';
import {
  segmentsToBilingualMarkdown,
  segmentsToSrt,
  segmentsToVtt,
} from '../utils/bilingualExport';

function isTauri(): boolean {
  return typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
}

function escapeHtml(str: unknown): string {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function sanitizeFilename(title: string): string {
  return (title || 'Meeting_Minutes')
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 80);
}

export const exportService = {
  getMeetingTemplate(meeting: Meeting): MOMTemplate {
    const tmplIdOrName = meeting.summary?.templateId || meeting.summary?.template;
    const found = BUILT_IN_TEMPLATES.find(t => t.id === tmplIdOrName || t.name === tmplIdOrName);
    return found || BUILT_IN_TEMPLATES[0];
  },

  /**
   * Formats meeting minutes into clean, professional Markdown according to template.
   */
  toMarkdown(meeting: Meeting): string {
    const template = this.getMeetingTemplate(meeting);
    return renderMomDocumentMarkdown(template, meeting);
  },

  /**
   * Formats meeting into a complete Microsoft Word (.doc) document
   * using standard Word-compatible MSO HTML formatting.
   */
  toWordDoc(meeting: Meeting): string {
    const template = this.getMeetingTemplate(meeting);
    const bodyHtml = renderMomDocumentHtml(template, meeting, { embedBodyOnly: true, forWord: true });
    return `
      <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
      <head>
        <meta charset='utf-8'>
        <title>${escapeHtml(meeting.title)}</title>
        <!--[if gte mso 9]>
        <xml>
          <w:WordDocument>
            <w:View>Print</w:View>
            <w:Zoom>100</w:Zoom>
            <w:DoNotOptimizeForBrowser/>
          </w:WordDocument>
        </xml>
        <![endif]-->
        <style>
          body { font-family: Calibri, -apple-system, Arial, sans-serif; font-size: 11pt; line-height: 1.6; color: #111827; margin: 30pt; }
        </style>
      </head>
      <body>
        ${bodyHtml}
      </body>
      </html>
    `;
  },

  /**
   * Saves content to the system's default Downloads directory.
   * Returns the final saved file path.
   */
  async saveToDownloads(filename: string, content: string, mimeType: string = 'text/plain'): Promise<string> {
    if (isTauri()) {
      try {
        const savedPath = await invoke<string>('save_file_to_downloads', {
          filename,
          content,
          bytes: null
        });
        return savedPath;
      } catch (err) {
        console.warn('[ExportService] Native save_file_to_downloads warning, falling back to browser download:', err);
      }
    }

    // Browser fallback
    this.downloadFile(content, filename, mimeType);
    return `~/Downloads/${filename}`;
  },

  /**
   * Saves binary data directly to the system Downloads directory in desktop app,
   * or triggers browser download via Blob in web environment.
   */
  async saveBinaryToDownloads(filename: string, bytes: Uint8Array, mimeType: string = 'application/pdf'): Promise<string> {
    if (isTauri()) {
      try {
        const savedPath = await invoke<string>('save_file_to_downloads', {
          filename,
          content: null,
          bytes: Array.from(bytes)
        });
        return savedPath;
      } catch (err) {
        console.error('[ExportService] Native save_file_to_downloads failed for binary:', err);
        throw err;
      }
    }

    // Browser fallback
    this.downloadBinary(bytes, filename, mimeType);
    return `~/Downloads/${filename}`;
  },

  /**
   * Exports meeting as Word Document (.doc) directly to system Downloads folder.
   */
  async exportToWord(meeting: Meeting): Promise<string> {
    const filename = `${sanitizeFilename(meeting.title)}_MOM.doc`;
    const docHtml = this.toWordDoc(meeting);
    return await this.saveToDownloads(filename, docHtml, 'application/msword');
  },

  /**
   * Exports meeting as Markdown (.md) directly to system Downloads folder.
   */
  async exportToMarkdown(meeting: Meeting): Promise<string> {
    const filename = `${sanitizeFilename(meeting.title)}_MOM.md`;
    const md = this.toMarkdown(meeting);
    return await this.saveToDownloads(filename, md, 'text/markdown');
  },

  toBilingualMarkdown(meetingTitle: string, segments: InterpreterTranscriptSegment[]): string {
    return segmentsToBilingualMarkdown(meetingTitle, segments);
  },

  toBilingualSrt(
    segments: InterpreterTranscriptSegment[],
    mode: 'both' | 'original' | 'translated' = 'both'
  ): string {
    return segmentsToSrt(segments, mode);
  },

  toBilingualVtt(
    segments: InterpreterTranscriptSegment[],
    mode: 'both' | 'original' | 'translated' = 'both'
  ): string {
    return segmentsToVtt(segments, mode);
  },

  async exportBilingualMarkdown(
    meetingTitle: string,
    segments: InterpreterTranscriptSegment[]
  ): Promise<string> {
    const filename = `${sanitizeFilename(meetingTitle)}_Bilingual_Transcript.md`;
    return await this.saveToDownloads(
      filename,
      this.toBilingualMarkdown(meetingTitle, segments),
      'text/markdown'
    );
  },

  async exportBilingualSrt(
    meetingTitle: string,
    segments: InterpreterTranscriptSegment[],
    mode: 'both' | 'original' | 'translated' = 'both'
  ): Promise<string> {
    const filename = `${sanitizeFilename(meetingTitle)}_Bilingual_Subtitles.srt`;
    return await this.saveToDownloads(
      filename,
      this.toBilingualSrt(segments, mode),
      'application/x-subrip'
    );
  },

  async exportBilingualVtt(
    meetingTitle: string,
    segments: InterpreterTranscriptSegment[],
    mode: 'both' | 'original' | 'translated' = 'both'
  ): Promise<string> {
    const filename = `${sanitizeFilename(meetingTitle)}_Bilingual_Subtitles.vtt`;
    return await this.saveToDownloads(
      filename,
      this.toBilingualVtt(segments, mode),
      'text/vtt'
    );
  },

  /**
   * Exports meeting as a real vector PDF document (.pdf) directly to system Downloads.
   * Generates pure PDF bytes via jsPDF & autoTable, strictly omitting raw meeting transcripts.
   */
  async exportToPDF(meeting: Meeting): Promise<{ savedPath: string; hasUnsupportedUnicode: boolean; detectedScripts: string[]; filename: string }> {
    const buildResult: MomPdfBuildResult = await buildMomPdfDocument(meeting);
    const pdfArrayBuffer = buildResult.doc.output('arraybuffer');
    const bytes = new Uint8Array(pdfArrayBuffer);

    // Save binary bytes directly to Downloads
    const savedPath = await this.saveBinaryToDownloads(buildResult.filename, bytes, 'application/pdf');

    return {
      savedPath,
      hasUnsupportedUnicode: buildResult.hasUnsupportedUnicode,
      detectedScripts: buildResult.detectedScripts,
      filename: buildResult.filename
    };
  },

  /**
   * Browser file download fallback for text.
   */
  downloadFile(content: string, filename: string, mimeType: string) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  },

  /**
   * Browser file download fallback for binary bytes.
   */
  downloadBinary(bytes: Uint8Array, filename: string, mimeType: string) {
    const copy = Uint8Array.from(bytes);
    const blob = new Blob([copy.buffer as ArrayBuffer], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  },

  /**
   * Copies formatted text to clipboard.
   */
  async copyToClipboard(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      const textArea = document.createElement('textarea');
      textArea.value = text;
      document.body.appendChild(textArea);
      textArea.select();
      const success = document.execCommand('copy');
      document.body.removeChild(textArea);
      return success;
    }
  },

  /**
   * Opens clean printable page for browser print / Save as PDF using an invisible iframe.
   */
  printMeeting(meeting: Meeting) {
    const template = this.getMeetingTemplate(meeting);
    printMomDocument(template, meeting);
  },

  getPrintableHtml(meeting: Meeting): string {
    const template = this.getMeetingTemplate(meeting);
    return renderMomDocumentHtml(template, meeting, { forPrint: true });
  }
};
