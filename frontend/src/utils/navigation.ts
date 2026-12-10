// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { SettingsTab, ScreenType } from '@/types/meeting';

export interface NavigationOptions {
  /** Next.js AppRouter instance, if available in the component */
  router?: { push: (url: string) => void; replace?: (url: string) => void } | null;
  /** Function to switch screens in MeetingContext SPA */
  setCurrentScreen?: ((screen: ScreenType) => void) | null;
  /** Function to switch settings tab in MeetingContext SPA */
  setSettingsTab?: ((tab: SettingsTab) => void) | null;
  /** Function to close an active modal */
  closeModal?: ((modal: 'import' | 'model' | 'about' | 'ask' | 'email' | 'delete' | 'rename' | 'nameMeeting' | 'connectCalendar' | 'calendarSignOut') => void) | null;
}

export const AI_MODEL_SETTINGS_TAB: SettingsTab = 'model';
export const AI_MODEL_SETTINGS_ROUTE = '/settings?tab=model';

/**
 * Centralized navigation helper to direct users straight to Settings -> AI Models.
 * Ensures the AI Models section is immediately selected and displayed across both
 * the in-app MeetingContext SPA navigation and Next.js route navigation.
 */
export function navigateToAIModelSettings(options?: NavigationOptions): void {
  // 1. Close any active modals if provided (e.g. model picker, chatbot, email modal)
  if (options?.closeModal) {
    try { options.closeModal('model'); } catch {}
    try { options.closeModal('ask'); } catch {}
    try { options.closeModal('email'); } catch {}
  }

  // 2. Automatically select the AI Models section
  if (options?.setSettingsTab) {
    options.setSettingsTab(AI_MODEL_SETTINGS_TAB);
  }

  // 3. Navigate to Settings screen in MeetingContext SPA
  if (options?.setCurrentScreen) {
    options.setCurrentScreen('settings');
  }

  // 4. Navigate via Next.js router if provided
  if (options?.router) {
    options.router.push(AI_MODEL_SETTINGS_ROUTE);
  }
}

/**
 * Generalized navigation helper to navigate to any Settings section.
 */
export function navigateToSettings(tab: SettingsTab = 'recording', options?: NavigationOptions): void {
  if (options?.closeModal) {
    try { options.closeModal('model'); } catch {}
    try { options.closeModal('ask'); } catch {}
    try { options.closeModal('email'); } catch {}
  }

  if (options?.setSettingsTab) {
    options.setSettingsTab(tab);
  }

  if (options?.setCurrentScreen) {
    options.setCurrentScreen('settings');
  }

  if (options?.router) {
    options.router.push(`/settings?tab=${tab}`);
  }
}
