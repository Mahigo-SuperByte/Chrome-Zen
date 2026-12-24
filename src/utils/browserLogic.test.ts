import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyInput,
  decodeHtmlEntities,
  deriveTabTitle,
  enforceTabSanctuary,
  estimateReadingMinutes,
  formatBytes,
  getSearchQueryFromUrl,
  isPrivateIp,
  isSafeExternalUrl,
  isValidMirrorId,
  matchesFrictionDomain,
  paginateItems,
  pushTabHistory,
  sanitizeHref,
  sanitizeZipPath,
  shouldAutoFallbackToVm,
  stepTabHistory,
  encodeVmPcmPacket,
  decodeVmPcmPacket,
  hasNonSilentPcm16,
  sanitizeTransferFilename,
  isValidVmTransferId,
  parseJsonBody,
  DEFAULT_FRICTION_DOMAINS,
} from './browserLogic';
import type { Tab } from '../types';

function makeTab(id: string, url: string, lastActive: number): Tab {
  return {
    id,
    url,
    title: deriveTabTitle(url),
    createdAt: lastActive,
    lastActive,
    history: [url],
    historyIndex: 0,
  };
}

test('classifyInput routes zen URLs, domains, full URLs, and searches', () => {
  assert.equal(classifyInput('zen://newtab'), 'zen://newtab');
  assert.equal(classifyInput('https://example.org/post'), 'https://example.org/post');
  assert.equal(classifyInput('wikipedia.org/wiki/Zen'), 'https://wikipedia.org/wiki/Zen');
  assert.equal(classifyInput('calm technology'), 'zen://search?q=calm%20technology');
  assert.equal(classifyInput('javascript:alert(1)'), 'zen://search?q=javascript%3Aalert(1)');
  assert.equal(classifyInput('   '), 'zen://newtab');
});

test('getSearchQueryFromUrl extracts trimmed search query', () => {
  assert.equal(getSearchQueryFromUrl('zen://search?q=digital%20minimalism'), 'digital minimalism');
  assert.equal(getSearchQueryFromUrl('zen://newtab'), '');
});

test('matchesFrictionDomain catches exact and subdomain high-stress hosts', () => {
  assert.equal(matchesFrictionDomain('https://www.reddit.com/r/all', DEFAULT_FRICTION_DOMAINS), 'reddit.com');
  assert.equal(matchesFrictionDomain('https://old.reddit.com/r/news', DEFAULT_FRICTION_DOMAINS), 'old.reddit.com');
  assert.equal(matchesFrictionDomain('https://x.com/home', DEFAULT_FRICTION_DOMAINS), 'x.com');
  assert.equal(matchesFrictionDomain('https://example.com', DEFAULT_FRICTION_DOMAINS), null);
  assert.equal(matchesFrictionDomain('zen://library', DEFAULT_FRICTION_DOMAINS), null);
});

test('enforceTabSanctuary keeps max 5 tabs and archives oldest inactive tab', () => {
  const initial: Tab[] = [
    makeTab('1', 'zen://archive', 100),
    makeTab('2', 'zen://library', 200),
    makeTab('3', 'zen://journal', 50), // oldest
    makeTab('4', 'zen://philosophy', 400),
    makeTab('5', 'zen://newtab', 500),
  ];

  const incoming = makeTab('6', 'zen://meditation', 600);
  const { nextTabs, archivedTab } = enforceTabSanctuary(initial, incoming, '5', 5);

  assert.equal(nextTabs.length, 5);
  assert.equal(archivedTab?.id, '3');
  assert.equal(archivedTab?.isArchived, true);
  assert.ok(nextTabs.some((t) => t.id === '6'));
  assert.ok(!nextTabs.some((t) => t.id === '3'));
});

test('enforceTabSanctuary preserves active tab even if it is oldest', () => {
  const initial: Tab[] = [
    makeTab('1', 'zen://archive', 10), // oldest but currently active
    makeTab('2', 'zen://library', 20), // next oldest inactive
    makeTab('3', 'zen://journal', 30),
    makeTab('4', 'zen://philosophy', 40),
    makeTab('5', 'zen://newtab', 50),
  ];
  const incoming = makeTab('6', 'zen://offline', 60);
  const { nextTabs, archivedTab } = enforceTabSanctuary(initial, incoming, '1', 5);

  assert.equal(archivedTab?.id, '2');
  assert.ok(nextTabs.some((t) => t.id === '1'));
});

