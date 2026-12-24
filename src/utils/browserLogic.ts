import type { Tab } from '../types';

export const DEFAULT_FRICTION_DOMAINS = [
  'twitter.com',
  'x.com',
  'reddit.com',
  'facebook.com',
  'instagram.com',
  'tiktok.com',
  'threads.net',
  'news.ycombinator.com',
  'cnn.com',
  'foxnews.com',
  'dailymail.co.uk',
  'news.com',
];

export const MAX_SANCTUARY_TABS = 5;

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  totalPages: number;
  totalItems: number;
  startIndex: number;
  endIndex: number;
  isFirstPage: boolean;
  isLastPage: boolean;
}

/**
 * Normalizes raw omnibox/search input into a structured Chrome Zen URL.
 */
export function classifyInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'zen://newtab';

  if (trimmed.startsWith('zen://')) {
    return trimmed;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  // Block dangerous schemes from being navigated directly
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) {
    return `zen://search?q=${encodeURIComponent(trimmed)}`;
  }

  // Looks like a domain/host (e.g. "example.com" or "en.wikipedia.org/wiki/Zen")
  const hasSpaces = /\s/.test(trimmed);
  const domainLike = /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed);
  if (!hasSpaces && domainLike) {
    return `https://${trimmed}`;
  }

  return `zen://search?q=${encodeURIComponent(trimmed)}`;
}

/**
 * Extracts a lowercase hostname without leading "www." from an HTTP(S) URL.
 */
export function extractHost(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

/**
 * Returns the matched high-stress domain rule if the URL should trigger
 * Chrome Zen's intentional friction breathing prompt.
 */
export function matchesFrictionDomain(url: string, domains: string[]): string | null {
  const host = extractHost(url);
  if (!host) return null;

  for (const rawDomain of domains) {
    const rule = rawDomain.trim().toLowerCase().replace(/^www\./, '');
    if (!rule) continue;
    if (host === rule || host.endsWith(`.${rule}`)) {
      return host;
    }
  }
  return null;
}

/**
 * Extracts the search query from a `zen://search?q=...` URL.
 */
export function getSearchQueryFromUrl(url: string): string {
  if (!url.startsWith('zen://search')) return '';
  const queryPart = url.split('?')[1] ?? '';
  return new URLSearchParams(queryPart).get('q')?.trim() ?? '';
}

/**
 * Produces a concise human-readable tab title for a URL.
 */
export function deriveTabTitle(url: string): string {
  if (url === 'zen://newtab') return 'New Tab';
  if (url === 'zen://archive') return 'Quiet Archive';
  if (url === 'zen://library') return 'Reading Room';
  if (url === 'zen://journal') return 'Journal';
  if (url === 'zen://philosophy') return 'Philosophy';
  if (url === 'zen://meditation') return 'Meditation';
  if (url === 'zen://offline') return 'Offline Library';
  if (url === 'zen://feed') return 'Quiet Feed';
  if (url === 'zen://settings') return 'Sanctuary Settings';

  if (url.startsWith('zen://search')) {
    const q = getSearchQueryFromUrl(url);
    return q ? `Search: ${q}` : 'Zen Search';
  }

  if (url.startsWith('zen://mirror/')) {
    return 'Offline ZIP Mirror';
  }

  const host = extractHost(url);
  return host ?? url;
}

/**
 * Enforces the Tab Sanctuary maximum active tab count (default: 5).
 * When adding a tab would exceed the limit, the oldest inactive tab
 * dissolves into the Quiet Archive.
 */
export function enforceTabSanctuary(
  tabs: Tab[],
  incomingTab: Tab,
  activeTabId: string,
  maxTabs = MAX_SANCTUARY_TABS
): { nextTabs: Tab[]; archivedTab: Tab | null } {
  const existing = tabs.find((t) => t.id === incomingTab.id);
  if (existing) {
    return { nextTabs: tabs, archivedTab: null };
  }

  if (tabs.length < maxTabs) {
    return {
      nextTabs: [...tabs, { ...incomingTab, isArchived: false }],
      archivedTab: null,
    };
  }

  // Prefer archiving the least recently active tab that isn't the currently focused one
  const candidates = tabs.filter((t) => t.id !== activeTabId);
  const pool = candidates.length > 0 ? candidates : tabs;
  const oldest = [...pool].sort((a, b) => a.lastActive - b.lastActive)[0];

  const remaining = tabs.filter((t) => t.id !== oldest.id);
  return {
    nextTabs: [...remaining, { ...incomingTab, isArchived: false }],
    archivedTab: { ...oldest, isArchived: true },
  };
}

/**
 * Discrete hard pagination helper with clamped page bounds.
 */
export function paginateItems<T>(
  items: T[],
  requestedPage: number,
  pageSize: number
): PaginatedResult<T> {
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
  const page = Math.min(totalPages, Math.max(1, Math.floor(requestedPage || 1)));
  const startIndex = (page - 1) * safePageSize;
  const endIndex = Math.min(totalItems, startIndex + safePageSize);

  return {
    items: items.slice(startIndex, endIndex),
    page,
    totalPages,
    totalItems,
    startIndex,
    endIndex,
    isFirstPage: page === 1,
    isLastPage: page === totalPages,
  };
}

/**
 * Per-tab browser history stack helpers.
 */
export function pushTabHistory(tab: Tab, nextUrl: string, title?: string): Tab {
  const trimmedHistory = tab.history.slice(0, tab.historyIndex + 1);
  if (trimmedHistory[trimmedHistory.length - 1] === nextUrl) {
    return {
      ...tab,
      url: nextUrl,
      title: title ?? deriveTabTitle(nextUrl),
      lastActive: Date.now(),
    };
  }
  const history = [...trimmedHistory, nextUrl];
  return {
    ...tab,
    url: nextUrl,
    title: title ?? deriveTabTitle(nextUrl),
    history,
    historyIndex: history.length - 1,
    lastActive: Date.now(),
  };
}

export function stepTabHistory(tab: Tab, delta: -1 | 1): Tab {
  const nextIndex = tab.historyIndex + delta;
  if (nextIndex < 0 || nextIndex >= tab.history.length) return tab;
  const nextUrl = tab.history[nextIndex];
  return {
    ...tab,
    url: nextUrl,
    title: deriveTabTitle(nextUrl),
    historyIndex: nextIndex,
    lastActive: Date.now(),
  };
}

/**
 * Validates that an IPv4 or IPv6 literal is NOT loopback, private, link-local,
 * carrier-grade NAT, or multicast.
 */
export function isPrivateIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');

  // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1)
  if (normalized.startsWith('::ffff:')) {
    return isPrivateIp(normalized.slice(7));
  }

  // IPv4 checks
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(normalized)) {
    const octets = normalized.split('.').map(Number);
    if (octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) return true;
    const [a, b] = octets;
    if (a === 0) return true; // "This" network
    if (a === 10) return true; // RFC1918
    if (a === 127) return true; // Loopback
    if (a === 169 && b === 254) return true; // Link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
    if (a === 192 && b === 168) return true; // RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  // IPv6 checks
  if (normalized === '::' || normalized === '::1') return true;
  if (/^(fc|fd)/i.test(normalized)) return true; // Unique local address
  if (/^fe[89ab]/i.test(normalized)) return true; // Link-local
  if (/^ff/i.test(normalized)) return true; // Multicast

  return false;
}

