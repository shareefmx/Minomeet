// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

export interface MailParams {
  to?: string;
  cc?: string;
  subject?: string;
  body?: string;
}

export const WEBMAIL_MAX_URL_LENGTH = 7000;
export const MAILTO_MAX_BODY_LENGTH = 1800;

export const ALLOWED_WEBMAIL_HOSTS = [
  'mail.google.com',
  'outlook.office.com',
  'outlook.live.com',
] as const;

export function isAllowedWebmailUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'https:') return false;
    return ALLOWED_WEBMAIL_HOSTS.some(host => host === parsed.hostname);
  } catch {
    return false;
  }
}

export function isUrlTruncated(text: string): boolean {
  if (!text) return false;
  return (
    text.includes('full%20text%20copied%20to%20clipboard') ||
    text.includes('Full%20email%20text%20copied%20to%20clipboard') ||
    text.includes('full text copied to clipboard') ||
    text.includes('Full email text copied to clipboard')
  );
}

/**
 * Normalizes newlines to \n and truncates body at line boundaries
 * if total encoded URL length exceeds maxUrlLength.
 */
export function truncateBodyForWebmail(
  baseUrlWithParams: string,
  bodyParamKey: string,
  body: string,
  maxUrlLength: number = WEBMAIL_MAX_URL_LENGTH
): { truncatedBody: string; truncated: boolean } {
  const normalized = (body || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const sep = baseUrlWithParams.includes('?') ? '&' : '?';
  const paramPrefix = `${sep}${bodyParamKey}=`;
  const prefixLength = baseUrlWithParams.length + paramPrefix.length;

  const fullEncoded = encodeURIComponent(normalized);
  if (prefixLength + fullEncoded.length <= maxUrlLength) {
    return { truncatedBody: normalized, truncated: false };
  }

  const notice = '\n\n... (full text copied to clipboard)';
  const lines = normalized.split('\n');
  let accumulated = '';
  let lastValid = '';

  for (let i = 0; i < lines.length; i++) {
    const candidate = i === 0 ? lines[i] : `${accumulated}\n${lines[i]}`;
    const testEncoded = encodeURIComponent(candidate + notice);
    if (prefixLength + testEncoded.length <= maxUrlLength) {
      accumulated = candidate;
      lastValid = candidate + notice;
    } else {
      break;
    }
  }

  if (lastValid) {
    return { truncatedBody: lastValid, truncated: true };
  }

  // Fallback for single extremely long line: character-by-character truncation
  let chars = '';
  for (const char of normalized) {
    const testEncoded = encodeURIComponent(chars + char + notice);
    if (prefixLength + testEncoded.length <= maxUrlLength) {
      chars += char;
    } else {
      break;
    }
  }

  return { truncatedBody: chars + notice, truncated: true };
}

/**
 * Builds standard Gmail compose web link:
 * https://mail.google.com/mail/?view=cm&fs=1&tf=1&to=...&cc=...&su=...&body=...
 */
export function buildGmailUrl(params: MailParams): string {
  const baseUrl = 'https://mail.google.com/mail/?view=cm&fs=1&tf=1';
  const queryParts: string[] = [];

  if (params.to && params.to.trim()) {
    queryParts.push(`to=${encodeURIComponent(params.to.trim())}`);
  }
  if (params.cc && params.cc.trim()) {
    queryParts.push(`cc=${encodeURIComponent(params.cc.trim())}`);
  }
  if (params.subject && params.subject.trim()) {
    queryParts.push(`su=${encodeURIComponent(params.subject.trim())}`);
  }

  const prefix = queryParts.length > 0 ? `${baseUrl}&${queryParts.join('&')}` : baseUrl;

  if (!params.body) {
    return prefix;
  }

  const { truncatedBody } = truncateBodyForWebmail(prefix, 'body', params.body, WEBMAIL_MAX_URL_LENGTH);
  const sep = prefix.includes('?') ? '&' : '?';
  return `${prefix}${sep}body=${encodeURIComponent(truncatedBody)}`;
}

/**
 * Builds Microsoft 365 / Office 365 Work/School web compose link:
 * https://outlook.office.com/mail/deeplink/compose?to=...&subject=...&body=...
 */
export function buildOutlookWorkUrl(params: MailParams): string {
  const baseUrl = 'https://outlook.office.com/mail/deeplink/compose';
  const queryParts: string[] = [];

  if (params.to && params.to.trim()) {
    queryParts.push(`to=${encodeURIComponent(params.to.trim())}`);
  }
  if (params.cc && params.cc.trim()) {
    queryParts.push(`cc=${encodeURIComponent(params.cc.trim())}`);
  }
  if (params.subject && params.subject.trim()) {
    queryParts.push(`subject=${encodeURIComponent(params.subject.trim())}`);
  }

  const prefix = queryParts.length > 0 ? `${baseUrl}?${queryParts.join('&')}` : baseUrl;

  if (!params.body) {
    return prefix;
  }

  const { truncatedBody } = truncateBodyForWebmail(prefix, 'body', params.body, WEBMAIL_MAX_URL_LENGTH);
  const sep = prefix.includes('?') ? '&' : '?';
  return `${prefix}${sep}body=${encodeURIComponent(truncatedBody)}`;
}

/**
 * Builds Outlook.com Personal web compose link:
 * https://outlook.live.com/mail/0/deeplink/compose?to=...&subject=...&body=...
 */
export function buildOutlookPersonalUrl(params: MailParams): string {
  const baseUrl = 'https://outlook.live.com/mail/0/deeplink/compose';
  const queryParts: string[] = [];

  if (params.to && params.to.trim()) {
    queryParts.push(`to=${encodeURIComponent(params.to.trim())}`);
  }
  if (params.cc && params.cc.trim()) {
    queryParts.push(`cc=${encodeURIComponent(params.cc.trim())}`);
  }
  if (params.subject && params.subject.trim()) {
    queryParts.push(`subject=${encodeURIComponent(params.subject.trim())}`);
  }

  const prefix = queryParts.length > 0 ? `${baseUrl}?${queryParts.join('&')}` : baseUrl;

  if (!params.body) {
    return prefix;
  }

  const { truncatedBody } = truncateBodyForWebmail(prefix, 'body', params.body, WEBMAIL_MAX_URL_LENGTH);
  const sep = prefix.includes('?') ? '&' : '?';
  return `${prefix}${sep}body=${encodeURIComponent(truncatedBody)}`;
}

/**
 * Builds standard mailto URI for system mail clients:
 * mailto:to?cc=...&subject=...&body=...
 */
export function buildMailto(params: MailParams): string {
  const parts: string[] = [];

  if (params.cc && params.cc.trim()) {
    parts.push(`cc=${encodeURIComponent(params.cc.trim())}`);
  }
  if (params.subject && params.subject.trim()) {
    parts.push(`subject=${encodeURIComponent(params.subject.trim())}`);
  }
  if (params.body) {
    let formattedBody = params.body.replace(/\r?\n/g, '\r\n');
    if (formattedBody.length > MAILTO_MAX_BODY_LENGTH) {
      formattedBody = formattedBody.slice(0, 1750) + '\r\n\r\n[Full email text copied to clipboard]';
    }
    parts.push(`body=${encodeURIComponent(formattedBody)}`);
  }

  const to = params.to && params.to.trim() ? encodeURIComponent(params.to.trim()) : '';
  return `mailto:${to}${parts.length > 0 ? '?' + parts.join('&') : ''}`;
}

/**
 * Backward compatibility helper
 */
export function buildWebmailUrls(subject: string, body: string) {
  return {
    gmail: buildGmailUrl({ subject, body }),
    outlook: buildOutlookPersonalUrl({ subject, body }),
    outlookWork: buildOutlookWorkUrl({ subject, body }),
  };
}