test('paginateItems breaks lists into discrete clamped pages', () => {
  const items = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
  const p1 = paginateItems(items, 1, 4);
  assert.deepEqual(p1.items, ['a', 'b', 'c', 'd']);
  assert.equal(p1.totalPages, 3);
  assert.equal(p1.isFirstPage, true);
  assert.equal(p1.isLastPage, false);

  const p3 = paginateItems(items, 99, 4);
  assert.equal(p3.page, 3);
  assert.deepEqual(p3.items, ['i']);
  assert.equal(p3.isLastPage, true);

  const empty = paginateItems([], 1, 4);
  assert.equal(empty.totalPages, 1);
  assert.equal(empty.items.length, 0);
});

test('pushTabHistory and stepTabHistory manage real back/forward navigation', () => {
  let tab = makeTab('1', 'zen://newtab', 100);
  tab = pushTabHistory(tab, 'zen://library');
  tab = pushTabHistory(tab, 'zen://journal');
  assert.equal(tab.historyIndex, 2);
  assert.equal(tab.url, 'zen://journal');

  tab = stepTabHistory(tab, -1);
  assert.equal(tab.url, 'zen://library');
  assert.equal(tab.historyIndex, 1);

  // Branching trims forward history
  tab = pushTabHistory(tab, 'zen://philosophy');
  assert.deepEqual(tab.history, ['zen://newtab', 'zen://library', 'zen://philosophy']);
  assert.equal(tab.historyIndex, 2);

  // Forward at end is a no-op
  assert.equal(stepTabHistory(tab, 1).url, 'zen://philosophy');
});

test('isPrivateIp and isSafeExternalUrl block private, loopback, and metadata addresses', () => {
  assert.equal(isPrivateIp('127.0.0.1'), true);
  assert.equal(isPrivateIp('10.0.0.5'), true);
  assert.equal(isPrivateIp('172.16.0.1'), true);
  assert.equal(isPrivateIp('192.168.1.10'), true);
  assert.equal(isPrivateIp('169.254.169.254'), true);
  assert.equal(isPrivateIp('::1'), true);
  assert.equal(isPrivateIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateIp('93.184.216.34'), false);

  assert.equal(isSafeExternalUrl('http://localhost:3000').safe, false);
  assert.equal(isSafeExternalUrl('http://169.254.169.254/latest/meta-data/').safe, false);
  assert.equal(isSafeExternalUrl('file:///etc/passwd').safe, false);
  assert.equal(isSafeExternalUrl('javascript:alert(1)').safe, false);
  assert.equal(isSafeExternalUrl('https://en.wikipedia.org/wiki/Mindfulness').safe, true);
});

test('estimateReadingMinutes and sanitizeHref behave safely', () => {
  assert.equal(estimateReadingMinutes(0), 1);
  assert.equal(estimateReadingMinutes(440), 2);
  assert.equal(sanitizeHref('https://example.com'), 'https://example.com/');
  assert.equal(sanitizeHref('javascript:void(0)'), null);
  assert.equal(sanitizeHref('data:text/html,<script>alert(1)</script>'), null);
});

test('sanitizeZipPath rejects traversal and normalizes valid archive entries', () => {
  assert.equal(sanitizeZipPath('index.html'), 'index.html');
  assert.equal(sanitizeZipPath('/assets/style.css'), 'assets/style.css');
  assert.equal(sanitizeZipPath('../etc/passwd'), null);
  assert.equal(sanitizeZipPath('assets/../../secret.txt'), null);
  assert.equal(sanitizeZipPath('C:\\windows\\system32\\cmd.exe'), null);
  assert.equal(sanitizeZipPath('foo\0bar.html'), null);
  assert.equal(sanitizeZipPath('assets/'), null);
});

test('isValidMirrorId accepts UUIDs and rejects traversal strings', () => {
  assert.equal(isValidMirrorId('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(isValidMirrorId('../etc/passwd'), false);
  assert.equal(isValidMirrorId('not-a-uuid'), false);
});

test('decodeHtmlEntities decodes copyright, symbols, and numeric entities', () => {
  assert.equal(decodeHtmlEntities('&copy; 2026 &mdash; &#12371;&#12435;'), '© 2026 — こん');
  assert.equal(decodeHtmlEntities('&amp;&lt;&gt;&quot;&apos;'), '&<>"\'');
  assert.equal(decodeHtmlEntities('&#xA5;100 &middot; Zen&trade;'), '¥100 · Zen™');
});

test('formatBytes outputs compact sizes', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(1572864), '1.50 MB');
});