/**
 * Validates that a hostname is not a local/internal domain or private IP literal.
 */
export function isSafeExternalUrl(rawUrl: string): { safe: true; url: URL } | { safe: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { safe: false, reason: 'Please enter a valid web address.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { safe: false, reason: 'Only http:// and https:// addresses can be rendered.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    return { safe: false, reason: 'Missing hostname.' };
  }

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return { safe: false, reason: 'Local or internal addresses cannot be fetched.' };
  }

  // Block raw IPv4/IPv6 private literals
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) {
    if (isPrivateIp(host)) {
      return { safe: false, reason: 'Private network addresses cannot be fetched.' };
    }
  }

  return { safe: true, url: parsed };
}

/**
 * Estimates reading time in minutes from word count.
 */
export function estimateReadingMinutes(wordCount: number, wordsPerMinute = 220): number {
  if (wordCount <= 0) return 1;
  return Math.max(1, Math.ceil(wordCount / wordsPerMinute));
}

/**
 * Safely sanitizes an href/url for client rendering (blocks javascript:, data:, etc.).
 */
export function sanitizeHref(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Validates that a mirror ID is a safe lowercase UUID or alphanumeric slug.
 */
export function isValidMirrorId(id: string): boolean {
  return /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id);
}

/**
 * Normalizes a ZIP archive entry path and rejects path traversal / unsafe entries.
 */
export function sanitizeZipPath(rawPath: string): string | null {
  if (!rawPath || rawPath.includes('\0') || rawPath.includes('\\')) return null;
  const trimmed = rawPath.replace(/^\/+/, '').replace(/\/+/g, '/');
  if (!trimmed || trimmed.endsWith('/')) return null;
  const segments = trimmed.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') return null;
    if (/^[a-z]:/i.test(seg)) return null;
  }
  return segments.join('/');
}

