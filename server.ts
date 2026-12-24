import express from 'express';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import {
  decodeHtmlEntities,
  isPrivateIp,
  isSafeExternalUrl,
  isValidMirrorId,
  isValidVmTransferId,
  estimateReadingMinutes,
  normalizeSearchImageUrl,
  parseDuckDuckGoHtmlResults,
  parseOpenverseImageResults,
  parseWikipediaImagePages,
  sanitizeHref,
  sanitizeTransferFilename,
  sanitizeZipPath,
  truncateSnippet,
} from './src/utils/browserLogic.ts';
import {
  MIME_BY_EXT,
  buildMirrorPageBundle,
  buildWebsiteZipMirror,
  decodeResponseText,
  deleteMirror,
  importWebsiteZipBuffer,
  listStoredMirrors,
  loadMirror,
  readMirrorSourceFile,
} from './src/server/mirrorEngine.ts';
import {
  attachVmWebSocketServer,
  createVmSession,
  destroyVmSession,
  getVmCapabilities,
  getVmDownloadFile,
  shutdownAllVmSessions,
  stageVmUploadFile,
} from './src/server/puppeteerVm.ts';
import type { RenderedBlock, RenderedPage, SearchImageItem, SearchResultItem } from './src/types.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProduction = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || 3000;

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\[\s*edit\s*\]/gi, '')
    .replace(/\s+\[\d+\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseHtmlToRenderedPage(rawHtml: string, finalUrl: string): RenderedPage {
  let working = rawHtml;

  // Count stripped distraction elements before removing them
  const scriptMatches = working.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) ?? [];
  const mediaMatches = working.match(/<(video|audio|iframe)\b[^>]*>/gi) ?? [];
  const overlayMatches = working.match(/<(dialog|aside)\b[^>]*>|class=["'][^"']*(modal|popup|cookie|banner|newsletter|overlay)[^"']*["']/gi) ?? [];
  const adMatches = working.match(/class=["'][^"']*\b(ad|ads|advert|sponsored|promo|sidebar)\b[^"']*["']/gi) ?? [];

  // Extract metadata before stripping head
  const titleMatch = working.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const metaDescMatch =
    working.match(/<meta\b[^>]*name=["']description["'][^>]*content=["']([^"']+)["'][^>]*>/i) ||
    working.match(/<meta\b[^>]*property=["']og:description["'][^>]*content=["']([^"']+)["'][^>]*>/i);
  const ogSiteMatch = working.match(/<meta\b[^>]*property=["']og:site_name["'][^>]*content=["']([^"']+)["'][^>]*>/i);
  const authorMatch = working.match(/<meta\b[^>]*name=["']author["'][^>]*content=["']([^"']+)["'][^>]*>/i);

  // Strip scripts, styles, noscript, svg, iframes, nav, footer, aside, forms
  working = working
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg|canvas|video|audio|iframe|object|embed|template|header|footer|nav|aside|form|button)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');

  // Prefer <article> or <main> content if present and substantial
  const articleMatch = working.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  const mainMatch = working.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  const bodyMatch = working.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);

  let contentHtml = bodyMatch ? bodyMatch[1] : working;
  if (articleMatch && stripTags(articleMatch[1]).length > 220) {
    contentHtml = articleMatch[1];
  } else if (mainMatch && stripTags(mainMatch[1]).length > 220) {
    contentHtml = mainMatch[1];
  }

  // Extract safe outbound links (http/https only)
  const links: Array<{ text: string; href: string }> = [];
  const seenHrefs = new Set<string>();
  const linkRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let linkMatch: RegExpExecArray | null;
  while ((linkMatch = linkRegex.exec(contentHtml)) !== null && links.length < 18) {
    const rawHref = decodeHtmlEntities(linkMatch[1].trim());
    const text = stripTags(linkMatch[2]);
    if (!text || text.length < 3 || text.length > 120) continue;
    try {
      const resolved = new URL(rawHref, finalUrl).toString();
      const safe = sanitizeHref(resolved);
      if (safe && !seenHrefs.has(safe)) {
        seenHrefs.add(safe);
        links.push({ text, href: safe });
      }
    } catch {
      // skip invalid relative link
    }
  }

  // Extract structured readable blocks (zero raw HTML sent to client)
  const blocks: RenderedBlock[] = [];
  const blockRegex = /<(h1|h2|h3|h4|p|blockquote|ul|ol)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(contentHtml)) !== null && blocks.length < 120) {
    const tag = match[1].toLowerCase();
    const inner = match[2];

    if (tag === 'ul' || tag === 'ol') {
      const items: string[] = [];
      const liRegex = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
      let liMatch: RegExpExecArray | null;
      while ((liMatch = liRegex.exec(inner)) !== null && items.length < 25) {
        const txt = stripTags(liMatch[1]);
        if (txt.length >= 2) items.push(txt);
      }
      if (items.length > 0) {
        blocks.push({ type: 'list', text: '', items });
      }
    } else {
      const txt = stripTags(inner);
      if (!txt || txt.length < 2) continue;
      if (/^(references|external links|see also|further reading|citations|notes)$/i.test(txt)) {
        continue;
      }
      if (tag.startsWith('h')) {
        blocks.push({ type: 'heading', level: Number(tag[1]), text: txt });
      } else if (tag === 'blockquote') {
        blocks.push({ type: 'quote', text: txt });
      } else if (txt.length >= 24 || blocks.length < 4) {
        blocks.push({ type: 'paragraph', text: txt });
      }
    }
  }

  // Fallback for plain HTML pages with minimal semantic tags
  if (blocks.length === 0) {
    const plain = stripTags(contentHtml);
    if (plain) {
      const chunks = plain
        .split(/(?<=[.!?])\s+(?=[A-Z])/)
        .reduce<string[]>((acc, sentence) => {
          const last = acc[acc.length - 1];
          if (!last || last.length > 260) {
            acc.push(sentence);
          } else {
            acc[acc.length - 1] = `${last} ${sentence}`;
          }
          return acc;
        }, [])
        .slice(0, 40);
      for (const chunk of chunks) {
        blocks.push({ type: 'paragraph', text: chunk });
      }
    }
  }

  const wordCount = blocks.reduce((sum, b) => {
    const text = b.type === 'list' ? (b.items ?? []).join(' ') : b.text;
    return sum + text.split(/\s+/).filter(Boolean).length;
  }, 0);

  let hostName = finalUrl;
  try {
    hostName = new URL(finalUrl).hostname.replace(/^www\./, '');
  } catch {
    // ignore
  }

  return {
    url: finalUrl,
    title: titleMatch ? stripTags(titleMatch[1]) || hostName : hostName,
    siteName: ogSiteMatch ? decodeHtmlEntities(ogSiteMatch[1].trim()) : hostName,
    byline: authorMatch ? decodeHtmlEntities(authorMatch[1].trim()) : undefined,
    description: metaDescMatch ? decodeHtmlEntities(metaDescMatch[1].trim()) : undefined,
    wordCount,
    readingMinutes: estimateReadingMinutes(wordCount),
    strippedStats: {
      scriptsRemoved: scriptMatches.length,
      mediaBlocked: mediaMatches.length,
      overlaysRemoved: overlayMatches.length,
      adsRemoved: adMatches.length,
    },
    blocks,
    links,
    fetchedAt: Date.now(),
  };
}

/**
 * Resolves DNS and blocks private, loopback, link-local, or reserved targets.
 */
async function assertPublicDestination(rawUrl: string): Promise<URL> {
  const check = isSafeExternalUrl(rawUrl);
  if (!check.safe) {
    throw new Error(check.reason);
  }
  const hostname = check.url.hostname.replace(/^\[|\]$/g, '');

  // If not an IP literal, resolve DNS and inspect every address
  const isLiteral = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':');
  if (!isLiteral) {
    const addresses = await dns.lookup(hostname, { all: true });
    if (addresses.length === 0) {
      throw new Error('Could not resolve domain address.');
    }
    for (const addr of addresses) {
      if (isPrivateIp(addr.address)) {
        throw new Error('Destination resolves to a private or internal network address.');
      }
    }
  }

  return check.url;
}

async function fetchPublicHtmlWithRedirects(initialUrl: string, maxRedirects = 3): Promise<{ html: string; finalUrl: string; contentType: string }> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const safeUrl = await assertPublicDestination(currentUrl);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const response = await fetch(safeUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 ChromeZenReader/1.0',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) throw new Error('Redirect response missing location header.');
        currentUrl = new URL(location, safeUrl.toString()).toString();
        continue;
      }

      if (!response.ok) {
        throw new Error(`The website returned status ${response.status}.`);
      }

      const contentType = response.headers.get('content-type') ?? '';
      const lowerCt = contentType.toLowerCase();
      if (!lowerCt.includes('text/html') && !lowerCt.includes('application/xhtml') && !lowerCt.includes('text/plain')) {
        throw new Error('This link does not point to a readable web page.');
      }

      const reader = response.body?.getReader();
      if (!reader) {
        const arr = new Uint8Array(await response.arrayBuffer());
        return { html: decodeResponseText(arr, contentType), finalUrl: safeUrl.toString(), contentType: lowerCt };
      }

      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      const maxBytes = 1_500_000;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel();
            break;
          }
          chunks.push(value);
        }
      }

      const combined = new Uint8Array(totalBytes > maxBytes ? chunks.reduce((s, c) => s + c.length, 0) : totalBytes);
      let offset = 0;
      for (const c of chunks) {
        combined.set(c, offset);
        offset += c.length;
      }
      const html = decodeResponseText(combined, contentType);
      return { html, finalUrl: safeUrl.toString(), contentType: lowerCt };
    } finally {
      clearTimeout(timeout);
    }
  }

  throw new Error('Too many redirects while loading this page.');
}

const app = express();
app.use(express.json({ limit: '100kb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', webSearchEnabled: Boolean(ai), vm: getVmCapabilities() });
});

// Puppeteer Live VM status & session API
app.get('/api/vm/status', (_req, res) => {
  res.json(getVmCapabilities());
});

app.post('/api/vm/session', async (req, res) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const width = typeof req.body?.width === 'number' ? req.body.width : 1280;
  const height = typeof req.body?.height === 'number' ? req.body.height : 760;
  if (!rawUrl) {
    res.status(400).json({ error: 'Please provide a website URL for the Live VM.' });
    return;
  }
  try {
    const info = await createVmSession(rawUrl, width, height, assertPublicDestination);
    res.status(201).json({
      ...info,
      wsPath: `/api/vm/ws?sessionId=${info.sessionId}`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Could not launch Puppeteer Live VM.';
    const status = /private|local|valid web address|Only http/i.test(msg) ? 400 : 503;
    res.status(status).json({ error: msg });
  }
});

app.delete('/api/vm/session/:id', async (req, res) => {
  const { id } = req.params;
  if (!isValidMirrorId(id)) {
    res.status(400).json({ error: 'Invalid session ID.' });
    return;
  }
  const deleted = await destroyVmSession(id);
  res.json({ deleted });
});

// Stream a file downloaded inside the Puppeteer VM directly to the user's system browser
app.get('/api/vm/session/:id/download/:guid', (req, res) => {
  const { id, guid } = req.params;
  if (!isValidMirrorId(id) || !isValidVmTransferId(guid)) {
    res.status(400).json({ error: 'Invalid VM download identifier.' });
    return;
  }
  const entry = getVmDownloadFile(id, guid);
  if (!entry) {
    res.status(404).json({ error: 'VM download not found or expired.' });
    return;
  }

  const safeName = sanitizeTransferFilename(entry.filename, 'download');
  const asciiFallback = safeName.replace(/["\\;\r\n]/g, '_').replace(/[^\x20-\x7e]/g, '_') || 'download';
  const encodedStar = encodeURIComponent(safeName).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);

  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedStar}`
  );
  res.setHeader('Content-Length', String(entry.bytes));
  res.setHeader('Cache-Control', 'private, no-store');

  const stream = fs.createReadStream(entry.filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.status(404).json({ error: 'Download file could not be read.' });
    } else {
      res.end();
    }
  });
  stream.pipe(res);
});

// Stage & deliver file(s) picked from the user's OS file manager into the VM file chooser
app.post(
  '/api/vm/session/:id/upload/:requestId',
  express.raw({
    type: ['application/octet-stream', '*/*'],
    limit: '25mb',
  }),
  async (req, res) => {
    const { id, requestId } = req.params;
    if (!isValidMirrorId(id) || !isValidVmTransferId(requestId)) {
      res.status(400).json({ error: 'Invalid VM upload identifier.' });
      return;
    }

    const rawHeader = typeof req.headers['x-file-name'] === 'string' ? req.headers['x-file-name'] : 'upload.bin';
    const rawFilename = sanitizeTransferFilename(rawHeader, 'upload.bin');
    const finalize = req.query.finalize !== '0';
    const payload = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

    const result = await stageVmUploadFile(id, requestId, rawFilename, payload, finalize);
    if (!result.ok) {
      res.status(result.status || 400).json({ error: result.error || 'Could not import file into Live VM.' });
      return;
    }
    res.json({
      ok: true,
      finalized: result.finalized,
      fileCount: result.fileCount,
    });
  }
);

// Chrome Zen's own privacy-first open-web search engine (live public web + image indexes)
app.get('/api/search', async (req, res) => {
  const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!rawQuery) {
    res.status(400).json({ error: 'Please enter a search query.' });
    return;
  }
  const query = rawQuery.slice(0, 200);
  const byUrl = new Map<string, SearchResultItem>();
  const priorityImagesByUrl = new Map<string, SearchImageItem>();
  const generalImagesByUrl = new Map<string, SearchImageItem>();
  let summary = '';

  const addResult = (item: Omit<SearchResultItem, 'id'>, idPrefix: string) => {
    const existing = byUrl.get(item.url);
    if (existing) {
      if (!existing.imageUrl && item.imageUrl) {
        existing.imageUrl = item.imageUrl;
      }
      return;
    }
    if (byUrl.size >= 16) return;
    byUrl.set(item.url, {
      ...item,
      id: `${idPrefix}-${byUrl.size + 1}`,
    });
  };

  const priorityImageTitles = new Set<string>();
  const addImageTo = (
    target: Map<string, SearchImageItem>,
    img: Omit<SearchImageItem, 'id'>,
    customId?: string
  ) => {
    if (target.size >= 16) return;
    if (
      priorityImagesByUrl.has(img.imageUrl) ||
      generalImagesByUrl.has(img.imageUrl) ||
      priorityImagesByUrl.has(img.thumbnailUrl) ||
      generalImagesByUrl.has(img.thumbnailUrl)
    ) {
      return;
    }
    const normTitle = img.title.trim().toLowerCase();
    if (target === priorityImagesByUrl && normTitle && priorityImageTitles.has(normTitle)) {
      return;
    }
    if (target === priorityImagesByUrl && normTitle) {
      priorityImageTitles.add(normTitle);
    }
    target.set(img.imageUrl, {
      ...img,
      id: customId || `img-${priorityImagesByUrl.size + generalImagesByUrl.size + 1}`,
    });
  };

  // Primary Web: DuckDuckGo HTML index (best-effort when HTTP 200 non-challenge)
  const ddgHtmlTask = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    try {
      const endpoint = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
      const resp = await fetch(endpoint, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml;q=0.9',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      if (resp.status !== 200) return;
      const html = await resp.text();
      for (const hit of parseDuckDuckGoHtmlResults(html, 12)) {
        addResult(
          {
            title: hit.title,
            url: hit.url,
            domain: hit.domain,
            snippet: truncateSnippet(hit.snippet || hit.url, 220),
            source: 'web',
          },
          'web'
        );
      }
    } catch {
      // handled alongside parallel indexes
    } finally {
      clearTimeout(timer);
    }
  })();

  // Primary Images: Openverse public open-licensed image index
  const openverseTask = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const endpoint = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=14&mature=false`;
      const resp = await fetch(endpoint, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'ChromeZenBrowser/1.0 (https://chromezen.local; hello@chromezen.local)',
          Accept: 'application/json',
        },
      });
      if (!resp.ok) return;
      const json = await resp.json();
      for (const img of parseOpenverseImageResults(json, 12)) {
        const bucket = img.sourceName.toLowerCase().includes('wikimedia')
          ? priorityImagesByUrl
          : generalImagesByUrl;
        addImageTo(
          bucket,
          {
            title: img.title,
            thumbnailUrl: img.thumbnailUrl,
            imageUrl: img.imageUrl,
            sourceUrl: img.sourceUrl,
            sourceName: img.sourceName,
            width: img.width,
            height: img.height,
          },
          img.id
        );
      }
    } catch {
      // handled alongside Wikipedia thumbnails and Archive.org images
    } finally {
      clearTimeout(timer);
    }
  })();

  // Secondary Web + Thumbnails: Wikipedia pageimages + extracts generator, with opensearch fallback
  const wikiTask = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    try {
      const genUrl = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrlimit=8&prop=pageimages|extracts|info&piprop=thumbnail&pithumbsize=480&exintro=1&explaintext=1&exsentences=2&inprop=url&format=json&utf8=1`;
      const resp = await fetch(genUrl, {
        signal: controller.signal,
        headers: { 'User-Agent': 'ChromeZenBrowser/1.0 (https://chromezen.local; hello@chromezen.local) node-fetch' },
      });
      if (resp.ok) {
        const json = await resp.json();
        const pages = parseWikipediaImagePages(json, 8);
        for (const page of pages) {
          addResult(
            {
              title: page.title,
              url: page.url,
              domain: 'en.wikipedia.org',
              snippet: truncateSnippet(page.snippet || `Wikipedia entry for ${page.title}.`, 220),
              source: 'web',
              imageUrl: page.imageUrl,
            },
            'wiki'
          );
          if (page.imageUrl) {
            addImageTo(priorityImagesByUrl, {
              title: page.title,
              thumbnailUrl: page.imageUrl,
              imageUrl: page.imageUrl,
              sourceUrl: page.url,
              sourceName: 'Wikipedia',
              width: page.imageWidth,
              height: page.imageHeight,
            });
          }
        }
        if (pages.length > 0) return;
      }

      // Lightweight fallback via opensearch if generator=search returned empty
      const osUrl = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=8&namespace=0&format=json`;
      const osResp = await fetch(osUrl, {
        signal: controller.signal,
        headers: { 'User-Agent': 'ChromeZenBrowser/1.0 (https://chromezen.local; hello@chromezen.local) node-fetch' },
      });
      if (!osResp.ok) return;
      const osJson = (await osResp.json()) as [string?, string[]?, string[]?, string[]?];
      const titles = Array.isArray(osJson?.[1]) ? osJson[1] : [];
      const descs = Array.isArray(osJson?.[2]) ? osJson[2] : [];
      const urls = Array.isArray(osJson?.[3]) ? osJson[3] : [];
      for (let i = 0; i < titles.length; i++) {
        const safe = sanitizeHref(urls[i]);
        if (!safe || !titles[i]) continue;
        addResult(
          {
            title: titles[i],
            url: safe,
            domain: 'en.wikipedia.org',
            snippet: truncateSnippet(descs[i] || `Wikipedia article for ${titles[i]}`, 220),
            source: 'web',
          },
          'wiki-os'
        );
      }
    } catch {
      // handled cleanly by remaining sources / calm fallback
    } finally {
      clearTimeout(timer);
    }
  })();

  // Instant overview + related encyclopedia hits + topic image
  const ddgInstantTask = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    try {
      const endpoint = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_redirect=1&no_html=1&skip_disambig=1`;
      const resp = await fetch(endpoint, {
        signal: controller.signal,
        headers: { 'User-Agent': 'ChromeZenBrowser/1.0 (https://chromezen.local; hello@chromezen.local)' },
      });
      if (!resp.ok) return;
      const json = (await resp.json()) as {
        AbstractText?: string;
        AbstractURL?: string;
        Heading?: string;
        Image?: string;
        RelatedTopics?: Array<{
          Text?: string;
          FirstURL?: string;
          Icon?: { URL?: string };
          Topics?: Array<{ Text?: string; FirstURL?: string; Icon?: { URL?: string } }>;
        }>;
      };
      const mainImg = normalizeSearchImageUrl(json.Image, 'https://duckduckgo.com') ?? undefined;
      if (json.AbstractText?.trim()) {
        summary = json.AbstractText.trim();
        const safeAbstract = sanitizeHref(json.AbstractURL);
        if (safeAbstract) {
          let domain = 'web';
          try {
            domain = new URL(safeAbstract).hostname.replace(/^www\./, '');
          } catch {
            // ignore
          }
          addResult(
            {
              title: json.Heading?.trim() || query,
              url: safeAbstract,
              domain,
              snippet: truncateSnippet(summary, 220),
              source: 'web',
              imageUrl: mainImg,
            },
            'ddg-main'
          );
          if (mainImg) {
            addImageTo(priorityImagesByUrl, {
              title: json.Heading?.trim() || query,
              thumbnailUrl: mainImg,
              imageUrl: mainImg,
              sourceUrl: safeAbstract,
              sourceName: domain,
            });
          }
        }
      }
      for (const topic of json.RelatedTopics ?? []) {
        const entries = topic.Topics ? topic.Topics : [topic];
        for (const item of entries) {
          if (byUrl.size >= 16) break;
          if (!item.FirstURL || !item.Text) continue;
          const safe = sanitizeHref(item.FirstURL);
          if (!safe) continue;
          let domain = 'duckduckgo.com';
          try {
            domain = new URL(safe).hostname.replace(/^www\./, '');
          } catch {
            // ignore
          }
          const iconImg = normalizeSearchImageUrl(item.Icon?.URL, 'https://duckduckgo.com') ?? undefined;
          const titlePart = item.Text.split(' - ')[0]?.slice(0, 90) || domain;
          addResult(
            {
              title: titlePart,
              url: safe,
              domain,
              snippet: truncateSnippet(item.Text, 220),
              source: 'web',
              imageUrl: iconImg,
            },
            'ddg'
          );
          if (iconImg) {
            addImageTo(priorityImagesByUrl, {
              title: titlePart,
              thumbnailUrl: iconImg,
              imageUrl: iconImg,
              sourceUrl: safe,
              sourceName: domain,
            });
          }
        }
      }
    } catch {
      // handled below if empty
    } finally {
      clearTimeout(timer);
    }
  })();

  await Promise.allSettled([ddgHtmlTask, openverseTask, wikiTask, ddgInstantTask]);

  // Tertiary fallback: Archive.org public search index (with cover thumbnails)
  if (byUrl.size === 0 || priorityImagesByUrl.size + generalImagesByUrl.size === 0) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    try {
      const endpoint = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(query)}&output=json&rows=8&fl[]=identifier,title,description`;
      const resp = await fetch(endpoint, {
        signal: controller.signal,
        headers: { 'User-Agent': 'ChromeZenBrowser/1.0 (https://chromezen.local; hello@chromezen.local)' },
      });
      if (resp.ok) {
        const json = (await resp.json()) as {
          response?: {
            docs?: Array<{ identifier?: string; title?: string; description?: string | string[] }>;
          };
        };
        for (const doc of json.response?.docs ?? []) {
          if (!doc.identifier) continue;
          const safe = sanitizeHref(`https://archive.org/details/${encodeURIComponent(doc.identifier)}`);
          if (!safe) continue;
          const thumbUrl = normalizeSearchImageUrl(
            `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`
          );
          const title = String(doc.title || doc.identifier).slice(0, 120);
          const rawDesc = Array.isArray(doc.description) ? doc.description[0] : doc.description;
          if (byUrl.size < 16) {
            addResult(
              {
                title,
                url: safe,
                domain: 'archive.org',
                snippet: truncateSnippet(stripTags(String(rawDesc || 'Internet Archive public web record.')), 220),
                source: 'web',
                imageUrl: thumbUrl ?? undefined,
              },
              'archive'
            );
          }
          if (thumbUrl && priorityImagesByUrl.size + generalImagesByUrl.size < 16) {
            addImageTo(generalImagesByUrl, {
              title,
              thumbnailUrl: thumbUrl,
              imageUrl: thumbUrl,
              sourceUrl: safe,
              sourceName: 'archive.org',
            });
          }
        }
      }
    } catch {
      // ignore
    } finally {
      clearTimeout(timer);
    }
  }

  // Final calm grounded summary fallback if public web indexes returned 0 items and Gemini is configured
  if (byUrl.size === 0 && ai) {
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Give a calm, balanced 2-sentence neutral overview of: "${query}". No hype or emojis.`,
        tools: [{ type: 'google_search' }],
        store: false,
      });
      const text = (interaction.output_text ?? '').trim();
      if (text) {
        summary = text;
        addResult(
          {
            title: `Search DuckDuckGo for "${query}"`,
            url: `https://duckduckgo.com/?q=${encodeURIComponent(query)}`,
            domain: 'duckduckgo.com',
            snippet: text.slice(0, 220),
            source: 'web',
          },
          'search-link'
        );
      }
    } catch {
      // ignore
    }
  }

  const results = Array.from(byUrl.values()).slice(0, 16);
  const images = [
    ...Array.from(priorityImagesByUrl.values()),
    ...Array.from(generalImagesByUrl.values()),
  ].slice(0, 16);

  // Never emit HTTP 503 when upstream web indexes are temporarily rate-limited or empty:
  // return HTTP 200 with direct open-web search links and any cached/local matches.
  if (results.length === 0 && images.length === 0) {
    const encoded = encodeURIComponent(query);
    const fallbackResults: SearchResultItem[] = [
      {
        id: 'fallback-ddg',
        title: `Open "${query}" on DuckDuckGo`,
        url: `https://duckduckgo.com/?q=${encoded}`,
        domain: 'duckduckgo.com',
        snippet: 'Upstream web search APIs are currently busy. Open directly in DuckDuckGo via Live VM or Reader.',
        source: 'web',
      },
      {
        id: 'fallback-wiki',
        title: `Search "${query}" on Wikipedia`,
        url: `https://en.wikipedia.org/w/index.php?search=${encoded}`,
        domain: 'en.wikipedia.org',
        snippet: 'Browse encyclopedia articles and open-licensed images for this query.',
        source: 'web',
      },
      {
        id: 'fallback-openverse',
        title: `Browse "${query}" images on Openverse`,
        url: `https://openverse.org/search/image?q=${encoded}`,
        domain: 'openverse.org',
        snippet: 'Explore openly licensed photography and illustrations for this topic.',
        source: 'web',
      },
    ];
    res.json({
      query,
      summary,
      results: fallbackResults,
      images: [],
      source: 'local-fallback',
      notice:
        'Public web indexes were momentarily slow to respond. Direct open-web search links and local matches are shown below.',
    });
    return;
  }

  res.json({
    query,
    summary,
    results,
    images,
    source: 'web',
  });
});

