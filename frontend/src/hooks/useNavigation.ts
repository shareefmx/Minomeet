"use client";
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { useSidebar } from "@/components/Sidebar/SidebarProvider";
import { useRouter } from "next/navigation";
import {
  navigateToAIModelSettings as utilNavigateToAIModelSettings,
  navigateToSettings as utilNavigateToSettings,
  AI_MODEL_SETTINGS_TAB,
  AI_MODEL_SETTINGS_ROUTE,
  NavigationOptions
} from "@/utils/navigation";
import { SettingsTab } from "@/types/meeting";

export {
  utilNavigateToAIModelSettings as navigateToAIModelSettings,
  utilNavigateToSettings as navigateToSettings,
  AI_MODEL_SETTINGS_TAB,
  AI_MODEL_SETTINGS_ROUTE
};

export const useNavigation = (meetingId: string, meetingTitle: string) => {
  const router = useRouter();
  const { setCurrentMeeting } = useSidebar();

  const handleNavigation = () => {
    setCurrentMeeting({ id: meetingId, title: meetingTitle });
    router.push(`/meeting-details?id=${meetingId}`);
  };

  return handleNavigation;
};

/**
 * Reusable React hook for centralized settings navigation.
 */
export const useSettingsNavigation = () => {
  const router = useRouter();

  const goToAIModelSettings = (options?: Omit<NavigationOptions, 'router'>) => {
    utilNavigateToAIModelSettings({ router, ...options });
  };

  const goToSettings = (tab: SettingsTab = 'recording', options?: Omit<NavigationOptions, 'router'>) => {
    utilNavigateToSettings(tab, { router, ...options });
  };

  return {
    navigateToAIModelSettings: goToAIModelSettings,
    navigateToSettings: goToSettings,
    AI_MODEL_SETTINGS_TAB,
    AI_MODEL_SETTINGS_ROUTE
  };
};