/**
 * Decodes common named and numeric HTML entities (including &copy;, &reg;, &trade;, etc.).
 */
export function decodeHtmlEntities(input: string): string {
  const named: Record<string, string> = {
    nbsp: ' ',
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    copy: '©',
    reg: '®',
    trade: '™',
    mdash: '—',
    ndash: '–',
    hellip: '…',
    lsquo: '‘',
    rsquo: '’',
    ldquo: '“',
    rdquo: '”',
    middot: '·',
    bull: '•',
    laquo: '«',
    raquo: '»',
    yen: '¥',
    euro: '€',
    pound: '£',
  };

  return input
    .replace(/&([a-z]+);/gi, (full, name: string) => named[name.toLowerCase()] ?? full)
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

/**
 * Formats a byte size into a compact human-readable label.
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const INTERACTIVE_VM_DOMAINS = [
  'youtube.com',
  'youtu.be',
  'demoqa.com',
  'twitch.tv',
  'spotify.com',
  'netflix.com',
  'vimeo.com',
  'dailymotion.com',
  'soundcloud.com',
  'github.com',
  'codepen.io',
  'codesandbox.io',
  'stackblitz.com',
  'figma.com',
  'notion.so',
  'discord.com',
  'slack.com',
  'x.com',
  'twitter.com',
  'reddit.com',
  'instagram.com',
  'facebook.com',
  'tiktok.com',
];

/**
 * Determines whether a URL should automatically run inside Chrome Zen's interactive
 * Puppeteer Live VM instead of the static HTML/CSS mirror (e.g., YouTube, Google Search
 * buttons, React SPAs like demoqa.com, or pages whose static mirror shell is empty).
 */
export function shouldAutoFallbackToVm(
  url: string,
  stats?: { bodyTextLength?: number; jsCount?: number; hasSpaRoot?: boolean }
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const pathname = parsed.pathname.toLowerCase();

  // Google Search / interactive Google apps need live JS handlers for buttons & results
  if (
    host === 'google.com' ||
    host.endsWith('.google.com') ||
    /^google\.[a-z.]{2,}$/i.test(host)
  ) {
    if (
      host.startsWith('maps.') ||
      host.startsWith('docs.') ||
      host.startsWith('drive.') ||
      host.startsWith('mail.') ||
      host.startsWith('meet.') ||
      host.startsWith('calendar.') ||
      pathname.startsWith('/search') ||
      parsed.searchParams.has('q')
    ) {
      return true;
    }
    // Even the Google homepage has interactive buttons ("I'm Feeling Lucky", "AI Mode", mic)
    return true;
  }

  for (const domain of INTERACTIVE_VM_DOMAINS) {
    if (host === domain || host.endsWith(`.${domain}`)) {
      return true;
    }
  }

  if (stats) {
    const textLen = stats.bodyTextLength ?? 9999;
    const jsCount = stats.jsCount ?? 0;
    if (stats.hasSpaRoot && textLen < 220) {
      return true;
    }
    if (jsCount >= 2 && textLen < 120) {
      return true;
    }
  }

  return false;
}

export const VM_PCM_MAGIC = 0x5a; // 'Z'
export const VM_PCM_VERSION = 0x01;
export const VM_PCM_HEADER_BYTES = 6;

/**
 * Packs mono Int16 little-endian PCM bytes with a compact 6-byte header:
 * [0]=0x5A ('Z'), [1]=0x01 (version), [2..5]=uint32LE sampleRate.
 */
export function encodeVmPcmPacket(pcmS16Le: Uint8Array, sampleRate = 24000): Uint8Array {
  const evenLen = pcmS16Le.byteLength - (pcmS16Le.byteLength % 2);
  const packet = new Uint8Array(VM_PCM_HEADER_BYTES + evenLen);
  packet[0] = VM_PCM_MAGIC;
  packet[1] = VM_PCM_VERSION;
  const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
  const safeRate = Number.isFinite(sampleRate) && sampleRate >= 8000 && sampleRate <= 192000
    ? Math.round(sampleRate)
    : 24000;
  view.setUint32(2, safeRate, true);
  if (evenLen > 0) {
    packet.set(pcmS16Le.subarray(0, evenLen), VM_PCM_HEADER_BYTES);
  }
  return packet;
}

/**
 * Unpacks a binary VM PCM packet into sampleRate and normalized Float32Array samples.
 */
export function decodeVmPcmPacket(
  raw: ArrayBuffer | Uint8Array
): { sampleRate: number; samples: Float32Array } | null {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  if (bytes.byteLength < VM_PCM_HEADER_BYTES + 2) return null;
  if (bytes[0] !== VM_PCM_MAGIC || bytes[1] !== VM_PCM_VERSION) return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sampleRate = view.getUint32(2, true);
  if (sampleRate < 8000 || sampleRate > 192000) return null;

  const payloadBytes = bytes.byteLength - VM_PCM_HEADER_BYTES;
  const sampleCount = Math.floor(payloadBytes / 2);
  if (sampleCount <= 0) return null;

  const samples = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const s = view.getInt16(VM_PCM_HEADER_BYTES + i * 2, true);
    samples[i] = s < 0 ? s / 0x8000 : s / 0x7fff;
  }
  return { sampleRate, samples };
}

