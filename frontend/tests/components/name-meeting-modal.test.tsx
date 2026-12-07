// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import { validateMeetingTitle } from '../../src/utils/titleValidator';
import { api } from '../../src/services/api';

describe('Name Meeting Modal & AI Suggestion Suite', () => {
  const desktopRoot = resolve(__dirname, '../../');

  it('STAGE 1: Title Validator enforces length, collapses whitespace, and strips control characters', () => {
    // 1. Whitespace collapsing & trimming
    const res1 = validateMeetingTitle('   Sprint   Planning   Sync   ');
    expect(res1.valid).toBe(true);
    expect(res1.title).toBe('Sprint Planning Sync');

    // 2. Control characters stripped
    const res2 = validateMeetingTitle('Weekly\x00\x08 Sync\x1F Meeting');
    expect(res2.valid).toBe(true);
    expect(res2.title).toBe('Weekly Sync Meeting');

    // 3. Rejects empty or whitespace-only
    const res3 = validateMeetingTitle('    \n\t   ');
    expect(res3.valid).toBe(false);
    expect(res3.error).toContain('empty');

    // 4. Caps at 120 characters
    const longString = 'A'.repeat(150);
    const res4 = validateMeetingTitle(longString);
    expect(res4.valid).toBe(false);
    expect(res4.error).toContain('120');
    expect(res4.title.length).toBe(120);

    // 5. Valid standard title
    const res5 = validateMeetingTitle('Q4 Product Roadmap & Architecture Sync');
    expect(res5.valid).toBe(true);
    expect(res5.title).toBe('Q4 Product Roadmap & Architecture Sync');
  });

  it('STAGE 2: api.suggestMeetingTitle analyzes transcript semantics and provides intelligent suggestions', async () => {
    // Sprint / standup topic
    const transcript1 = [
      { id: '1', time: '00:01', speaker: 'Alice', text: 'Good morning everyone, let us begin our daily standup and review the sprint backlog.' },
      { id: '2', time: '00:15', speaker: 'Bob', text: 'I am finishing the PR for task 104 today.' }
    ];
    const suggestion1 = await api.suggestMeetingTitle(transcript1);
    expect(suggestion1.toLowerCase()).toContain('sprint');

    // Architecture / technical review topic
    const transcript2 = [
      { id: '1', time: '00:01', speaker: 'Lead', text: 'We need to discuss our database architecture and backend microservices refactoring.' }
    ];
    const suggestion2 = await api.suggestMeetingTitle(transcript2);
    expect(suggestion2.toLowerCase()).toContain('architecture');

    // Empty fallback
    const suggestion3 = await api.suggestMeetingTitle([], 'Fallback Title');
    expect(suggestion3).toBe('Fallback Title');
  });

  it('STAGE 3: NameMeetingModal component exists and adheres to modal UI standards', () => {
    const modalPath = resolve(desktopRoot, 'src/components/modals/NameMeetingModal.tsx');
    expect(existsSync(modalPath)).toBe(true);
    const content = readFileSync(modalPath, 'utf8');

    // Modal structure & accessibility
    expect(content).toContain('calc(100dvh-2rem)');
    expect(content).toContain('no-scrollbar');
    expect(content).toContain('Name This Meeting');
    expect(content).toContain('Suggest with AI');
    expect(content).toContain('Skip (Use default)');
    expect(content).toContain('validateMeetingTitle');
    expect(content).toContain('handleSuggestWithAi');
    expect(content).toContain('Transcribed &amp; Saved');
  });

  it('STAGE 4: MeetingContext wires NameMeetingModal after recording and before summary generation', () => {
    const contextPath = resolve(desktopRoot, 'src/context/MeetingContext.tsx');
    expect(existsSync(contextPath)).toBe(true);
    const content = readFileSync(contextPath, 'utf8');

    expect(content).toContain('openNameMeetingModal');
    expect(content).toContain('closeNameMeetingModal');
    expect(content).toContain('confirmNameMeeting');
    expect(content).toContain('skipNameMeeting');
    expect(content).toContain('meetingToName');
    expect(content).toContain("openModal('nameMeeting')");
    expect(content).toContain('askToNameMeetings');
  });

  it('STAGE 5: App.tsx mounts NameMeetingModal', () => {
    const appPath = resolve(desktopRoot, 'src/App.tsx');
    expect(existsSync(appPath)).toBe(true);
    const content = readFileSync(appPath, 'utf8');

    expect(content).toContain("import { NameMeetingModal } from './components/modals/NameMeetingModal'");
    expect(content).toContain('<NameMeetingModal />');
  });

  it('STAGE 6: SettingsScreen contains setting toggle for Ask to Name Meetings', () => {
    const settingsPath = resolve(desktopRoot, 'src/components/screens/SettingsScreen.tsx');
    expect(existsSync(settingsPath)).toBe(true);
    const content = readFileSync(settingsPath, 'utf8');

    expect(content).toContain('Ask to Name Meetings after Transcription');
    expect(content).toContain('askToNameMeetings');
  });

  it('STAGE 7: ImportAudioModal connects Open Meeting and complete event directly to the naming step', () => {
    const importModalPath = resolve(desktopRoot, 'src/components/modals/ImportAudioModal.tsx');
    expect(existsSync(importModalPath)).toBe(true);
    const content = readFileSync(importModalPath, 'utf8');

    expect(content).toContain('openNameMeetingModal');
    expect(content).toContain('askToNameMeetings');
    expect(content).toContain("unlistenComplete = await listen");
  });

  it('STAGE 8: Both Import flow and Live Recording flow trigger naming modal before summary generation', () => {
    const contextPath = resolve(desktopRoot, 'src/context/MeetingContext.tsx');
    const importModalPath = resolve(desktopRoot, 'src/components/modals/ImportAudioModal.tsx');

    const contextContent = readFileSync(contextPath, 'utf8');
    const importContent = readFileSync(importModalPath, 'utf8');

    // Live recording stop flow
    expect(contextContent).toContain('stopRecording');
    expect(contextContent).toContain('openNameMeetingModal');
    expect(contextContent).toContain('askToNameMeetings');

    // Import audio/video flow
    expect(importContent).toContain('import-complete');
    expect(importContent).toContain('openNameMeetingModal');

    // NameMeetingModal has Suggest with AI calling api.suggestMeetingTitle
    const modalPath = resolve(desktopRoot, 'src/components/modals/NameMeetingModal.tsx');
    const modalContent = readFileSync(modalPath, 'utf8');
    expect(modalContent).toContain('handleSuggestWithAi');
    expect(modalContent).toContain('api.suggestMeetingTitle');
  });

  it('STAGE 9: Backend command api_suggest_meeting_title is registered in Tauri and called by api.ts', () => {
    const libPath = resolve(desktopRoot, 'src-tauri/src/lib.rs');
    const commandsPath = resolve(desktopRoot, 'src-tauri/src/summary/commands.rs');
    const apiPath = resolve(desktopRoot, 'src/services/api.ts');

    expect(readFileSync(libPath, 'utf8')).toContain('summary::commands::api_suggest_meeting_title');
    expect(readFileSync(commandsPath, 'utf8')).toContain('pub async fn api_suggest_meeting_title');
    expect(readFileSync(apiPath, 'utf8')).toContain("api_suggest_meeting_title");
  });
});
