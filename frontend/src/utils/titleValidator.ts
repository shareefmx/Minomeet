// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

export interface TitleValidationResult {
  valid: boolean;
  title: string;
  error?: string;
}

/**
 * Validates a meeting title according to shared rules:
 * - Strips control characters
 * - Collapses multiple spaces/newlines to a single space
 * - Trims leading and trailing whitespace
 * - Checks length is between 1 and 120 characters
 */
export function validateMeetingTitle(rawTitle: string): TitleValidationResult {
  // Strip control characters (ASCII < 32 except space, or DEL 127)
  const cleaned = (rawTitle || '').replace(/[\x00-\x1F\x7F]/g, '');
  // Collapse whitespace
  const collapsed = cleaned.replace(/\s+/g, ' ').trim();

  if (collapsed.length === 0) {
    return {
      valid: false,
      title: '',
      error: 'Meeting title cannot be empty.'
    };
  }

  if (collapsed.length > 120) {
    return {
      valid: false,
      title: collapsed.slice(0, 120),
      error: 'Meeting title must be 120 characters or fewer.'
    };
  }

  return {
    valid: true,
    title: collapsed
  };
}
