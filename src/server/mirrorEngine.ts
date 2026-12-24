import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import {
  decodeHtmlEntities,
  isValidMirrorId,
  sanitizeHref,
  sanitizeZipPath,
} from '../utils/browserLogic.ts';
import type { MirrorManifestPage, OfflineMirror } from '../types.ts';

export const MIRROR_STORE_DIR = path.join(os.tmpdir(), 'chrome-zen-mirrors');

const MAX_ASSETS = 90;
const MAX_SCRIPTS = 30;
const MAX_PAGES_DEPTH_1 = 5;
const MAX_ASSET_BYTES = 4_000_000;
const MAX_SCRIPT_BYTES = 2_000_000;
const MAX_HTML_BYTES = 2_500_000;
const MAX_ZIP_UPLOAD_BYTES = 20_000_000;
const MAX_EXTRACTED_TOTAL_BYTES = 40_000_000;
const MAX_ZIP_FILES = 250;
const FETCH_TIMEOUT_MS = 7500;

export const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'text/xml; charset=utf-8',
};

const EXT_BY_CONTENT_TYPE: Array<[string, string]> = [
  ['text/css', '.css'],
  ['text/html', '.html'],
  ['image/svg+xml', '.svg'],
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['image/gif', '.gif'],
  ['image/webp', '.webp'],
  ['image/avif', '.avif'],
  ['image/x-icon', '.ico'],
  ['image/vnd.microsoft.icon', '.ico'],
  ['font/woff2', '.woff2'],
  ['font/woff', '.woff'],
  ['font/ttf', '.ttf'],
  ['font/otf', '.otf'],
  ['application/font-woff2', '.woff2'],
  ['application/font-woff', '.woff'],
  ['application/x-font-ttf', '.ttf'],
  ['application/javascript', '.js'],
  ['text/javascript', '.js'],
  ['application/x-javascript', '.js'],
];

export type PublicUrlAsserter = (rawUrl: string) => Promise<URL>;

interface MirrorCacheEntry {
  meta: OfflineMirror;
  zipBuffer: Buffer;
  zip: JSZip;
}

const memoryCache = new Map<string, MirrorCacheEntry>();
const MAX_MEMORY_CACHE = 12;

export function guessExtension(urlStr: string, contentType: string): string {
  const ct = contentType.split(';')[0].trim().toLowerCase();
  for (const [prefix, ext] of EXT_BY_CONTENT_TYPE) {
    if (ct === prefix) return ext;
  }
  try {
    const pathname = new URL(urlStr).pathname;
    const ext = path.posix.extname(pathname).toLowerCase();
    if (ext && MIME_BY_EXT[ext] && ext !== '.js') return ext;
  } catch {
    // ignore
  }
  return '.bin';
}