/**
 * Returns true if any Int16 LE sample exceeds the noise floor threshold.
 */
export function hasNonSilentPcm16(pcmS16Le: Uint8Array, threshold = 16): boolean {
  const len = pcmS16Le.byteLength - (pcmS16Le.byteLength % 2);
  const view = new DataView(pcmS16Le.buffer, pcmS16Le.byteOffset, len);
  for (let i = 0; i + 1 < len; i += 2) {
    if (Math.abs(view.getInt16(i, true)) >= threshold) {
      return true;
    }
  }
  return false;
}

/**
 * Sanitizes a user or remote-suggested filename so downloaded/uploaded files
 * never contain path traversal, directory separators, or control characters.
 */
export function sanitizeTransferFilename(rawName: string | undefined, fallback = 'file'): string {
  const safeFallback = fallback.replace(/[^a-zA-Z0-9._-]/g, '_') || 'file';
  if (!rawName || typeof rawName !== 'string') return safeFallback;

  let working = rawName;
  try {
    working = decodeURIComponent(working);
  } catch {
    // keep original if not valid URI component
  }

  // Strip directory prefixes, Windows drive letters, null/control bytes
  working = working
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/\\/g, '/')
    .split('/')
    .pop() || '';

  working = working
    .replace(/^[a-z]:/i, '')
    .replace(/\.\.+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .replace(/[<>:"|?*]/g, '_')
    .trim();

  if (!working || working === '.' || working === '..') {
    return safeFallback;
  }

  if (working.length > 140) {
    const lastDot = working.lastIndexOf('.');
    if (lastDot > 0 && lastDot < working.length - 1 && working.length - lastDot <= 16) {
      const ext = working.slice(lastDot);
      working = working.slice(0, 140 - ext.length) + ext;
    } else {
      working = working.slice(0, 140);
    }
  }

  return working;
}

/**
 * Validates that a VM download GUID or upload request ID is a strict safe identifier.
 */
export function isValidVmTransferId(id: string): boolean {
  return /^[a-zA-Z0-9-]{8,80}$/.test(id);
}

export interface ParsedJsonResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
  isHtmlFallback: boolean;
}

/**
 * Safely parses an HTTP text body that might unexpectedly contain an HTML proxy
 * or startup page ("<!DOCTYPE html>...") instead of JSON.
 */
export function parseJsonBody<T = Record<string, unknown>>(
  rawText: string,
  status: number,
  fallbackError = 'Server returned an unexpected response.'
): ParsedJsonResult<T> {
  const trimmed = (rawText || '').trim();
  const isHtmlFallback = /^<(?:!doctype|html|head|body|title|pre)\b/i.test(trimmed);

  if (!trimmed) {
    return {
      ok: status >= 200 && status < 300,
      status,
      data: null,
      error: status >= 200 && status < 300 ? null : `${fallbackError} (HTTP ${status})`,
      isHtmlFallback: false,
    };
  }

  if (isHtmlFallback) {
    return {
      ok: false,
      status,
      data: null,
      error: 'The Live VM backend is still waking up or restarting. Please wait a moment and try again.',
      isHtmlFallback: true,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T & { error?: unknown };
    const ok = status >= 200 && status < 300;
    const serverError = typeof parsed?.error === 'string' && parsed.error.trim() ? parsed.error : null;
    return {
      ok,
      status,
      data: parsed,
      error: ok ? null : serverError || `${fallbackError} (HTTP ${status})`,
      isHtmlFallback: false,
    };
  } catch {
    return {
      ok: false,
      status,
      data: null,
      error: `${fallbackError} (HTTP ${status})`,
      isHtmlFallback: false,
    };
  }
}

export async function readJsonResponse<T = Record<string, unknown>>(
  res: Response,
  fallbackError = 'Request failed.'
): Promise<ParsedJsonResult<T>> {
  const rawText = await res.text().catch(() => '');
  return parseJsonBody<T>(rawText, res.status, fallbackError);
}