test('shouldAutoFallbackToVm routes interactive SPAs, YouTube, Google, and empty shells to Puppeteer Live VM', () => {
  assert.equal(shouldAutoFallbackToVm('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), true);
  assert.equal(shouldAutoFallbackToVm('https://youtu.be/dQw4w9WgXcQ'), true);
  assert.equal(shouldAutoFallbackToVm('https://demoqa.com/buttons'), true);
  assert.equal(shouldAutoFallbackToVm('https://www.google.com/'), true);
  assert.equal(shouldAutoFallbackToVm('https://www.google.com/search?q=zen'), true);
  assert.equal(shouldAutoFallbackToVm('https://example.com/'), false);
  assert.equal(shouldAutoFallbackToVm('https://en.wikipedia.org/wiki/Calm_technology'), false);
  assert.equal(shouldAutoFallbackToVm('https://custom-spa.example/', { bodyTextLength: 40, jsCount: 3 }), true);
  assert.equal(shouldAutoFallbackToVm('https://custom-spa.example/', { bodyTextLength: 100, hasSpaRoot: true }), true);
  assert.equal(shouldAutoFallbackToVm('https://custom-blog.example/', { bodyTextLength: 2400, jsCount: 3 }), false);
  assert.equal(shouldAutoFallbackToVm('zen://newtab'), false);
});

test('encodeVmPcmPacket and decodeVmPcmPacket round-trip mono Int16 PCM accurately', () => {
  const pcm = new Uint8Array(6);
  const view = new DataView(pcm.buffer);
  view.setInt16(0, -16384, true);
  view.setInt16(2, 0, true);
  view.setInt16(4, 16383, true);

  const packet = encodeVmPcmPacket(pcm, 48000);
  const decoded = decodeVmPcmPacket(packet);
  assert.ok(decoded);
  assert.equal(decoded.sampleRate, 48000);
  assert.equal(decoded.samples.length, 3);
  assert.ok(Math.abs(decoded.samples[0] - -0.5) < 0.001);
  assert.equal(decoded.samples[1], 0);
  assert.ok(Math.abs(decoded.samples[2] - 0.5) < 0.001);

  assert.equal(decodeVmPcmPacket(new Uint8Array([0x00, 0x01, 0, 0, 0, 0, 0, 0])), null);
  assert.equal(decodeVmPcmPacket(new Uint8Array([0x5a, 0x01, 0, 0])), null);
});

test('hasNonSilentPcm16 distinguishes zero buffers from real audio samples', () => {
  const silent = new Uint8Array(16);
  assert.equal(hasNonSilentPcm16(silent), false);

  const active = new Uint8Array(16);
  new DataView(active.buffer).setInt16(6, -1200, true);
  assert.equal(hasNonSilentPcm16(active), true);
});

test('sanitizeTransferFilename strips traversal, paths, and control bytes safely', () => {
  assert.equal(sanitizeTransferFilename('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeTransferFilename('C:\\fakepath\\report.pdf'), 'report.pdf');
  assert.equal(sanitizeTransferFilename('hello\x00world.txt'), 'helloworld.txt');
  assert.equal(sanitizeTransferFilename('...'), 'file');
  assert.equal(sanitizeTransferFilename('my%20notes%20(1).json'), 'my notes (1).json');
  assert.equal(sanitizeTransferFilename('', 'download'), 'download');
});

test('isValidVmTransferId accepts safe GUIDs and rejects traversal inputs', () => {
  assert.equal(isValidVmTransferId('828195d6-a112-4bdb-82b3-c1bd924f51e2'), true);
  assert.equal(isValidVmTransferId('../secret'), false);
  assert.equal(isValidVmTransferId('ab'), false);
});

test('parseJsonBody gracefully handles HTML DOCTYPE fallback pages and JSON errors', () => {
  const htmlErr = parseJsonBody('<!DOCTYPE html><html><body>502 Bad Gateway</body></html>', 502, 'VM failed');
  assert.equal(htmlErr.ok, false);
  assert.equal(htmlErr.isHtmlFallback, true);
  assert.match(htmlErr.error || '', /waking up|restarting/i);

  const apiErr = parseJsonBody('{"error":"Chromium missing"}', 503, 'VM failed');
  assert.equal(apiErr.ok, false);
  assert.equal(apiErr.isHtmlFallback, false);
  assert.equal(apiErr.error, 'Chromium missing');

  const okJson = parseJsonBody<{ sessionId: string }>('{"sessionId":"abc"}', 201);
  assert.equal(okJson.ok, true);
  assert.equal(okJson.data?.sessionId, 'abc');
});