export function decodeResponseText(bytes: Uint8Array, contentType: string): string {
  // Detect charset from HTTP Content-Type header or <meta charset="...">
  let charset = 'utf-8';
  const headerMatch = contentType.match(/charset\s*=\s*["']?([a-zA-Z0-9._-]+)/i);
  if (headerMatch) {
    charset = headerMatch[1].toLowerCase();
  } else {
    const probe = new TextDecoder('latin1').decode(bytes.slice(0, 1500));
    const metaMatch =
      probe.match(/<meta[^>]+charset=["']?\s*([a-zA-Z0-9._-]+)/i) ||
      probe.match(/content=["'][^"']*charset=([a-zA-Z0-9._-]+)/i);
    if (metaMatch) {
      charset = metaMatch[1].toLowerCase();
    }
  }

  // Map common aliases safely
  if (charset === 'shift_jis' || charset === 'sjis' || charset === 'windows-31j') {
    charset = 'shift-jis';
  }
  try {
    return new TextDecoder(charset, { fatal: false }).decode(bytes);
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
}

export async function fetchPublicBytesWithRedirects(
  initialUrl: string,
  assertPublicDestination: PublicUrlAsserter,
  maxBytes: number,
  accept = '*/*',
  maxRedirects = 4
): Promise<{ bytes: Uint8Array; finalUrl: string; contentType: string }> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const safeUrl = await assertPublicDestination(currentUrl);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const response = await fetch(safeUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 ChromeZenMirror/1.0',
          Accept: accept,
          'Accept-Language': 'en-US,en;q=0.9,ja;q=0.8',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) throw new Error('Redirect response missing location header.');
        currentUrl = new URL(location, safeUrl.toString()).toString();
        continue;
      }

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} from ${safeUrl.hostname}`);
      }

      const contentType = response.headers.get('content-type') ?? 'application/octet-stream';
      const reader = response.body?.getReader();
      if (!reader) {
        const arr = new Uint8Array(await response.arrayBuffer());
        return {
          bytes: arr.slice(0, maxBytes),
          finalUrl: safeUrl.toString(),
          contentType,
        };
      }

      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          throw new Error('Asset exceeds size limit.');
        }
        chunks.push(value);
      }

      const combined = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        combined.set(c, offset);
        offset += c.length;
      }
      return { bytes: combined, finalUrl: safeUrl.toString(), contentType };
    } finally {
      clearTimeout(timeout);
    }
  }

  throw new Error('Too many redirects.');
}

function stripUntrustedScripting(html: string): string {
  return html
    // Remove <script> tags and their content (also prevents untrusted execution inside mirror)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<script\b[^>]*\/>/gi, '')
    // Remove <meta http-equiv="refresh" / "content-security-policy"> so our headers & navigation remain intact
    .replace(/<meta\b[^>]*http-equiv=["']?(content-security-policy|refresh|x-frame-options)["']?[^>]*>/gi, '')
    // Remove <base> tags so relative rewritten asset URLs resolve inside our ZIP mirror
    .replace(/<base\b[^>]*>/gi, '')
    // Remove <noscript> wrappers so fallback content shows cleanly when scripting is off
    .replace(/<\/?noscript\b[^>]*>/gi, '')
    // Strip inline event handlers (onclick=, onload=, onerror=, etc.)
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    // Strip autofocus so sandboxed iframes never log autofocus warnings
    .replace(/\s+autofocus(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/gi, '')
    // Neutralize javascript: / vbscript: URIs in href/src/action
    .replace(/\b(href|src|action)\s*=\s*["']\s*(?:javascript|vbscript):[^"']*["']/gi, '$1="#"');
}

function resolveAbsoluteUrl(raw: string, baseUrl: string): string | null {
  const cleaned = decodeHtmlEntities(raw.trim());
  if (
    !cleaned ||
    cleaned.startsWith('#') ||
    cleaned.startsWith('data:') ||
    cleaned.startsWith('blob:') ||
    cleaned.startsWith('mailto:') ||
    cleaned.startsWith('tel:') ||
    cleaned.startsWith('javascript:')
  ) {
    return null;
  }
  try {
    const abs = new URL(cleaned, baseUrl).toString();
    return sanitizeHref(abs);
  } catch {
    return null;
  }
}

function extractTitle(html: string, fallback: string): string {
  const match = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (!match) return fallback;
  const decoded = decodeHtmlEntities(match[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  return decoded || fallback;
}

function makeRelativePath(fromFile: string, toFile: string): string {
  const fromDir = path.posix.dirname(fromFile);
  const rel = path.posix.relative(fromDir === '.' ? '' : fromDir, toFile);
  return rel || path.posix.basename(toFile);
}

/**
 * Rewrites CSS @import and url(...) references to mirrored local assets inside the ZIP.
 */
async function mirrorCssAssets(
  cssText: string,
  cssUrl: string,
  cssLocalPath: string,
  downloadAsset: (absUrl: string, accept: string, forceCss?: boolean) => Promise<string | null>,
  depth = 0
): Promise<string> {
  let updated = cssText;

  // 1. Recursively mirror CSS @import stylesheets (up to depth 3)
  if (depth < 3) {
    const importMatches = Array.from(
      updated.matchAll(/@import\s+(?:url\(\s*(["']?)([^"')]+)\1\s*\)|(["'])([^"']+)\3)\s*([^;]*);/gi)
    );
    for (const m of importMatches) {
      const raw = (m[2] || m[4] || '').trim();
      const abs = resolveAbsoluteUrl(raw, cssUrl);
      if (!abs) continue;
      const localPath = await downloadAsset(abs, 'text/css,*/*;q=0.1', true);
      if (localPath) {
        const rel = makeRelativePath(cssLocalPath, localPath);
        const media = (m[5] || '').trim();
        updated = updated.replace(m[0], media ? `@import url("${rel}") ${media};` : `@import url("${rel}");`);
      }
    }
  }

  // 2. Mirror fonts, background images, masks, and cursors referenced via url(...)
  const matches = Array.from(updated.matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi));
  const replacements = new Map<string, string>();

  for (const m of matches) {
    const raw = m[2].trim();
    if (!raw || raw.startsWith('data:') || raw.startsWith('#') || raw.startsWith('assets/') || raw.startsWith('../assets/')) {
      continue;
    }
    const abs = resolveAbsoluteUrl(raw, cssUrl);
    if (!abs || replacements.has(raw)) continue;
    const localPath = await downloadAsset(abs, 'image/*,font/*,*/*;q=0.5');
    if (localPath) {
      replacements.set(raw, makeRelativePath(cssLocalPath, localPath));
    }
  }

  for (const [raw, rel] of replacements) {
    updated = updated.split(raw).join(rel);
  }
  return updated;
}

/**
 * Builds a wget-style offline website mirror packaged as a real .zip file.
 * Preserves authentic HTML, CSS, images, icons, fonts, SVG, and rewritten links.
 */
export async function buildWebsiteZipMirror(
  rootUrl: string,
  depth: number,
  assertPublicDestination: PublicUrlAsserter
): Promise<OfflineMirror> {
  const safeDepth = Math.max(0, Math.min(1, Math.floor(depth)));
  const id = crypto.randomUUID();
  const zip = new JSZip();

  const assetUrlToPath = new Map<string, string>();
  const scriptUrlToPath = new Map<string, string>();
  const cssFiles = new Set<string>();
  const scriptFiles: string[] = [];
  let fontCount = 0;
  let imageCount = 0;
  const pageUrlToPath = new Map<string, string>();
  const manifestPages: MirrorManifestPage[] = [];
  let assetCounter = 0;
  let scriptCounter = 0;
  let totalBytes = 0;

  // Fetch helper for CSS, images, icons, fonts (deduplicated & capped)
  const downloadAsset = async (absUrl: string, accept: string, forceCss = false): Promise<string | null> => {
    const existing = assetUrlToPath.get(absUrl);
    if (existing) return existing;
    if (assetCounter >= MAX_ASSETS) return null;

    // Reserve slot before async fetch to prevent exceeding cap
    assetCounter += 1;
    const slot = assetCounter;
    try {
      const { bytes, finalUrl, contentType } = await fetchPublicBytesWithRedirects(
        absUrl,
        assertPublicDestination,
        MAX_ASSET_BYTES,
        accept,
        3
      );

      // Ignore HTML error pages pretending to be assets
      if (contentType.toLowerCase().includes('text/html')) {
        return null;
      }

      const ext = forceCss ? '.css' : guessExtension(finalUrl, contentType);
      const bucket =
        ext === '.css'
          ? 'assets/css'
          : ['.woff', '.woff2', '.ttf', '.otf'].includes(ext)
            ? 'assets/fonts'
            : ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.avif'].includes(ext)
              ? 'assets/images'
              : 'assets';
      const localPath = `${bucket}/asset_${slot}${ext}`;

      if (ext === '.css') {
        const cssRaw = decodeResponseText(bytes, contentType);
        const cssRewritten = await mirrorCssAssets(cssRaw, finalUrl, localPath, downloadAsset, 1);
        const buf = Buffer.from(cssRewritten, 'utf-8');
        zip.file(localPath, buf);
        cssFiles.add(localPath);
        totalBytes += buf.byteLength;
      } else {
        zip.file(localPath, bytes);
        if (bucket === 'assets/fonts') fontCount += 1;
        if (bucket === 'assets/images') imageCount += 1;
        totalBytes += bytes.byteLength;
      }

      assetUrlToPath.set(absUrl, localPath);
      assetUrlToPath.set(finalUrl, localPath);
      return localPath;
    } catch {
      return null;
    }
  };

  // Mirror external JavaScript files into scripts/ inside the downloadable ZIP archive (inert — never executed in Chrome Zen)
  const downloadScript = async (absUrl: string): Promise<string | null> => {
    const existing = scriptUrlToPath.get(absUrl);
    if (existing) return existing;
    if (scriptCounter >= MAX_SCRIPTS) return null;

    scriptCounter += 1;
    const slot = scriptCounter;
    try {
      const { bytes, finalUrl, contentType } = await fetchPublicBytesWithRedirects(
        absUrl,
        assertPublicDestination,
        MAX_SCRIPT_BYTES,
        'application/javascript,text/javascript,*/*;q=0.1',
        3
      );
      if (contentType.toLowerCase().includes('text/html')) {
        return null;
      }
      let baseName = `script_${slot}.js`;
      try {
        const rawName = path.posix.basename(new URL(finalUrl).pathname).replace(/[^a-zA-Z0-9._-]/g, '_');
        if (rawName && rawName.length <= 42) {
          baseName = rawName.endsWith('.js') || rawName.endsWith('.mjs') ? rawName : `${rawName}.js`;
          baseName = `${slot}_${baseName}`;
        }
      } catch {
        // fallback
      }
      const localPath = `scripts/${baseName}`;
      zip.file(localPath, bytes);
      totalBytes += bytes.byteLength;
      scriptUrlToPath.set(absUrl, localPath);
      scriptUrlToPath.set(finalUrl, localPath);
      scriptFiles.push(localPath);
      return localPath;
    } catch {
      return null;
    }
  };

  // Process a single HTML page (download requisites & rewrite URLs)
  const queue: Array<{ url: string; localPath: string }> = [{ url: rootUrl, localPath: 'index.html' }];
  pageUrlToPath.set(rootUrl, 'index.html');
  let rootTitle = rootUrl;
  let rootFinalUrl = rootUrl;
  const maxPages = safeDepth >= 1 ? MAX_PAGES_DEPTH_1 : 1;

  for (let i = 0; i < queue.length && manifestPages.length < maxPages; i++) {
    const task = queue[i];
    let fetched: { bytes: Uint8Array; finalUrl: string; contentType: string };
    try {
      fetched = await fetchPublicBytesWithRedirects(
        task.url,
        assertPublicDestination,
        MAX_HTML_BYTES,
        'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
        4
      );
    } catch (err) {
      if (i === 0) throw err;
      continue;
    }

    const finalUrl = fetched.finalUrl;
    const rawHtml = decodeResponseText(fetched.bytes, fetched.contentType);
    const pageTitle = extractTitle(rawHtml, new URL(finalUrl).hostname.replace(/^www\./, ''));
    if (i === 0) {
      rootTitle = pageTitle;
      rootFinalUrl = finalUrl;
      pageUrlToPath.set(finalUrl, task.localPath);
    }

    manifestPages.push({
      originalUrl: finalUrl,
      localPath: task.localPath,
      title: pageTitle,
    });

    // If depth=1 and we have room, enqueue same-origin links
    const rootOrigin = new URL(rootFinalUrl).origin;
    if (safeDepth >= 1 && queue.length < maxPages) {
      const linkMatches = Array.from(rawHtml.matchAll(/<a\b[^>]*href=["']([^"']+)["']/gi));
      for (const lm of linkMatches) {
        if (queue.length >= maxPages) break;
        const abs = resolveAbsoluteUrl(lm[1], finalUrl);
        if (!abs) continue;
        try {
          const parsed = new URL(abs);
          if (parsed.origin !== rootOrigin) continue;
          const cleanUrl = `${parsed.origin}${parsed.pathname}${parsed.search}`;
          if (pageUrlToPath.has(cleanUrl)) continue;
          // Skip likely binary downloads
          if (/\.(pdf|zip|gz|tar|mp4|mp3|png|jpg|jpeg|webp|gif|svg|ico)$/i.test(parsed.pathname)) {
            continue;
          }
          const pagePath = `pages/page_${queue.length}.html`;
          pageUrlToPath.set(cleanUrl, pagePath);
          queue.push({ url: cleanUrl, localPath: pagePath });
        } catch {
          // ignore invalid link
        }
      }
    }

    // Capture external and substantial inline <script> files into the ZIP archive BEFORE stripping execution tags
    for (const sm of rawHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      const attrs = sm[1];
      const inlineBody = sm[2].trim();
      const srcMatch = attrs.match(/\bsrc=(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
      const srcRaw = srcMatch ? (srcMatch[1] || srcMatch[2] || srcMatch[3] || '').trim() : '';
      if (srcRaw) {
        const abs = resolveAbsoluteUrl(srcRaw, finalUrl);
        if (abs) {
          await downloadScript(abs);
        }
      } else if (inlineBody.length >= 60 && scriptCounter < MAX_SCRIPTS) {
        scriptCounter += 1;
        const inlinePath = `scripts/inline_${scriptCounter}.js`;
        const buf = Buffer.from(inlineBody.slice(0, MAX_SCRIPT_BYTES), 'utf-8');
        zip.file(inlinePath, buf);
        scriptFiles.push(inlinePath);
        totalBytes += buf.byteLength;
      }
    }

    // Collect & fetch page requisites (stylesheets, preloaded styles, images, lazy data-src, icons)
    const htmlNoScripts = stripUntrustedScripting(rawHtml);

    // 1. Download <link rel="stylesheet|icon|shortcut icon|apple-touch-icon|preload[as=style]" href="...">
    const linkTagRe = /<link\b([^>]*)>/gi;
    const stylesheetUpdates: Array<[string, string]> = [];
    for (const m of htmlNoScripts.matchAll(linkTagRe)) {
      const attrs = m[1];
      const relMatch = attrs.match(/\brel=(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
      const hrefMatch = attrs.match(/\bhref=(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
      if (!relMatch || !hrefMatch) continue;
      const rel = (relMatch[1] || relMatch[2] || relMatch[3] || '').toLowerCase();
      const rawHref = hrefMatch[1] || hrefMatch[2] || hrefMatch[3] || '';
      const isPreloadStyle = rel.includes('preload') && /\bas=["']?style["']?/i.test(attrs);
      if (rel.includes('stylesheet') || isPreloadStyle || rel.includes('icon')) {
        const abs = resolveAbsoluteUrl(rawHref, finalUrl);
        if (!abs) continue;
        const isCss = rel.includes('stylesheet') || isPreloadStyle;
        const accept = isCss ? 'text/css,*/*;q=0.1' : 'image/*,*/*;q=0.5';
        const local = await downloadAsset(abs, accept, isCss);
        if (local) {
          stylesheetUpdates.push([rawHref, makeRelativePath(task.localPath, local)]);
        }
      }
    }

    // 2. Download <img src|data-src="..."> (promote lazy data-src when src is missing or placeholder)
    const imgUpdates: Array<[string, string]> = [];
    let promotedHtml = htmlNoScripts.replace(/<img\b([^>]*)>/gi, (full, attrs: string) => {
      const srcMatch = attrs.match(/\bsrc=(?:"([^"]+)"|'([^']+)')/i);
      const dataSrcMatch = attrs.match(/\bdata-src=(?:"([^"]+)"|'([^']+)')/i);
      const srcVal = srcMatch ? (srcMatch[1] || srcMatch[2] || '') : '';
      const dataSrcVal = dataSrcMatch ? (dataSrcMatch[1] || dataSrcMatch[2] || '') : '';
      if (dataSrcVal && (!srcVal || srcVal.startsWith('data:image/gif') || srcVal.startsWith('data:image/svg'))) {
        if (srcMatch) {
          return full.replace(srcMatch[0], `src="${dataSrcVal}"`);
        }
        return `<img src="${dataSrcVal}"${attrs}>`;
      }
      return full;
    });

    const imgRe = /<img\b[^>]*\bsrc=(?:"([^"]+)"|'([^']+)')[^>]*>/gi;
    for (const m of promotedHtml.matchAll(imgRe)) {
      const rawSrc = m[1] || m[2] || '';
      if (!rawSrc || rawSrc.startsWith('data:')) continue;
      const abs = resolveAbsoluteUrl(rawSrc, finalUrl);
      if (!abs) continue;
      const local = await downloadAsset(abs, 'image/*,*/*;q=0.5');
      if (local) {
        imgUpdates.push([rawSrc, makeRelativePath(task.localPath, local)]);
      }
    }

    // 3. Rewrite stylesheet & image URLs
    let rewrittenHtml = promotedHtml;
    for (const [raw, rel] of stylesheetUpdates) {
      rewrittenHtml = rewrittenHtml.split(`"${raw}"`).join(`"${rel}"`).split(`'${raw}'`).join(`'${rel}'`);
    }
    for (const [raw, rel] of imgUpdates) {
      rewrittenHtml = rewrittenHtml.split(`"${raw}"`).join(`"${rel}"`).split(`'${raw}'`).join(`'${rel}'`);
    }

    // 4. Rewrite inline <style> blocks (including @import and url(...))
    const styleBlocks = Array.from(rewrittenHtml.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi));
    for (const sb of styleBlocks) {
      const cssRewritten = await mirrorCssAssets(sb[1], finalUrl, task.localPath, downloadAsset, 0);
      if (cssRewritten !== sb[1]) {
        rewrittenHtml = rewrittenHtml.replace(sb[1], cssRewritten);
      }
    }

    // 4b. Rewrite inline style="background-image: url(...)" attributes
    const inlineStyleAttrs = Array.from(rewrittenHtml.matchAll(/\bstyle=(["'])([^"']*url\([^"']*)\1/gi));
    for (const isa of inlineStyleAttrs) {
      const cssRewritten = await mirrorCssAssets(isa[2], finalUrl, task.localPath, downloadAsset, 3);
      if (cssRewritten !== isa[2]) {
        rewrittenHtml = rewrittenHtml.replace(isa[2], cssRewritten);
      }
    }

    // 5. Rewrite <a href="..."> & <form action="..."> so mirrored pages work seamlessly and external links have absolute URLs
    rewrittenHtml = rewrittenHtml.replace(
      /\b(href|action)\s*=\s*(["'])([^"']+)\2/gi,
      (full, attr: string, quote: string, val: string) => {
        const lowerVal = val.trim().toLowerCase();
        if (
          lowerVal.startsWith('assets/') ||
          lowerVal.startsWith('pages/') ||
          lowerVal.startsWith('../assets/') ||
          lowerVal.startsWith('../pages/') ||
          lowerVal.startsWith('#') ||
          lowerVal.startsWith('data:') ||
          lowerVal.startsWith('mailto:') ||
          lowerVal.startsWith('tel:')
        ) {
          return full;
        }
        const abs = resolveAbsoluteUrl(val, finalUrl);
        if (!abs) return full;

        if (attr.toLowerCase() === 'href') {
          try {
            const parsed = new URL(abs);
            const clean = `${parsed.origin}${parsed.pathname}${parsed.search}`;
            const localPage = pageUrlToPath.get(clean);
            if (localPage) {
              return `${attr}=${quote}${makeRelativePath(task.localPath, localPage)}${quote}`;
            }
          } catch {
            // fallback to absolute url
          }
        }
        return `${attr}=${quote}${abs}${quote}`;
      }
    );

    // Strip srcset to avoid broken remote retina overrides pointing away from downloaded local images
    rewrittenHtml = rewrittenHtml.replace(/\s+srcset\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');

    // Add a tiny non-intrusive data attribute identifying the original URL for parent frame inspection
    const htmlBuf = Buffer.from(rewrittenHtml, 'utf-8');
    zip.file(task.localPath, htmlBuf);
    totalBytes += htmlBuf.byteLength;
  }

  let siteName = rootFinalUrl;
  try {
    siteName = new URL(rootFinalUrl).hostname.replace(/^www\./, '');
  } catch {
    // ignore
  }

  // Embed zen-manifest.json so exported ZIPs can be re-imported into Chrome Zen anytime
  const manifestMeta: OfflineMirror = {
    id,
    rootUrl: rootFinalUrl,
    title: rootTitle,
    siteName,
    entryPath: 'index.html',
    depth: safeDepth,
    pageCount: manifestPages.length,
    assetCount: assetUrlToPath.size,
    cssCount: cssFiles.size,
    jsCount: scriptFiles.length,
    fontCount,
    imageCount,
    cssFiles: Array.from(cssFiles),
    scriptFiles,
    totalBytes,
    zipBytes: 0,
    createdAt: Date.now(),
    pages: manifestPages,
    source: 'mirror',
  };

  zip.file('zen-manifest.json', JSON.stringify(manifestMeta, null, 2));

  const zipBuffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  manifestMeta.zipBytes = zipBuffer.byteLength;

  await saveMirrorToStore(id, manifestMeta, zipBuffer, zip);
  return manifestMeta;
}

export async function importWebsiteZipBuffer(zipBuffer: Buffer, fileName = 'imported-site.zip'): Promise<OfflineMirror> {
  if (zipBuffer.byteLength === 0) {
    throw new Error('The uploaded ZIP file is empty.');
  }
  if (zipBuffer.byteLength > MAX_ZIP_UPLOAD_BYTES) {
    throw new Error('ZIP file exceeds the 20 MB limit.');
  }

  const rawZip = await JSZip.loadAsync(zipBuffer);
  const safeZip = new JSZip();
  const entries = Object.values(rawZip.files).filter((f) => !f.dir);
  if (entries.length === 0) {
    throw new Error('The ZIP archive does not contain any files.');
  }
  if (entries.length > MAX_ZIP_FILES) {
    throw new Error(`ZIP archive contains too many files (max ${MAX_ZIP_FILES}).`);
  }

  let totalExtracted = 0;
  const htmlFiles: string[] = [];
  const cssFiles: string[] = [];
  const scriptFiles: string[] = [];
  let fontCount = 0;
  let imageCount = 0;
  let rawManifestText: string | null = null;

  for (const entry of entries) {
    const cleanPath = sanitizeZipPath(entry.name);
    if (!cleanPath) {
      throw new Error('ZIP archive contains an unsafe file path.');
    }
    const bytes = await entry.async('uint8array');
    totalExtracted += bytes.byteLength;
    if (totalExtracted > MAX_EXTRACTED_TOTAL_BYTES) {
      throw new Error('Extracted ZIP contents exceed the 40 MB safety limit.');
    }

    const ext = path.posix.extname(cleanPath).toLowerCase();
    if (cleanPath === 'zen-manifest.json') {
      rawManifestText = new TextDecoder('utf-8').decode(bytes);
      safeZip.file(cleanPath, bytes);
    } else if (ext === '.html' || ext === '.htm') {
      // Always strip untrusted executable scripts / handlers when rendering from any ZIP
      const cleaned = stripUntrustedScripting(new TextDecoder('utf-8', { fatal: false }).decode(bytes));
      safeZip.file(cleanPath, Buffer.from(cleaned, 'utf-8'));
      htmlFiles.push(cleanPath);
    } else if (ext === '.js' || ext === '.mjs') {
      // Preserve scripts inertly inside scripts/ for archive completeness & plain-text inspection (never executed)
      const baseName = path.posix.basename(cleanPath).replace(/[^a-zA-Z0-9._-]/g, '_');
      const inertPath = cleanPath.startsWith('scripts/') ? cleanPath : `scripts/${baseName}`;
      safeZip.file(inertPath, bytes);
      if (!scriptFiles.includes(inertPath)) scriptFiles.push(inertPath);
    } else {
      safeZip.file(cleanPath, bytes);
      if (ext === '.css') {
        cssFiles.push(cleanPath);
      } else if (['.woff', '.woff2', '.ttf', '.otf'].includes(ext)) {
        fontCount += 1;
      } else if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.avif'].includes(ext)) {
        imageCount += 1;
      }
    }
  }

  if (htmlFiles.length === 0) {
    throw new Error('No HTML files found inside this ZIP archive.');
  }

  // Pick entry HTML page (index.html preferred)
  htmlFiles.sort((a, b) => a.length - b.length);
  const entryPath =
    htmlFiles.find((p) => p.toLowerCase() === 'index.html') ??
    htmlFiles.find((p) => p.toLowerCase().endsWith('/index.html')) ??
    htmlFiles[0];

  const id = crypto.randomUUID();
  let title = fileName.replace(/\.zip$/i, '');
  let rootUrl = `zen://zip/${encodeURIComponent(fileName)}`;
  let siteName = 'Imported ZIP';

  if (rawManifestText) {
    try {
      const parsed = JSON.parse(rawManifestText) as Partial<OfflineMirror>;
      if (typeof parsed.title === 'string' && parsed.title.trim()) title = parsed.title.trim();
      if (typeof parsed.rootUrl === 'string' && sanitizeHref(parsed.rootUrl)) rootUrl = parsed.rootUrl;
      if (typeof parsed.siteName === 'string' && parsed.siteName.trim()) siteName = parsed.siteName.trim();
    } catch {
      // ignore invalid manifest json
    }
  } else {
    const entryContent = await safeZip.file(entryPath)?.async('string');
    if (entryContent) {
      title = extractTitle(entryContent, title);
    }
  }

  const pages: MirrorManifestPage[] = htmlFiles.slice(0, 30).map((p) => ({
    originalUrl: rootUrl,
    localPath: p,
    title: p,
  }));

  const meta: OfflineMirror = {
    id,
    rootUrl,
    title,
    siteName,
    entryPath,
    depth: 0,
    pageCount: htmlFiles.length,
    assetCount: Math.max(0, Object.keys(safeZip.files).length - htmlFiles.length - scriptFiles.length - 1),
    cssCount: cssFiles.length,
    jsCount: scriptFiles.length,
    fontCount,
    imageCount,
    cssFiles,
    scriptFiles,
    totalBytes: totalExtracted,
    zipBytes: zipBuffer.byteLength,
    createdAt: Date.now(),
    pages,
    source: 'imported-zip',
  };

  safeZip.file('zen-manifest.json', JSON.stringify(meta, null, 2));
  const sanitizedZipBuffer = await safeZip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  meta.zipBytes = sanitizedZipBuffer.byteLength;

  await saveMirrorToStore(id, meta, sanitizedZipBuffer, safeZip);
  return meta;
}

async function saveMirrorToStore(id: string, meta: OfflineMirror, zipBuffer: Buffer, zip: JSZip) {
  // Evict oldest memory cache entry if needed
  if (memoryCache.size >= MAX_MEMORY_CACHE) {
    const firstKey = memoryCache.keys().next().value;
    if (firstKey) memoryCache.delete(firstKey);
  }
  memoryCache.set(id, { meta, zipBuffer, zip });

  // Persist to OS temp directory with strict path confinement
  await fs.mkdir(MIRROR_STORE_DIR, { recursive: true });
  const zipPath = path.resolve(MIRROR_STORE_DIR, `${id}.zip`);
  const metaPath = path.resolve(MIRROR_STORE_DIR, `${id}.json`);
  if (!zipPath.startsWith(MIRROR_STORE_DIR + path.sep) || !metaPath.startsWith(MIRROR_STORE_DIR + path.sep)) {
    throw new Error('Invalid mirror storage path.');
  }
  await fs.writeFile(zipPath, zipBuffer);
  await fs.writeFile(metaPath, JSON.stringify(meta), 'utf-8');
}

export async function loadMirror(id: string): Promise<MirrorCacheEntry | null> {
  if (!isValidMirrorId(id)) return null;
  const cached = memoryCache.get(id);
  if (cached) return cached;

  const zipPath = path.resolve(MIRROR_STORE_DIR, `${id}.zip`);
  const metaPath = path.resolve(MIRROR_STORE_DIR, `${id}.json`);
  if (!zipPath.startsWith(MIRROR_STORE_DIR + path.sep) || !metaPath.startsWith(MIRROR_STORE_DIR + path.sep)) {
    return null;
  }

  try {
    const [zipBuffer, metaRaw] = await Promise.all([fs.readFile(zipPath), fs.readFile(metaPath, 'utf-8')]);
    const meta = JSON.parse(metaRaw) as OfflineMirror;
    const zip = await JSZip.loadAsync(zipBuffer);
    const entry = { meta, zipBuffer, zip };
    if (memoryCache.size >= MAX_MEMORY_CACHE) {
      const firstKey = memoryCache.keys().next().value;
      if (firstKey) memoryCache.delete(firstKey);
    }
    memoryCache.set(id, entry);
    return entry;
  } catch {
    return null;
  }
}

export async function deleteMirror(id: string): Promise<boolean> {
  if (!isValidMirrorId(id)) return false;
  memoryCache.delete(id);
  const zipPath = path.resolve(MIRROR_STORE_DIR, `${id}.zip`);
  const metaPath = path.resolve(MIRROR_STORE_DIR, `${id}.json`);
  if (!zipPath.startsWith(MIRROR_STORE_DIR + path.sep) || !metaPath.startsWith(MIRROR_STORE_DIR + path.sep)) {
    return false;
  }
  try {
    await Promise.allSettled([fs.unlink(zipPath), fs.unlink(metaPath)]);
    return true;
  } catch {
    return false;
  }
}

export async function listStoredMirrors(): Promise<OfflineMirror[]> {
  try {
    await fs.mkdir(MIRROR_STORE_DIR, { recursive: true });
    const files = await fs.readdir(MIRROR_STORE_DIR);
    const metas: OfflineMirror[] = [];
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const id = file.slice(0, -5);
      if (!isValidMirrorId(id)) continue;
      const fullPath = path.resolve(MIRROR_STORE_DIR, file);
      if (!fullPath.startsWith(MIRROR_STORE_DIR + path.sep)) continue;
      try {
        const raw = await fs.readFile(fullPath, 'utf-8');
        metas.push(JSON.parse(raw) as OfflineMirror);
      } catch {
        // skip corrupted meta
      }
    }
    return metas.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export interface MirrorPageBundle {
  id: string;
  pagePath: string;
  title: string;
  rootUrl: string;
  bodyStyle: string;
  bodyClass: string;
  styles: string[];
  bodyHtml: string;
  pages: MirrorManifestPage[];
  cssCount: number;
  jsCount: number;
  fontCount: number;
  imageCount: number;
  cssFiles: string[];
  scriptFiles: string[];
}

export interface MirrorSourcePreview {
  path: string;
  contentType: string;
  text: string;
  bytes: number;
  truncated: boolean;
}

const ALLOWED_SOURCE_EXTS = new Set(['.css', '.js', '.mjs', '.html', '.htm', '.json', '.txt', '.svg']);
const MAX_SOURCE_PREVIEW_BYTES = 250_000;

/**
 * Safely reads a single text-based file (CSS, JS, HTML, JSON, etc.) from inside a mirror ZIP
 * strictly for read-only plain-text inspection — never executed.
 */
export async function readMirrorSourceFile(
  entry: MirrorCacheEntry,
  requestedPath: string
): Promise<MirrorSourcePreview | null> {
  const cleanPath = sanitizeZipPath(requestedPath);
  if (!cleanPath) return null;
  const ext = path.posix.extname(cleanPath).toLowerCase();
  if (!ALLOWED_SOURCE_EXTS.has(ext)) return null;

  const file = entry.zip.file(cleanPath);
  if (!file || file.dir) return null;

  const buf = await file.async('nodebuffer');
  const truncated = buf.byteLength > MAX_SOURCE_PREVIEW_BYTES;
  const slice = truncated ? buf.subarray(0, MAX_SOURCE_PREVIEW_BYTES) : buf;
  const text = new TextDecoder('utf-8', { fatal: false }).decode(slice);
  const contentType = MIME_BY_EXT[ext] ?? 'text/plain; charset=utf-8';

  return {
    path: cleanPath,
    contentType,
    text,
    bytes: buf.byteLength,
    truncated,
  };
}

function resolveZipRelative(baseFile: string, rawRef: string): string | null {
  const cleaned = decodeHtmlEntities(rawRef.trim()).split('#')[0].split('?')[0];
  if (
    !cleaned ||
    cleaned.startsWith('data:') ||
    cleaned.startsWith('blob:') ||
    cleaned.startsWith('http://') ||
    cleaned.startsWith('https://') ||
    cleaned.startsWith('//')
  ) {
    return null;
  }
  const baseDir = path.posix.dirname(baseFile);
  const joined = path.posix.normalize(
    baseDir === '.' || cleaned.startsWith('/') ? cleaned : `${baseDir}/${cleaned}`
  );
  return sanitizeZipPath(joined);
}

async function readZipAssetAsDataUrl(zip: JSZip, assetPath: string): Promise<string | null> {
  const file = zip.file(assetPath);
  if (!file || file.dir) return null;
  const ext = path.posix.extname(assetPath).toLowerCase();
  if (ext === '.js' || ext === '.mjs' || ext === '.html' || ext === '.htm') return null;
  const mime = (MIME_BY_EXT[ext] ?? 'application/octet-stream').split(';')[0];
  const bytes = await file.async('nodebuffer');
  // Skip absurdly large single inline blobs (> 2 MB)
  if (bytes.byteLength > 2_000_000) return null;
  return `data:${mime};base64,${bytes.toString('base64')}`;
}

async function inlineCssAssetUrls(
  zip: JSZip,
  cssText: string,
  cssFilePath: string,
  visited = new Set<string>(),
  depth = 0
): Promise<string> {
  let out = cssText;

  // 1. Recursively inline local @import stylesheets stored inside the ZIP archive
  if (depth < 3) {
    const importMatches = Array.from(
      out.matchAll(/@import\s+(?:url\(\s*(["']?)([^"')]+)\1\s*\)|(["'])([^"']+)\3)\s*([^;]*);/gi)
    );
    for (const m of importMatches) {
      const raw = (m[2] || m[4] || '').trim();
      const media = (m[5] || '').trim();
      const relPath = resolveZipRelative(cssFilePath, raw);
      if (relPath && !visited.has(relPath)) {
        const importedFile = zip.file(relPath);
        if (importedFile && !importedFile.dir) {
          visited.add(relPath);
          const importedText = await importedFile.async('string');
          const inlined = await inlineCssAssetUrls(zip, importedText, relPath, visited, depth + 1);
          const wrapped = media ? `@media ${media} {\n${inlined}\n}` : inlined;
          out = out.replace(m[0], wrapped);
          continue;
        }
      }
      // Neutralize unresolved / external @import rules so nothing leaks outside the mirror
      out = out.replace(m[0], '');
    }
  } else {
    out = out.replace(/@import\s+(?:url\([^)]*\)|["'][^"']*["'])[^;]*;/gi, '');
  }

  // 2. Inline local url(...) assets (fonts, background images, masks, cursors) as data: URIs
  const matches = Array.from(out.matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi));
  const replacements = new Map<string, string>();
  for (const m of matches) {
    const raw = m[2];
    if (replacements.has(raw)) continue;
    const relPath = resolveZipRelative(cssFilePath, raw);
    if (!relPath) continue;
    const dataUrl = await readZipAssetAsDataUrl(zip, relPath);
    if (dataUrl) {
      replacements.set(raw, dataUrl);
    }
  }
  for (const [raw, dataUrl] of replacements) {
    out = out.split(raw).join(dataUrl);
  }

  // Neutralize legacy IE expression()
  return out.replace(/expression\s*\([^)]*\)/gi, 'none');
}

/**
 * Packages a single mirrored HTML page from the ZIP together with all of its
 * CSS stylesheets (including nested @imports) and base64-inlined local assets so
 * the client can render the real website visually inside an isolated Shadow DOM
 * with ZERO <iframe> elements.
 */
export async function buildMirrorPageBundle(
  entry: MirrorCacheEntry,
  requestedPath?: string
): Promise<MirrorPageBundle> {
  const targetPath = sanitizeZipPath(requestedPath || entry.meta.entryPath) || entry.meta.entryPath;
  const htmlFile = entry.zip.file(targetPath) ?? entry.zip.file(entry.meta.entryPath);
  if (!htmlFile || htmlFile.dir) {
    throw new Error('Requested page was not found inside the website archive.');
  }

  const rawHtml = await htmlFile.async('string');
  const html = stripUntrustedScripting(rawHtml);
  const title = extractTitle(html, entry.meta.title);

  const styles: string[] = [];
  const visitedCss = new Set<string>();

  // 1. Collect linked stylesheets stored in the ZIP (including preloaded styles)
  for (const m of html.matchAll(/<link\b([^>]*)>/gi)) {
    const attrs = m[1];
    const isStylesheet = /\brel=(?:"[^"]*stylesheet[^"]*"|'[^']*stylesheet[^']*'|stylesheet\b)/i.test(attrs);
    const isPreloadStyle =
      /\brel=(?:"[^"]*preload[^"]*"|'[^']*preload[^']*'|preload\b)/i.test(attrs) &&
      /\bas=["']?style["']?/i.test(attrs);
    if (!isStylesheet && !isPreloadStyle) continue;
    const hrefMatch = attrs.match(/\bhref=(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    if (!hrefMatch) continue;
    const rawHref = hrefMatch[1] || hrefMatch[2] || hrefMatch[3] || '';
    const cssPath = resolveZipRelative(targetPath, rawHref);
    if (!cssPath || visitedCss.has(cssPath)) continue;
    const cssFile = entry.zip.file(cssPath);
    if (!cssFile || cssFile.dir) continue;
    visitedCss.add(cssPath);
    const cssText = await cssFile.async('string');
    styles.push(await inlineCssAssetUrls(entry.zip, cssText, cssPath, visitedCss, 0));
  }

  // 2. Collect inline <style> blocks
  for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    styles.push(await inlineCssAssetUrls(entry.zip, m[1], targetPath, visitedCss, 0));
  }

  // 3. Extract <body> tag attributes and inner markup
  const bodyOpenMatch = html.match(/<body\b([^>]*)>/i);
  const bodyFullMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const bodyAttrs = bodyOpenMatch ? bodyOpenMatch[1] : '';
  const bodyStyle = (bodyAttrs.match(/\bstyle=["']([^"']*)["']/i)?.[1] ?? '').trim();
  const bodyClass = (bodyAttrs.match(/\bclass=["']([^"']*)["']/i)?.[1] ?? '').trim();

  let bodyHtml = bodyFullMatch ? bodyFullMatch[1] : html;
  // Remove inline <style> from body since we already extracted and scoped them above
  bodyHtml = bodyHtml.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');

  // 4. Inline local <img src="..."> and inline style url(...) references from the ZIP as data: URIs
  const srcMatches = Array.from(bodyHtml.matchAll(/\bsrc=(["'])([^"']+)\1/gi));
  const srcReplacements = new Map<string, string>();
  for (const m of srcMatches) {
    const raw = m[2];
    if (srcReplacements.has(raw)) continue;
    const assetPath = resolveZipRelative(targetPath, raw);
    if (!assetPath) continue;
    const dataUrl = await readZipAssetAsDataUrl(entry.zip, assetPath);
    if (dataUrl) {
      srcReplacements.set(raw, dataUrl);
    }
  }
  for (const [raw, dataUrl] of srcReplacements) {
    bodyHtml = bodyHtml.split(`"${raw}"`).join(`"${dataUrl}"`).split(`'${raw}'`).join(`'${dataUrl}'`);
  }

  bodyHtml = await inlineCssAssetUrls(entry.zip, bodyHtml, targetPath, visitedCss, 3);

  const cssFiles = entry.meta.cssFiles ?? Object.keys(entry.zip.files).filter((k) => k.endsWith('.css'));
  const scriptFiles =
    entry.meta.scriptFiles ?? Object.keys(entry.zip.files).filter((k) => k.endsWith('.js') || k.endsWith('.mjs'));

  return {
    id: entry.meta.id,
    pagePath: targetPath,
    title,
    rootUrl: entry.meta.rootUrl,
    bodyStyle,
    bodyClass,
    styles,
    bodyHtml,
    pages: entry.meta.pages,
    cssCount: entry.meta.cssCount ?? cssFiles.length,
    jsCount: entry.meta.jsCount ?? scriptFiles.length,
    fontCount: entry.meta.fontCount ?? 0,
    imageCount: entry.meta.imageCount ?? 0,
    cssFiles,
    scriptFiles,
  };
}