// Optional calm web summary using Gemini Search grounding (honest error propagation)
app.get('/api/search/overview', async (req, res) => {
  const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!rawQuery) {
    res.status(400).json({ error: 'Please enter a search query.' });
    return;
  }
  if (!ai) {
    res.status(503).json({
      error: 'Search overview is not configured in this environment.',
      code: 'API_KEY_MISSING',
    });
    return;
  }
  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Give a calm, balanced 2-sentence neutral overview of: "${rawQuery.slice(0, 200)}". No hype or emojis.`,
      tools: [{ type: 'google_search' }],
      store: false,
    });
    res.json({ summary: (interaction.output_text ?? '').trim() });
  } catch (err) {
    const status = (err as { status?: number })?.status;
    const msg =
      status === 429
        ? 'Search overview quota has been reached. You can still browse all live web results below.'
        : status === 403 || status === 400
          ? 'Please check your API key configuration in Settings > Secrets.'
          : 'Search overview is temporarily unavailable.';
    res.status(status === 429 ? 429 : 502).json({ error: msg });
  }
});

async function tryRenderWikipediaArticle(rawUrl: string): Promise<RenderedPage | null> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  const match = parsed.hostname.match(/^([a-z]{2,3})\.wikipedia\.org$/i);
  if (!match || !parsed.pathname.startsWith('/wiki/')) return null;

  const lang = match[1].toLowerCase();
  const titleSlug = decodeURIComponent(parsed.pathname.slice('/wiki/'.length)).split('#')[0];
  if (!titleSlug) return null;

  const apiUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
    titleSlug
  )}&prop=extracts|description&explaintext=1&format=json&redirects=1&utf8=1`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const resp = await fetch(apiUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'ChromeZenBrowser/1.0 (https://chromezen.local; hello@chromezen.local) node-fetch' },
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as {
      query?: {
        pages?: Record<
          string,
          { missing?: boolean; title?: string; description?: string; extract?: string }
        >;
      };
    };
    const pages = Object.values(json.query?.pages ?? {});
    const page = pages[0];
    if (!page || page.missing || !page.extract?.trim()) return null;

    const blocks: RenderedBlock[] = [];
    const lines = page.extract.split(/\n+/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      const headingMatch = line.match(/^(=+)\s*(.*?)\s*\1$/);
      if (headingMatch) {
        const headingText = headingMatch[2].trim();
        if (/^(references|external links|see also|further reading|citations|notes)$/i.test(headingText)) {
          break;
        }
        blocks.push({
          type: 'heading',
          level: Math.min(4, Math.max(2, headingMatch[1].length)),
          text: headingText,
        });
      } else {
        blocks.push({ type: 'paragraph', text: line });
      }
      if (blocks.length >= 100) break;
    }

    const wordCount = blocks.reduce((s, b) => s + b.text.split(/\s+/).filter(Boolean).length, 0);
    return {
      url: rawUrl,
      title: page.title || titleSlug.replace(/_/g, ' '),
      siteName: `${lang}.wikipedia.org`,
      description: page.description,
      wordCount,
      readingMinutes: estimateReadingMinutes(wordCount),
      strippedStats: { scriptsRemoved: 0, mediaBlocked: 0, overlaysRemoved: 0, adsRemoved: 0 },
      blocks,
      links: [],
      fetchedAt: Date.now(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Safe Website Reader / Offline Snapshot Renderer endpoint
app.get('/api/render', async (req, res) => {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!rawUrl) {
    res.status(400).json({ error: 'Please provide a website URL to render.' });
    return;
  }

  try {
    const wikiPage = await tryRenderWikipediaArticle(rawUrl);
    if (wikiPage) {
      res.json(wikiPage);
      return;
    }

    const { html, finalUrl, contentType } = await fetchPublicHtmlWithRedirects(rawUrl);
    if (contentType.includes('text/plain')) {
      const paragraphs = html
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean)
        .slice(0, 80);
      const wordCount = html.split(/\s+/).filter(Boolean).length;
      const page: RenderedPage = {
        url: finalUrl,
        title: new URL(finalUrl).hostname,
        siteName: new URL(finalUrl).hostname,
        wordCount,
        readingMinutes: estimateReadingMinutes(wordCount),
        strippedStats: { scriptsRemoved: 0, mediaBlocked: 0, overlaysRemoved: 0, adsRemoved: 0 },
        blocks: paragraphs.map((text) => ({ type: 'paragraph', text })),
        links: [],
        fetchedAt: Date.now(),
      };
      res.json(page);
      return;
    }

    const page = parseHtmlToRenderedPage(html, finalUrl);
    res.json(page);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Could not render that website.';
    const status = /private|local|valid web address|Only http/i.test(msg) ? 400 : 502;
    res.status(status).json({ error: msg });
  }
});

// List stored wget-style website ZIP mirrors
app.get('/api/mirrors', async (_req, res) => {
  const mirrors = await listStoredMirrors();
  res.json({ mirrors });
});

// Capture any public website into a real downloadable ZIP mirror (like wget -p -k)
app.post('/api/mirror', async (req, res) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const depth = typeof req.body?.depth === 'number' ? req.body.depth : 0;
  const replaceId = typeof req.body?.replaceId === 'string' ? req.body.replaceId.trim() : '';
  if (!rawUrl) {
    res.status(400).json({ error: 'Please provide a website URL to mirror.' });
    return;
  }

  try {
    const meta = await buildWebsiteZipMirror(rawUrl, depth, assertPublicDestination);
    if (replaceId && isValidMirrorId(replaceId) && replaceId !== meta.id) {
      await deleteMirror(replaceId);
    }
    res.status(201).json({
      ...meta,
      api: {
        manifestUrl: `/api/mirror/${meta.id}/manifest`,
        bundleUrl: `/api/mirror/${meta.id}/bundle`,
        sourceUrl: `/api/mirror/${meta.id}/source`,
        downloadUrl: `/api/mirror/${meta.id}/download`,
        viewUrl: `/api/mirror/${meta.id}/view/${meta.entryPath}`,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Could not mirror that website into a ZIP archive.';
    const status = /private|local|valid web address|Only http/i.test(msg) ? 400 : 502;
    res.status(status).json({ error: msg });
  }
});

// Return the JSON manifest and REST URLs for a stored website mirror
app.get('/api/mirror/:id/manifest', async (req, res) => {
  const { id } = req.params;
  if (!isValidMirrorId(id)) {
    res.status(400).json({ error: 'Invalid mirror ID.' });
    return;
  }
  const entry = await loadMirror(id);
  if (!entry) {
    res.status(404).json({ error: 'Mirror archive not found.' });
    return;
  }
  res.json({
    ...entry.meta,
    api: {
      manifestUrl: `/api/mirror/${id}/manifest`,
      bundleUrl: `/api/mirror/${id}/bundle`,
      sourceUrl: `/api/mirror/${id}/source`,
      downloadUrl: `/api/mirror/${id}/download`,
      viewUrl: `/api/mirror/${id}/view/${entry.meta.entryPath}`,
    },
  });
});

// Return a self-contained HTML+CSS+base64 bundle for iframe-free Shadow DOM rendering
app.get('/api/mirror/:id/bundle', async (req, res) => {
  const { id } = req.params;
  if (!isValidMirrorId(id)) {
    res.status(400).json({ error: 'Invalid mirror ID.' });
    return;
  }
  const entry = await loadMirror(id);
  if (!entry) {
    res.status(404).json({ error: 'Mirror archive not found or expired. Click Refresh live copy to re-capture.' });
    return;
  }
  const requestedPath = typeof req.query.path === 'string' ? req.query.path : undefined;
  try {
    const bundle = await buildMirrorPageBundle(entry, requestedPath);
    res.json(bundle);
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Could not load mirrored page bundle.' });
  }
});

// Safely inspect mirrored CSS/JS/HTML source files as inert plain text (never executed)
app.get('/api/mirror/:id/source', async (req, res) => {
  const { id } = req.params;
  if (!isValidMirrorId(id)) {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(400).send('Invalid mirror ID.');
    return;
  }
  const requestedPath = typeof req.query.path === 'string' ? req.query.path.trim() : '';
  const cleanPath = sanitizeZipPath(requestedPath);
  if (!requestedPath || !cleanPath) {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(400).send('Invalid or unsafe file path.');
    return;
  }
  const entry = await loadMirror(id);
  if (!entry) {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(404).send('Mirror archive not found.');
    return;
  }
  const preview = await readMirrorSourceFile(entry, cleanPath);
  if (!preview) {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(404).send('Requested source file not found or file type not viewable.');
    return;
  }
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none';");
  res.setHeader('X-Source-Path', preview.path);
  res.setHeader('X-Source-Bytes', String(preview.bytes));
  res.setHeader('X-Source-Truncated', preview.truncated ? '1' : '0');
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.send(preview.text);
});

// Import an existing website .zip file for offline visual browsing inside Chrome Zen
app.post(
  '/api/mirror/import',
  express.raw({
    type: ['application/zip', 'application/x-zip-compressed', 'application/octet-stream'],
    limit: '20mb',
  }),
  async (req, res) => {
    const fileNameHeader = typeof req.headers['x-file-name'] === 'string' ? req.headers['x-file-name'] : 'site.zip';
    let safeName = 'site.zip';
    try {
      safeName = decodeURIComponent(fileNameHeader).replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 80) || 'site.zip';
    } catch {
      safeName = 'site.zip';
    }

    if (!Buffer.isBuffer(req.body) || req.body.byteLength === 0) {
      res.status(400).json({ error: 'Please upload a valid .zip file.' });
      return;
    }

    try {
      const meta = await importWebsiteZipBuffer(req.body, safeName);
      res.status(201).json(meta);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not import that ZIP archive.';
      res.status(400).json({ error: msg });
    }
  }
);

// Download the generated/imported ZIP archive
app.get('/api/mirror/:id/download', async (req, res) => {
  const { id } = req.params;
  if (!isValidMirrorId(id)) {
    res.status(400).json({ error: 'Invalid mirror ID.' });
    return;
  }
  const entry = await loadMirror(id);
  if (!entry) {
    res.status(404).json({ error: 'Mirror archive not found.' });
    return;
  }
  const slug = entry.meta.siteName.replace(/[^a-zA-Z0-9.-]/g, '_').slice(0, 50) || 'website';
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${slug}-mirror.zip"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(entry.zipBuffer);
});

// Delete a stored mirror archive
app.delete('/api/mirror/:id', async (req, res) => {
  const { id } = req.params;
  if (!isValidMirrorId(id)) {
    res.status(400).json({ error: 'Invalid mirror ID.' });
    return;
  }
  await deleteMirror(id);
  res.json({ deleted: true });
});

// Serve files directly from inside the mirrored ZIP archive with strict script-free isolation
app.get('/api/mirror/:id/view/*', async (req, res) => {
  const { id } = req.params;
  if (!isValidMirrorId(id)) {
    res.status(400).send('Invalid mirror ID.');
    return;
  }
  const entry = await loadMirror(id);
  if (!entry) {
    res.status(404).send('Website mirror not found or expired. Click Refresh live copy to re-capture.');
    return;
  }

  const rawWildcard = (req.params as Record<string, string>)[0] || entry.meta.entryPath;
  const decodedWildcard = (() => {
    try {
      return decodeURIComponent(rawWildcard);
    } catch {
      return rawWildcard;
    }
  })();

  const cleanPath = sanitizeZipPath(decodedWildcard || entry.meta.entryPath);
  if (!cleanPath) {
    res.status(400).send('Invalid archive path.');
    return;
  }

  const file = entry.zip.file(cleanPath);
  if (!file || file.dir) {
    res.status(404).send('File not found inside website archive.');
    return;
  }

  const ext = path.posix.extname(cleanPath).toLowerCase();
  // Never serve executable JavaScript from untrusted mirrors
  if (ext === '.js' || ext === '.mjs') {
    res.status(403).send('Scripts are disabled inside offline mirrors.');
    return;
  }

  const contentType = MIME_BY_EXT[ext] ?? 'application/octet-stream';
  const buffer = await file.async('nodebuffer');

  res.setHeader('Content-Type', contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self' data: blob:; style-src 'self' 'unsafe-inline' data: blob:; img-src 'self' data: blob:; font-src 'self' data: blob:; script-src 'none'; connect-src 'none'; object-src 'none'; frame-ancestors 'self';"
  );
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.send(buffer);
});

async function startServer() {
  // Never fall through to SPA HTML ("<!DOCTYPE ...") on missing /api endpoints or body-parser errors
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });
  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith('/api')) {
      const status = typeof (err as { status?: number })?.status === 'number' ? (err as { status: number }).status : 500;
      const msg = err instanceof Error ? err.message : 'Server error.';
      res.status(status).json({ error: msg });
      return;
    }
    next(err);
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  attachVmWebSocketServer(httpServer, assertPublicDestination);

  const shutdown = () => {
    void shutdownAllVmSessions().finally(() => process.exit(0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Chrome Zen running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Chrome Zen server:', err);
  process.exit(1);
});
