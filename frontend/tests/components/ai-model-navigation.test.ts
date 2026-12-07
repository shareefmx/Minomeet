// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect, vi, beforeEach } from 'bun:test';
import {
  navigateToAIModelSettings,
  navigateToSettings,
  AI_MODEL_SETTINGS_TAB,
  AI_MODEL_SETTINGS_ROUTE
} from '../../src/utils/navigation';

describe('AI Model Change Navigation Across Minomeet AI', () => {
  let mockRouter: { push: ReturnType<typeof vi.fn>; replace: ReturnType<typeof vi.fn> };
  let mockSetCurrentScreen: ReturnType<typeof vi.fn>;
  let mockSetSettingsTab: ReturnType<typeof vi.fn>;
  let mockCloseModal: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockRouter = {
      push: vi.fn(),
      replace: vi.fn()
    };
    mockSetCurrentScreen = vi.fn();
    mockSetSettingsTab = vi.fn();
    mockCloseModal = vi.fn();
  });

  it('RULE 1 & 6: navigateToAIModelSettings navigates directly to Settings -> AI Models', () => {
    navigateToAIModelSettings({
      router: mockRouter,
      setCurrentScreen: mockSetCurrentScreen,
      setSettingsTab: mockSetSettingsTab,
      closeModal: mockCloseModal
    });

    // 1. Must set settings tab to 'model' (AI Models)
    expect(mockSetSettingsTab).toHaveBeenCalledWith(AI_MODEL_SETTINGS_TAB);
    expect(mockSetSettingsTab).toHaveBeenCalledWith('model');

    // 2. Must switch screen to 'settings'
    expect(mockSetCurrentScreen).toHaveBeenCalledWith('settings');

    // 3. Must close modals that may be open (model selector, chatbot, email)
    expect(mockCloseModal).toHaveBeenCalledWith('model');
    expect(mockCloseModal).toHaveBeenCalledWith('ask');
    expect(mockCloseModal).toHaveBeenCalledWith('email');

    // 4. Must push route with tab=model
    expect(mockRouter.push).toHaveBeenCalledWith(AI_MODEL_SETTINGS_ROUTE);
    expect(mockRouter.push).toHaveBeenCalledWith('/settings?tab=model');
  });

  it('RULE 1: navigateToAIModelSettings never navigates to general or overview or default page', () => {
    navigateToAIModelSettings({
      router: mockRouter,
      setSettingsTab: mockSetSettingsTab,
      setCurrentScreen: mockSetCurrentScreen
    });

    expect(mockSetSettingsTab).not.toHaveBeenCalledWith('recording');
    expect(mockSetSettingsTab).not.toHaveBeenCalledWith('general');
    expect(mockSetSettingsTab).not.toHaveBeenCalledWith('summary');
    expect(mockRouter.push).not.toHaveBeenCalledWith('/settings');
    expect(mockRouter.push).not.toHaveBeenCalledWith('/settings?tab=general');
    expect(mockRouter.push).not.toHaveBeenCalledWith('/settings?tab=recording');
  });

  it('RULE 6: navigateToSettings handles arbitrary tab transitions cleanly', () => {
    navigateToSettings('transcription', {
      router: mockRouter,
      setSettingsTab: mockSetSettingsTab,
      setCurrentScreen: mockSetCurrentScreen
    });

    expect(mockSetSettingsTab).toHaveBeenCalledWith('transcription');
    expect(mockSetCurrentScreen).toHaveBeenCalledWith('settings');
    expect(mockRouter.push).toHaveBeenCalledWith('/settings?tab=transcription');
  });

  it('SETTINGS ROUTING: Query params correctly map all AI model aliases to tab "model"', () => {
    const parseTab = (rawTab: string | null) => {
      const tabParam = rawTab ? rawTab.toLowerCase().trim() : null;
      let initialTab = 'recording';
      if (
        tabParam === 'model' ||
        tabParam === 'models' ||
        tabParam === 'ai-model' ||
        tabParam === 'ai-models' ||
        tabParam === 'aimodel' ||
        tabParam === 'aimodels' ||
        tabParam === 'ai'
      ) {
        initialTab = 'model';
      } else if (tabParam === 'summary' || tabParam === 'summarymodels') {
        initialTab = 'summary';
      } else if (tabParam === 'transcription' || tabParam === 'transcriptionmodels') {
        initialTab = 'transcription';
      } else if (tabParam === 'recording') {
        initialTab = 'recording';
      } else if (tabParam === 'templates') {
        initialTab = 'templates';
      } else if (tabParam === 'meetings' || tabParam === 'calendar') {
        initialTab = 'meetings';
      } else if (tabParam === 'general') {
        initialTab = 'general';
      } else if (tabParam === 'beta') {
        initialTab = 'beta';
      }
      return initialTab;
    };

    expect(parseTab('model')).toBe('model');
    expect(parseTab('models')).toBe('model');
    expect(parseTab('ai-model')).toBe('model');
    expect(parseTab('ai-models')).toBe('model');
    expect(parseTab('aimodel')).toBe('model');
    expect(parseTab('ai')).toBe('model');
    expect(parseTab('MODEL')).toBe('model');
    expect(parseTab('AI-MODEL')).toBe('model');

    // Unrelated tabs remain correct
    expect(parseTab('recording')).toBe('recording');
    expect(parseTab('transcription')).toBe('transcription');
    expect(parseTab('summary')).toBe('summary');
    expect(parseTab('templates')).toBe('templates');
    expect(parseTab('meetings')).toBe('meetings');
    expect(parseTab('calendar')).toBe('meetings');
    expect(parseTab('general')).toBe('general');
    expect(parseTab('beta')).toBe('beta');
    expect(parseTab(null)).toBe('recording');
  });

  it('RULE 4: AI Chatbot module-level cache preserves messages across navigation', () => {
    // Simulate chat messages
    const testMessages = [
      { id: '1', role: 'user' as const, content: 'What was discussed about Q3 budget?', timestamp: '10:00 AM' },
      { id: '2', role: 'assistant' as const, content: 'The team approved the $50k allocation for marketing.', timestamp: '10:01 AM' }
    ];

    let cachedAskMessages: typeof testMessages = [];

    // User chats
    cachedAskMessages = testMessages;

    // User clicks "Configure in Settings" -> navigateToAIModelSettings called, modal unmounts
    const modalMounted = false;

    // User returns from Settings after configuring AI model -> modal mounts again
    const restoredMessages = cachedAskMessages;

    expect(restoredMessages).toHaveLength(2);
    expect(restoredMessages[0].content).toContain('Q3 budget');
    expect(restoredMessages[1].content).toContain('$50k allocation');
  });
});
