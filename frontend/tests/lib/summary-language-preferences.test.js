// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

const originalCore = { ...(await import("@tauri-apps/api/core")) };
const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
const invokeMock = mock(async () => null);

mock.module("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
}));

afterAll(() => {
  mock.module("@tauri-apps/api/core", () => originalCore);
  if (originalWindowDescriptor) {
    Object.defineProperty(globalThis, "window", originalWindowDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, "window");
  }
});

function installLocalStorage() {
  const values = new Map();

  Object.defineProperty(globalThis, "window", {
    configurable: true,
    writable: true,
    value: {
      localStorage: {
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => {
          values.set(key, value);
        },
        removeItem: (key) => {
          values.delete(key);
        },
        clear: () => {
          values.clear();
        },
      },
    },
  });

  return values;
}

function installFailingLocalStorage() {
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    writable: true,
    value: {
      localStorage: {
        getItem: () => null,
        setItem: () => {
          throw new Error("quota exceeded");
        },
        removeItem: () => {},
        clear: () => {},
      },
    },
  });
}

describe("summary language local fallback", () => {
  let storageValues;

  beforeEach(() => {
    invokeMock.mockReset();
    storageValues = installLocalStorage();
  });

  test("reads summary language from local fallback when meeting has no folder", async () => {
    const prefs = await import("../../src/lib/summary-language-preferences");
    storageValues.set("summaryLanguageFallback:meeting-1", "fr");
    invokeMock.mockResolvedValueOnce({
      language: null,
      storage: "local_fallback",
    });

    await expect(prefs.readMeetingSummaryLanguage("meeting-1")).resolves.toEqual({
      language: "fr",
      storage: "local_fallback",
    });
  });

  test("saves summary language locally when command reports no folder", async () => {
    const prefs = await import("../../src/lib/summary-language-preferences");
    invokeMock.mockResolvedValueOnce({
      language: null,
      storage: "local_fallback",
    });

    await expect(
      prefs.saveMeetingSummaryLanguage("meeting-1", "es"),
    ).resolves.toEqual({
      language: "es",
      storage: "local_fallback",
    });

    expect(storageValues.get("summaryLanguageFallback:meeting-1")).toBe("es");
  });

  test("clears local fallback when Auto is saved for a folderless meeting", async () => {
    const prefs = await import("../../src/lib/summary-language-preferences");
    storageValues.set("summaryLanguageFallback:meeting-1", "de");
    invokeMock.mockResolvedValueOnce({
      language: null,
      storage: "local_fallback",
    });

    await expect(
      prefs.saveMeetingSummaryLanguage("meeting-1", null),
    ).resolves.toEqual({
      language: null,
      storage: "local_fallback",
    });

    expect(storageValues.has("summaryLanguageFallback:meeting-1")).toBe(false);
  });

  test("caches detected language locally when meeting has no folder", async () => {
    const prefs = await import("../../src/lib/summary-language-preferences");
    invokeMock.mockResolvedValueOnce({
      language: null,
      storage: "local_fallback",
    });

    await prefs.saveCachedDetectedSummaryLanguage("meeting-1", "pt");

    expect(storageValues.get("detectedSummaryLanguageFallback:meeting-1")).toBe("pt");
  });

  test("rejects when folderless summary language cannot be persisted locally", async () => {
    const prefs = await import("../../src/lib/summary-language-preferences");
    installFailingLocalStorage();
    invokeMock.mockResolvedValueOnce({
      language: null,
      storage: "local_fallback",
    });

    await expect(
      prefs.saveMeetingSummaryLanguage("meeting-1", "it"),
    ).rejects.toThrow("Failed to save summary language on this device");
  });

  test("normalizes metadata preferences and applies or clears the pinned default", async () => {
    const prefs = await import("../../src/lib/summary-language-preferences");
    expect(prefs.readPinnedSummaryLanguageDefault()).toBeNull();
    prefs.writePinnedSummaryLanguageDefault("en-GB");
    expect(prefs.readPinnedSummaryLanguageDefault()).toBe("en");

    storageValues.set("summaryLanguageFallback:meeting-2", "de");
    invokeMock.mockResolvedValueOnce({ language: "fr-FR", storage: "metadata" });
    await expect(prefs.readMeetingSummaryLanguage("meeting-2")).resolves.toEqual({
      language: "fr",
      storage: "metadata",
    });
    expect(storageValues.has("summaryLanguageFallback:meeting-2")).toBe(false);

    invokeMock.mockResolvedValueOnce({ language: null, storage: "metadata" });
    await expect(prefs.saveMeetingSummaryLanguage("meeting-3", "pt-BR")).resolves.toEqual({
      language: "pt",
      storage: "metadata",
    });

    invokeMock.mockResolvedValueOnce({ language: null, storage: "metadata" });
    await expect(prefs.applyPinnedSummaryLanguageToMeeting("meeting-4")).resolves.toBe("en");
    prefs.writePinnedSummaryLanguageDefault(null);
    expect(prefs.readPinnedSummaryLanguageDefault()).toBeNull();
    await expect(prefs.applyPinnedSummaryLanguageToMeeting("meeting-5")).resolves.toBeNull();
  });

  test("reads, saves, and detects cached transcript languages in both storage modes", async () => {
    const prefs = await import("../../src/lib/summary-language-preferences");
    storageValues.set("detectedSummaryLanguageFallback:meeting-6", "es-MX");
    invokeMock.mockResolvedValueOnce({ language: null, storage: "local_fallback" });
    await expect(prefs.readCachedDetectedSummaryLanguage("meeting-6")).resolves.toBe("es");

    invokeMock.mockResolvedValueOnce("it-IT");
    await expect(prefs.readCachedDetectedSummaryLanguage("meeting-7")).resolves.toBe("it");
    expect(storageValues.has("detectedSummaryLanguageFallback:meeting-7")).toBe(false);

    invokeMock.mockResolvedValueOnce({ language: null, storage: "local_fallback" });
    await prefs.saveCachedDetectedSummaryLanguage("meeting-8", "zh-TW");
    expect(storageValues.get("detectedSummaryLanguageFallback:meeting-8")).toBe("zh-tw");
    invokeMock.mockResolvedValueOnce({ language: null, storage: "local_fallback" });
    await prefs.saveCachedDetectedSummaryLanguage("meeting-8", null);
    expect(storageValues.has("detectedSummaryLanguageFallback:meeting-8")).toBe(false);

    invokeMock.mockResolvedValueOnce({ language: "pt-BR", reason: "detected" });
    await expect(prefs.detectTranscriptSummaryLanguage(["olá"])).resolves.toEqual({
      language: "pt",
      reason: "detected",
    });

    invokeMock.mockResolvedValueOnce({ language: "sv-SE", reason: "detected" });
    invokeMock.mockResolvedValueOnce({ language: null, storage: "local_fallback" });
    await expect(prefs.detectAndCacheSummaryLanguage("meeting-9", ["hej"])).resolves.toEqual({
      language: "sv",
      reason: "detected",
    });
    expect(storageValues.get("detectedSummaryLanguageFallback:meeting-9")).toBe("sv");

    invokeMock.mockResolvedValueOnce({ language: null, reason: "empty" });
    await expect(prefs.detectAndCacheSummaryLanguage("meeting-10", [])).resolves.toEqual({
      language: null,
      reason: "empty",
    });
  });

  test("treats pinned and detected language storage failures as non-fatal where supported", async () => {
    const prefs = await import("../../src/lib/summary-language-preferences");
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      writable: true,
      value: { localStorage: { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } } },
    });
    expect(prefs.readPinnedSummaryLanguageDefault()).toBeNull();
    expect(() => prefs.writePinnedSummaryLanguageDefault("fr")).not.toThrow();

    invokeMock.mockResolvedValueOnce({ language: "de", storage: "metadata" });
    await expect(prefs.detectAndCacheSummaryLanguage("meeting-11", ["hallo"])).resolves.toEqual({
      language: "de",
      reason: undefined,
    });
  });
});
