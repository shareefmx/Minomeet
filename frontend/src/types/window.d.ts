// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

declare global {
  interface Window {
    __TAURI_INTERNALS__?: {
      invoke?: <T = unknown>(command: string, args?: Record<string, unknown>) => Promise<T>;
    };
    __TAURI__?: {
      core?: {
        invoke?: <T = unknown>(command: string, args?: Record<string, unknown>) => Promise<T>;
      };
    };
    __MINOMEET_ALLOW_MAJOR_UPGRADE__?: string;
    MINOMEET_ALLOW_MAJOR_UPGRADE?: string;
    webkitAudioContext?: typeof AudioContext;
  }
}

export {};
