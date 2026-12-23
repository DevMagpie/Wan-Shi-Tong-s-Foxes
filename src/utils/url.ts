/**
 * Safe URL parsing and hostname matching utilities.
 * Blocks dangerous schemes (javascript:, data:, file:, vbscript:) for untrusted inputs.
 */

export function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function extractHost(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function resolveChapterUrl(candidate: string, baseUrl: string): string | null {
  const trimmed = candidate.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('mailto:') ||
    lower.startsWith('#')
  ) {
    return null;
  }
  try {
    const resolved = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return null;
    }
    return resolved.toString();
  } catch {
    return null;
  }
}

export function hostMatchesPattern(host: string, pattern: string): boolean {
  const normalizedHost = host.trim().toLowerCase();
  const normalizedPattern = pattern.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
  if (!normalizedHost || !normalizedPattern) return false;
  if (normalizedPattern === normalizedHost) return true;
  if (normalizedPattern.startsWith('*.')) {
    const suffix = normalizedPattern.slice(2);
    return normalizedHost === suffix || normalizedHost.endsWith(`.${suffix}`);
  }
  return false;
}

export function findMatchingParserId(
  url: string,
  parsers: Array<{ id: string; hostPatterns: string[] }>,
  siteParserMap: Record<string, string> = {},
  fallbackParserId?: string
): string {
  const host = extractHost(url);
  if (host && siteParserMap[host]) {
    if (parsers.some((p) => p.id === siteParserMap[host])) {
      return siteParserMap[host];
    }
  }
  if (host) {
    const exactMatch = parsers.find((p) =>
      p.hostPatterns.some((pat) => pat.trim().toLowerCase() === host)
    );
    if (exactMatch) return exactMatch.id;

    const wildcardMatch = parsers.find((p) =>
      p.hostPatterns.some((pat) => hostMatchesPattern(host, pat))
    );
    if (wildcardMatch) return wildcardMatch.id;
  }
  if (fallbackParserId && parsers.some((p) => p.id === fallbackParserId)) {
    return fallbackParserId;
  }
  return parsers[0]?.id ?? '';
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!isSafeHttpUrl(trimmed)) {
    throw new Error('Server URL must start with http:// or https://');
  }
  return trimmed;
}

export function sanitizeFilename(input: string, maxLen = 80): string {
  const cleaned = input
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, maxLen);
  return cleaned || 'story-archive';
}
