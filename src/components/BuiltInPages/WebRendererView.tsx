import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  Sun,
  RotateCw,
  WifiOff,
  ChevronLeft,
  ChevronRight,
  Download,
  Globe,
  FileText,
  Layers,
  Archive,
  Code2,
  Copy,
  Check,
  X,
  MonitorPlay,
} from 'lucide-react';
import type { OfflineMirror, OfflineSnapshot, RenderedPage } from '../../types';
import { formatBytes, paginateItems, readJsonResponse, sanitizeHref, shouldAutoFallbackToVm } from '../../utils/browserLogic';
import { MirrorShadowView, type MirrorPageBundleData } from '../MirrorShadowView';
import { PuppeteerVmView } from '../PuppeteerVmView';

interface WebRendererViewProps {
  url: string;
  offlineSnapshot?: OfflineSnapshot;
  existingMirror?: OfflineMirror;
  isSavedOffline: boolean;
  onSaveOffline: (page: RenderedPage) => void;
  onMirrorCreated: (mirror: OfflineMirror, replacedId?: string) => void;
  onOpenSunsetReader: (page: RenderedPage) => void;
  onNavigate: (url: string) => void;
  onVmLocationChange?: (nextUrl: string, nextTitle: string) => void;
  onVmMediaChange?: (playing: boolean) => void;
  onReloadKey?: number;
}

const BLOCKS_PER_PAGE = 14;

export const WebRendererView: React.FC<WebRendererViewProps> = ({
  url,
  offlineSnapshot,
  existingMirror,
  isSavedOffline,
  onSaveOffline,
  onMirrorCreated,
  onOpenSunsetReader,
  onNavigate,
  onVmLocationChange,
  onVmMediaChange,
  onReloadKey = 0,
}) => {
  const isLocalMirrorRoute = url.startsWith('zen://mirror/');
  const [viewMode, setViewMode] = useState<'mirror' | 'reader' | 'vm'>(() =>
    !isLocalMirrorRoute && shouldAutoFallbackToVm(url) ? 'vm' : 'mirror'
  );
  const [vmFallbackReason, setVmFallbackReason] = useState<string | null>(() =>
    !isLocalMirrorRoute && shouldAutoFallbackToVm(url)
      ? 'Interactive site detected — running in Puppeteer Live VM for full buttons, JS & media.'
      : null
  );
  const [showInteractiveBanner, setShowInteractiveBanner] = useState(false);
  const [mirror, setMirror] = useState<OfflineMirror | null>(existingMirror ?? null);
  const [mirrorLoading, setMirrorLoading] = useState(false);
  const [mirrorError, setMirrorError] = useState<string | null>(null);
  const [crawlDepth, setCrawlDepth] = useState<0 | 1>(0);
  const [activeMirrorPath, setActiveMirrorPath] = useState<string>(existingMirror?.entryPath ?? 'index.html');
  const [bundle, setBundle] = useState<MirrorPageBundleData | null>(null);
  const [bundleLoading, setBundleLoading] = useState(false);
  const [showApiPanel, setShowApiPanel] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [sourcePreview, setSourcePreview] = useState<{
    path: string;
    text: string;
    bytes: number;
    truncated: boolean;
    loading: boolean;
    error: string | null;
  } | null>(null);

  const [pageData, setPageData] = useState<RenderedPage | null>(offlineSnapshot ?? null);
  const [readerLoading, setReaderLoading] = useState(false);
  const [readerError, setReaderError] = useState<string | null>(null);
  const [paginatedMode, setPaginatedMode] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);

  const lastReloadKeyRef = useRef<number>(onReloadKey);
  const activeUrlRef = useRef<string>(url);
  activeUrlRef.current = url;

  const fetchMirrorZip = useCallback(
    async (targetUrl: string, depth: 0 | 1, replaceId?: string) => {
      if (targetUrl.startsWith('zen://')) return;
      setMirrorLoading(true);
      setMirrorError(null);
      try {
        const res = await fetch('/api/mirror', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: targetUrl, depth, replaceId }),
        });
        const parsed = await readJsonResponse<OfflineMirror>(res, 'Could not mirror this website.');
        if (!parsed.ok || !parsed.data) {
          throw new Error(parsed.error || 'Could not mirror this website.');
        }
        if (activeUrlRef.current !== targetUrl && !targetUrl.startsWith('zen://')) {
          return;
        }
        const created = parsed.data;
        setMirror(created);
        setActiveMirrorPath(created.entryPath || 'index.html');
        onMirrorCreated(created, replaceId);
      } catch (err) {
        if (activeUrlRef.current === targetUrl) {
          const msg = err instanceof Error ? err.message : 'Unable to capture this website as a ZIP mirror.';
          setMirrorError(msg);
          // Automatically fall back to Puppeteer Live VM when static mirroring fails
          setVmFallbackReason('Static mirror hit a problem — automatically switched to Puppeteer Live VM.');
          setViewMode('vm');
        }
      } finally {
        if (activeUrlRef.current === targetUrl) {
          setMirrorLoading(false);
        }
      }
    },
    [onMirrorCreated]
  );

  const fetchReaderCopy = useCallback(
    async (targetUrl: string) => {
      if (targetUrl.startsWith('zen://')) return;
      setReaderLoading(true);
      setReaderError(null);
      setCurrentPage(1);
      try {
        const res = await fetch(`/api/render?url=${encodeURIComponent(targetUrl)}`);
        const parsed = await readJsonResponse<RenderedPage>(res, 'Could not load reader view for this website.');
        if (!parsed.ok || !parsed.data) {
          throw new Error(parsed.error || 'Could not load reader view for this website.');
        }
        if (activeUrlRef.current !== targetUrl) return;
        setPageData(parsed.data);
      } catch (err) {
        if (activeUrlRef.current !== targetUrl) return;
        if (offlineSnapshot) {
          setPageData(offlineSnapshot);
          setReaderError('Live fetch failed — showing your saved offline copy.');
        } else {
          setPageData(null);
          setReaderError(err instanceof Error ? err.message : 'Unable to reach this website.');
        }
      } finally {
        if (activeUrlRef.current === targetUrl) {
          setReaderLoading(false);
        }
      }
    },
    [offlineSnapshot]
  );

  // Sync mirror & trigger fetch cleanly whenever URL changes
  useEffect(() => {
    setMirrorError(null);
    setReaderError(null);
    setCurrentPage(1);
    setShowApiPanel(false);
    setSourcePreview(null);
    setShowInteractiveBanner(false);
    setPageData(offlineSnapshot ?? null);

    if (isLocalMirrorRoute) {
      setViewMode('mirror');
      setVmFallbackReason(null);
      setMirror(existingMirror ?? null);
      setBundle(null);
      setActiveMirrorPath(existingMirror?.entryPath ?? 'index.html');
      return;
    }

    // Automatically launch Puppeteer Live VM for interactive apps, YouTube, Google, demoqa.com, etc.
    if (shouldAutoFallbackToVm(url)) {
      setMirror(null);
      setBundle(null);
      setViewMode('vm');
      setVmFallbackReason('Interactive site detected — running in Puppeteer Live VM for full buttons, JS & media.');
      return;
    }

    setVmFallbackReason(null);
    if (existingMirror) {
      setMirror(existingMirror);
      setBundle(null);
      setActiveMirrorPath(existingMirror.entryPath ?? 'index.html');
      if (viewMode === 'vm') setViewMode('mirror');
      return;
    }

    setMirror(null);
    setBundle(null);
    setActiveMirrorPath('index.html');
    if (viewMode === 'reader') {
      void fetchReaderCopy(url);
    } else {
      setViewMode('mirror');
      void fetchMirrorZip(url, crawlDepth);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  // If user switches to Reader View or Site Mirror for the current URL without cached data yet
  useEffect(() => {
    if (isLocalMirrorRoute) return;
    if (viewMode === 'reader' && !pageData && !readerLoading) {
      void fetchReaderCopy(url);
    } else if (viewMode === 'mirror' && !mirror && !mirrorLoading && !mirrorError) {
      void fetchMirrorZip(url, crawlDepth);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode]);

  // Handle BrowserFrame Refresh toolbar button (onReloadKey increment)
  useEffect(() => {
    if (onReloadKey === lastReloadKeyRef.current) return;
    lastReloadKeyRef.current = onReloadKey;
    if (isLocalMirrorRoute) {
      if (mirror?.rootUrl && mirror.rootUrl.startsWith('http')) {
        void fetchMirrorZip(mirror.rootUrl, crawlDepth, mirror.id);
      } else {
        setActiveMirrorPath((p) => p);
      }
      return;
    }
    if (viewMode === 'mirror') {
      void fetchMirrorZip(url, crawlDepth, mirror?.id);
    } else {
      void fetchReaderCopy(url);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onReloadKey]);

  const handleRefreshLive = () => {
    const targetUrl = isLocalMirrorRoute && mirror?.rootUrl.startsWith('http') ? mirror.rootUrl : url;
    if (viewMode === 'mirror') {
      void fetchMirrorZip(targetUrl, crawlDepth, mirror?.id);
    } else {
      void fetchReaderCopy(targetUrl);
    }
  };

  const copyText = (key: string, value: string) => {
    void navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1600);
  };

  const inspectMirrorFile = useCallback(
    async (filePath: string) => {
      if (!mirror) return;
      setSourcePreview({ path: filePath, text: '', bytes: 0, truncated: false, loading: true, error: null });
      try {
        const res = await fetch(
          `/api/mirror/${encodeURIComponent(mirror.id)}/source?path=${encodeURIComponent(filePath)}`
        );
        const text = await res.text();
        if (!res.ok) {
          throw new Error(text || 'Could not load source file.');
        }
        setSourcePreview({
          path: res.headers.get('X-Source-Path') || filePath,
          text,
          bytes: Number(res.headers.get('X-Source-Bytes') || text.length),
          truncated: res.headers.get('X-Source-Truncated') === '1',
          loading: false,
          error: null,
        });
      } catch (err) {
        setSourcePreview({
          path: filePath,
          text: '',
          bytes: 0,
          truncated: false,
          loading: false,
          error: err instanceof Error ? err.message : 'Unable to read mirrored source file.',
        });
      }
    },
    [mirror]
  );

  // Load iframe-free self-contained bundle (HTML + CSS + base64 assets) directly from the ZIP mirror
  useEffect(() => {
    if (!mirror || viewMode !== 'mirror') return;
    let cancelled = false;
    setBundleLoading(true);
    setMirrorError(null);

    const queryPath = activeMirrorPath || mirror.entryPath || 'index.html';
    fetch(`/api/mirror/${encodeURIComponent(mirror.id)}/bundle?path=${encodeURIComponent(queryPath)}`)
      .then(async (res) => {
        const parsed = await readJsonResponse<MirrorPageBundleData>(res, 'Could not load mirrored page bundle.');
        if (!parsed.ok || !parsed.data) {
          throw new Error(parsed.error || 'Could not load mirrored page bundle.');
        }
        return parsed.data;
      })
      .then((data) => {
        if (!cancelled) {
          setBundle(data);
          // Auto-fallback to Puppeteer Live VM if static HTML turns out to be an empty SPA shell
          if (!isLocalMirrorRoute) {
            const plainLen = data.bodyHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().length;
            const hasSpaRoot = /id=["']?(root|app|__next|nuxt|svelte)["']?|ytd-app/i.test(data.bodyHtml);
            if (
              shouldAutoFallbackToVm(url, {
                bodyTextLength: plainLen,
                jsCount: data.jsCount ?? 0,
                hasSpaRoot,
              })
            ) {
              setVmFallbackReason('Detected JavaScript-powered app shell — auto-switched to Puppeteer Live VM.');
              setViewMode('vm');
            }
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setBundle(null);
          setMirrorError(err instanceof Error ? err.message : 'Unable to unpack mirrored archive.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setBundleLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [mirror, activeMirrorPath, viewMode]);

  const openSunsetReaderNow = async () => {
    if (pageData) {
      onOpenSunsetReader(pageData);
      return;
    }
    const targetUrl = isLocalMirrorRoute && mirror?.rootUrl.startsWith('http') ? mirror.rootUrl : url;
    if (!targetUrl.startsWith('http')) return;
    setReaderLoading(true);
    try {
      const res = await fetch(`/api/render?url=${encodeURIComponent(targetUrl)}`);
      const parsed = await readJsonResponse<RenderedPage>(res, 'Could not open Sunset Reader for this page.');
      if (parsed.ok && parsed.data) {
        setPageData(parsed.data);
        onOpenSunsetReader(parsed.data);
      } else {
        setViewMode('reader');
        setReaderError(parsed.error || 'Could not open Sunset Reader for this page.');
      }
    } catch {
      setViewMode('reader');
      setReaderError('Could not load article text right now.');
    } finally {
      setReaderLoading(false);
    }
  };

  const strippedTotal = pageData
    ? pageData.strippedStats.scriptsRemoved +
      pageData.strippedStats.mediaBlocked +
      pageData.strippedStats.overlaysRemoved +
      pageData.strippedStats.adsRemoved
    : 0;

  const paged = paginateItems(pageData?.blocks ?? [], currentPage, BLOCKS_PER_PAGE);
  const visibleBlocks = paginatedMode ? paged.items : pageData?.blocks ?? [];

  const canRefreshLive = !isLocalMirrorRoute || Boolean(mirror?.rootUrl.startsWith('http'));

  return (
    <div className="h-full min-h-full flex flex-col bg-[#F9F7FC] text-[#2E223D]">
      {/* Compact Mirror & Reader Control Bar */}
      <div className="bg-white border-b border-[#E6E0F0] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        {/* Left: Mode Toggle + Live Stats */}
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div
            role="tablist"
            aria-label="Website viewing mode"
            className="inline-flex items-center rounded-xl bg-[#F3F0F7] p-0.5 border border-[#E5DFEF]"
          >
            <button
              role="tab"
              type="button"
              aria-selected={viewMode === 'mirror'}
              onClick={() => {
                setVmFallbackReason(null);
                setViewMode('mirror');
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'mirror'
                  ? 'bg-white text-[#4A237A]'
                  : 'text-[#655B75] hover:text-[#2E223D]'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Site Mirror</span>
            </button>
            {!isLocalMirrorRoute && (
              <>
                <button
                  role="tab"
                  type="button"
                  aria-selected={viewMode === 'vm'}
                  onClick={() => setViewMode('vm')}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    viewMode === 'vm'
                      ? 'bg-white text-[#4A237A]'
                      : 'text-[#655B75] hover:text-[#2E223D]'
                  }`}
                >
                  <MonitorPlay className="w-3.5 h-3.5" />
                  <span>Live VM</span>
                </button>
                <button
                  role="tab"
                  type="button"
                  aria-selected={viewMode === 'reader'}
                  onClick={() => setViewMode('reader')}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    viewMode === 'reader'
                      ? 'bg-white text-[#4A237A]'
                      : 'text-[#655B75] hover:text-[#2E223D]'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Reader View</span>
                </button>
              </>
            )}
          </div>

          {/* Honest Mirror Stats */}
          {viewMode === 'mirror' && mirror && (
            <span className="text-[11.5px] text-[#655B75] tabular-nums truncate">
              {mirror.siteName} · {mirror.pageCount} {mirror.pageCount === 1 ? 'page' : 'pages'}
              {typeof mirror.cssCount === 'number' && mirror.cssCount > 0 ? ` · ${mirror.cssCount} CSS` : ''}
              {typeof mirror.jsCount === 'number' && mirror.jsCount > 0 ? ` · ${mirror.jsCount} JS` : ''}
              {` · ${mirror.assetCount} ${mirror.assetCount === 1 ? 'asset' : 'assets'} · ${formatBytes(mirror.zipBytes)} ZIP`}
            </span>
          )}
          {viewMode === 'reader' && pageData && (
            <span className="text-[11.5px] text-[#655B75] tabular-nums truncate">
              {pageData.siteName || 'Web Reader'} · {pageData.readingMinutes} min read ·{' '}
              {strippedTotal} stripped
            </span>
          )}
        </div>

        {/* Right: Actions (Depth, Download ZIP, Refresh Live, Save Offline, Sunset Reader) */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {viewMode === 'mirror' && !isLocalMirrorRoute && (
            <button
              type="button"
              onClick={() => {
                const nextDepth: 0 | 1 = crawlDepth === 0 ? 1 : 0;
                setCrawlDepth(nextDepth);
                void fetchMirrorZip(url, nextDepth, mirror?.id);
              }}
              title="Mirror depth (like wget -l)"
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                crawlDepth === 1
                  ? 'bg-[#ECE7F6] text-[#4A237A]'
                  : 'border border-[#DED7EA] bg-white hover:bg-[#F2EEF8] text-[#2E223D]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{crawlDepth === 1 ? 'Depth: Linked pages' : 'Depth: 1 page'}</span>
            </button>
          )}

          {mirror && viewMode !== 'vm' && (
            <>
              <button
                type="button"
                onClick={() => setShowApiPanel((v) => !v)}
                aria-expanded={showApiPanel}
                title="Website Mirroring API endpoints"
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  showApiPanel
                    ? 'bg-[#ECE7F6] text-[#4A237A]'
                    : 'border border-[#DED7EA] bg-white hover:bg-[#F2EEF8] text-[#2E223D]'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                <span>API</span>
              </button>

              <a
                href={`/api/mirror/${encodeURIComponent(mirror.id)}/download`}
                download
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#DED7EA] bg-white hover:bg-[#F2EEF8] text-[#2E223D] text-xs font-medium transition-colors whitespace-nowrap"
                title="Download website mirror as .zip archive"
              >
                <Download className="w-3.5 h-3.5" />
                <span>ZIP</span>
              </a>
            </>
          )}

          {canRefreshLive && viewMode !== 'vm' && (
            <button
              type="button"
              onClick={handleRefreshLive}
              disabled={mirrorLoading || readerLoading}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#DED7EA] bg-white hover:bg-[#F2EEF8] disabled:opacity-50 text-[#2E223D] text-xs font-medium transition-colors whitespace-nowrap"
              title="Re-fetch fresh live copy from the website"
            >
              <RotateCw className={`w-3.5 h-3.5 ${mirrorLoading || readerLoading ? 'animate-spin' : ''}`} />
              <span>Refresh live copy</span>
            </button>
          )}

          {viewMode === 'reader' && pageData && (
            <button
              type="button"
              onClick={() => onSaveOffline(pageData)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                isSavedOffline
                  ? 'bg-[#ECE7F6] text-[#4A237A]'
                  : 'border border-[#DED7EA] bg-white hover:bg-[#F2EEF8] text-[#2E223D]'
              }`}
            >
              {isSavedOffline ? (
                <>
                  <BookmarkCheck className="w-3.5 h-3.5" />
                  <span>Saved</span>
                </>
              ) : (
                <>
                  <Bookmark className="w-3.5 h-3.5" />
                  <span>Save Offline</span>
                </>
              )}
            </button>
          )}

          {!isLocalMirrorRoute && (
            <button
              type="button"
              onClick={() => void openSunsetReaderNow()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#4A237A] hover:bg-[#3A1B61] text-white text-xs font-medium transition-colors whitespace-nowrap"
            >
              <Sun className="w-3.5 h-3.5" />
              <span>Sunset Reader</span>
            </button>
          )}
        </div>
      </div>

      {/* Website Mirroring API Inspector Bar */}
      {showApiPanel && mirror && (
        <div className="bg-[#FAF8FD] border-b border-[#DFD8EB] px-4 py-3 shrink-0">
          <div className="flex items-start justify-between gap-4 mb-2.5">
            <div>
              <div className="text-xs font-semibold text-[#1E1926]">Website Mirroring API</div>
              <p className="text-[11px] text-[#655B75]">
                Programmatically mirror, inspect, download, or browse this archived website.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowApiPanel(false)}
              aria-label="Close Mirroring API panel"
              className="p-1 rounded-lg text-[#655B75] hover:bg-[#ECE7F6] hover:text-[#2E223D]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 text-[11.5px] font-mono-url">
            {[
              {
                key: 'create',
                label: 'POST Mirror',
                value: `curl -X POST ${window.location.origin}/api/mirror -H "Content-Type: application/json" -d '{"url":"${mirror.rootUrl}","depth":${crawlDepth}}'`,
              },
              {
                key: 'manifest',
                label: 'GET Manifest',
                value: `${window.location.origin}/api/mirror/${mirror.id}/manifest`,
              },
              {
                key: 'download',
                label: 'GET ZIP',
                value: `${window.location.origin}/api/mirror/${mirror.id}/download`,
              },
              {
                key: 'bundle',
                label: 'GET Shadow Bundle',
                value: `${window.location.origin}/api/mirror/${mirror.id}/bundle?path=${activeMirrorPath}`,
              },
              {
                key: 'source',
                label: 'GET Source (read-only text/plain)',
                value: `${window.location.origin}/api/mirror/${mirror.id}/source?path=${activeMirrorPath}`,
              },
            ].map(({ key, label, value }) => (
              <div
                key={key}
                className={`flex items-center justify-between gap-2 rounded-lg bg-white border border-[#E5DDF0] px-2.5 py-1.5 min-w-0 ${
                  key === 'source' ? 'lg:col-span-2' : ''
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-sans font-medium text-[#7A56B8]">{label}</div>
                  <div className="truncate text-[#2E223D]" title={value}>
                    {value}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(key, value)}
                  aria-label={`Copy ${label}`}
                  className="p-1 rounded-md text-[#655B75] hover:bg-[#F2EEF8] hover:text-[#4A237A] shrink-0"
                >
                  {copiedKey === key ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            ))}
          </div>

          {/* Mirrored CSS & JS Source File Chips */}
          {((mirror.cssFiles && mirror.cssFiles.length > 0) ||
            (mirror.scriptFiles && mirror.scriptFiles.length > 0)) && (
            <div className="mt-3 pt-3 border-t border-[#E6DDF2] grid grid-cols-1 lg:grid-cols-2 gap-3">
              {mirror.cssFiles && mirror.cssFiles.length > 0 && (
                <div className="space-y-1.5 min-w-0">
                  <div className="text-[10.5px] font-medium text-[#4A237A]">
                    Mirrored Stylesheets ({mirror.cssFiles.length} CSS)
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {mirror.cssFiles.map((filePath) => {
                      const active = sourcePreview?.path === filePath;
                      const label = filePath.split('/').pop() || filePath;
                      return (
                        <button
                          key={filePath}
                          type="button"
                          onClick={() => void inspectMirrorFile(filePath)}
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-mono-url transition-colors ${
                            active
                              ? 'bg-[#4A237A] border-[#4A237A] text-white'
                              : 'bg-white border-[#DDD4EB] text-[#2E223D] hover:bg-[#ECE7F6]'
                          }`}
                          title={filePath}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {mirror.scriptFiles && mirror.scriptFiles.length > 0 && (
                <div className="space-y-1.5 min-w-0">
                  <div className="text-[10.5px] font-medium text-[#4A237A]">
                    Mirrored Scripts ({mirror.scriptFiles.length} JS · archived inertly, read-only)
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {mirror.scriptFiles.map((filePath) => {
                      const active = sourcePreview?.path === filePath;
                      const label = filePath.split('/').pop() || filePath;
                      return (
                        <button
                          key={filePath}
                          type="button"
                          onClick={() => void inspectMirrorFile(filePath)}
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-mono-url transition-colors ${
                            active
                              ? 'bg-[#4A237A] border-[#4A237A] text-white'
                              : 'bg-white border-[#DDD4EB] text-[#2E223D] hover:bg-[#ECE7F6]'
                          }`}
                          title={filePath}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Read-only Plain-Text Source Inspector */}
          {sourcePreview && (
            <div className="mt-3 rounded-xl border border-[#DDD4EB] bg-white overflow-hidden">
              <div className="px-3 py-1.5 bg-[#F3EEF9] border-b border-[#E3DAF0] flex items-center justify-between gap-2">
                <div className="min-w-0 flex items-center gap-2 text-[11px] text-[#4A237A]">
                  <span className="font-mono-url font-medium truncate">{sourcePreview.path}</span>
                  {sourcePreview.bytes > 0 && (
                    <span className="text-[#655B75] tabular-nums shrink-0">
                      {formatBytes(sourcePreview.bytes)}
                      {sourcePreview.truncated ? ' (first 250 KB)' : ''}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {sourcePreview.text && (
                    <button
                      type="button"
                      onClick={() => copyText('source-code', sourcePreview.text)}
                      aria-label="Copy source code"
                      className="p-1 rounded-md text-[#655B75] hover:bg-white hover:text-[#4A237A]"
                    >
                      {copiedKey === 'source-code' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSourcePreview(null)}
                    aria-label="Close source preview"
                    className="p-1 rounded-md text-[#655B75] hover:bg-white hover:text-[#4A237A]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              {sourcePreview.loading ? (
                <div className="p-3 text-xs text-[#655B75]">Loading source file…</div>
              ) : sourcePreview.error ? (
                <div className="p-3 text-xs text-[#4A237A]">{sourcePreview.error}</div>
              ) : (
                <pre className="p-3 text-[11px] leading-relaxed font-mono-url text-[#2E223D] bg-[#FCFAFF] max-h-60 overflow-auto whitespace-pre-wrap break-words">
                  {sourcePreview.text}
                </pre>
              )}
            </div>
          )}
        </div>
      )}

      {/* Multi-page ZIP navigation strip when a mirror has more than 1 archived page */}
      {viewMode === 'mirror' && mirror && mirror.pages.length > 1 && (
        <div className="bg-[#F4F0FA] border-b border-[#E5DDF0] px-4 py-1.5 flex items-center gap-2 overflow-x-auto scrollbar-none shrink-0">
          <Archive className="w-3.5 h-3.5 text-[#7A56B8] shrink-0" />
          <span className="text-[11px] text-[#655B75] whitespace-nowrap">Pages in ZIP:</span>
          {mirror.pages.map((p) => {
            const active = p.localPath === activeMirrorPath;
            return (
              <button
                key={p.localPath}
                type="button"
                onClick={() => setActiveMirrorPath(p.localPath)}
                className={`px-2.5 py-0.5 rounded-md text-[11px] whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-white text-[#4A237A] font-medium border border-[#D8CFE8]'
                    : 'text-[#5C536B] hover:bg-white/60'
                }`}
              >
                {p.title.slice(0, 28)}
              </button>
            );
          })}
        </div>
      )}

      {/* VIEWPORT: INTERACTIVE PUPPETEER LIVE VM */}
      {viewMode === 'vm' && !isLocalMirrorRoute && (
        <div className="flex-1 min-h-0 flex flex-col">
          {vmFallbackReason && (
            <div className="bg-[#ECE7F6] border-b border-[#D8CFE8] px-4 py-1 text-[11px] text-[#4A237A] flex items-center justify-between gap-2 shrink-0">
              <span className="truncate">{vmFallbackReason}</span>
              <button
                type="button"
                onClick={() => setVmFallbackReason(null)}
                aria-label="Dismiss VM notice"
                className="text-[#655B75] hover:text-[#4A237A] shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
          <PuppeteerVmView
            url={url}
            reloadKey={onReloadKey}
            onMetaChange={onVmLocationChange}
            onMediaChange={onVmMediaChange}
            onFallbackToMirror={() => setViewMode('mirror')}
          />
        </div>
      )}

      {/* VIEWPORT: SITE MIRROR (REAL VISUAL HTML/CSS/ASSETS FROM ZIP) */}
      {viewMode === 'mirror' && (
        <div className="flex-1 min-h-0 flex flex-col relative bg-white">
          {showInteractiveBanner && !isLocalMirrorRoute && (
            <div className="bg-[#ECE7F6] border-b border-[#D8CFE8] px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#4A237A] shrink-0">
              <span>This button uses live JavaScript — switch to Live VM for real clicks, forms, and sound.</span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setShowInteractiveBanner(false);
                    setVmFallbackReason('Switched to Puppeteer Live VM for interactive controls.');
                    setViewMode('vm');
                  }}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#4A237A] hover:bg-[#3A1B61] text-white text-[11px] font-medium"
                >
                  <MonitorPlay className="w-3 h-3" />
                  <span>Open in Live VM</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowInteractiveBanner(false)}
                  aria-label="Dismiss notice"
                  className="p-0.5 text-[#655B75] hover:text-[#4A237A]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
          {mirrorLoading ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-[#F9F7FC] space-y-3">
              <div className="w-10 h-10 rounded-full border-2 border-[#D7CCE9] border-t-[#4A237A] animate-spin" />
              <div className="space-y-1">
                <h2 className="font-display text-base font-semibold text-[#1E1926]">
                  Packaging website into offline ZIP mirror…
                </h2>
                <p className="text-xs text-[#655B75] max-w-sm">
                  Fetching HTML, stylesheets, images, and icons ({crawlDepth === 1 ? 'including linked pages' : 'single page'}) and rewriting links for offline browsing.
                </p>
              </div>
            </div>
          ) : mirrorError && !mirror ? (
            <div className="flex-1 flex items-center justify-center p-8 bg-[#F9F7FC]">
              <div className="max-w-md w-full rounded-3xl border border-[#DFD8EB] bg-white p-8 text-center space-y-4">
                <WifiOff className="w-8 h-8 mx-auto text-[#7A56B8]" />
                <h1 className="font-display text-xl font-semibold text-[#2E223D]">
                  Could not mirror this website
                </h1>
                <p className="text-sm text-[#655B75] leading-relaxed">{mirrorError}</p>
                <p className="text-xs font-mono-url text-[#7D748E] break-all">{url}</p>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setViewMode('vm')}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4A237A] hover:bg-[#3A1B61] text-white text-xs font-medium"
                  >
                    <MonitorPlay className="w-3.5 h-3.5" />
                    <span>Open in Live VM</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void fetchMirrorZip(url, crawlDepth)}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#DED7EA] bg-white hover:bg-[#F2EEF8] text-[#2E223D] text-xs font-medium"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>Try again</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('reader')}
                    className="px-4 py-2 rounded-xl border border-[#DED7EA] bg-white hover:bg-[#F2EEF8] text-[#2E223D] text-xs font-medium"
                  >
                    Open Reader View
                  </button>
                </div>
              </div>
            </div>
          ) : mirror ? (
            <>
              {mirrorError && (
                <div className="bg-[#F2EEF8] border-b border-[#DDD5EB] px-4 py-1.5 text-xs text-[#4A237A] shrink-0">
                  {mirrorError} — showing your cached ZIP mirror.
                </div>
              )}
              {bundleLoading && (
                <div className="h-0.5 w-full bg-[#ECE7F6] overflow-hidden shrink-0">
                  <div className="h-full w-1/3 bg-[#7A56B8] animate-pulse" />
                </div>
              )}
              {bundle ? (
                <MirrorShadowView
                  bundle={bundle}
                  onNavigate={onNavigate}
                  onOpenLocalPage={(localPath) => setActiveMirrorPath(localPath)}
                  onInteractiveClick={() => setShowInteractiveBanner(true)}
                />
              ) : !bundleLoading ? (
                <div className="flex-1 flex items-center justify-center p-8 bg-[#F9F7FC] text-sm text-[#655B75]">
                  Mirror archive could not be unpacked. Click “Refresh live copy” to capture it again.
                </div>
              ) : null}
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center p-8 bg-[#F9F7FC] text-sm text-[#655B75]">
              Mirror archive is unavailable. Click “Refresh live copy” to capture it again.
            </div>
          )}
        </div>
      )}

      {/* VIEWPORT: CALM STRIPPED READER VIEW */}
      {viewMode === 'reader' && (
        <div className="flex-1 overflow-y-auto py-10 px-6">
          {readerLoading ? (
            <div className="max-w-[68ch] mx-auto space-y-5 animate-pulse" aria-busy="true">
              <div className="h-3.5 w-48 bg-[#ECE7F6] rounded" />
              <div className="h-9 w-4/5 bg-[#E6DFF2] rounded" />
              <div className="h-4 w-1/2 bg-[#EFEAF6] rounded" />
              <div className="pt-6 space-y-3 border-t border-[#E6E0F0]">
                <div className="h-4 w-full bg-[#F2EEF8] rounded" />
                <div className="h-4 w-full bg-[#F2EEF8] rounded" />
                <div className="h-4 w-5/6 bg-[#F2EEF8] rounded" />
              </div>
            </div>
          ) : !pageData && readerError ? (
            <div className="max-w-md mx-auto rounded-3xl border border-[#DFD8EB] bg-white p-8 text-center space-y-4">
              <WifiOff className="w-8 h-8 mx-auto text-[#7A56B8]" />
              <h1 className="font-display text-xl font-semibold text-[#2E223D]">Unable to render reader view</h1>
              <p className="text-sm text-[#655B75] leading-relaxed">{readerError}</p>
              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => void fetchReaderCopy(url)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4A237A] hover:bg-[#3A1B61] text-white text-xs font-medium"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Try again</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('mirror')}
                  className="px-4 py-2 rounded-xl border border-[#DED7EA] bg-white hover:bg-[#F2EEF8] text-[#2E223D] text-xs font-medium"
                >
                  Back to Site Mirror
                </button>
              </div>
            </div>
          ) : pageData ? (
            <div className="max-w-[70ch] mx-auto space-y-7">
              {readerError && (
                <div className="rounded-xl bg-[#F2EEF8] border border-[#DDD5EB] px-4 py-2.5 text-xs text-[#4A237A]">
                  {readerError}
                </div>
              )}

              <header className="space-y-2.5">
                <h1 className="font-display text-3xl sm:text-[34px] font-semibold tracking-tight text-[#1E1926] leading-tight text-balance">
                  {pageData.title}
                </h1>
                {pageData.description && (
                  <p className="text-[16px] text-[#5C536B] leading-relaxed">{pageData.description}</p>
                )}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#7D748E]">
                  {pageData.byline && <span>By {pageData.byline}</span>}
                  <span className="font-mono-url break-all">{pageData.url}</span>
                  {pageData.blocks.length > BLOCKS_PER_PAGE && (
                    <button
                      type="button"
                      onClick={() => {
                        setPaginatedMode((v) => !v);
                        setCurrentPage(1);
                      }}
                      className="text-[#4A237A] hover:underline font-medium"
                    >
                      {paginatedMode ? 'Show full article' : 'Paginate article'}
                    </button>
                  )}
                </div>
              </header>

              <div className="space-y-5 text-[16px] text-[#2E223D] leading-[1.72] border-t border-[#E6E0F0] pt-6">
                {visibleBlocks.length === 0 ? (
                  <p className="text-sm text-[#655B75]">
                    This page does not contain long-form article text. Switch back to <strong>Site Mirror</strong> above to browse the full visual page.
                  </p>
                ) : (
                  visibleBlocks.map((block, index) => {
                    if (block.type === 'heading') {
                      return (
                        <h2
                          key={index}
                          className={`font-display font-semibold tracking-tight text-[#1E1926] pt-3 ${
                            (block.level ?? 2) <= 2 ? 'text-xl' : 'text-lg'
                          }`}
                        >
                          {block.text}
                        </h2>
                      );
                    }
                    if (block.type === 'quote') {
                      return (
                        <blockquote
                          key={index}
                          className="rounded-2xl bg-[#F2EEF8] border border-[#E2DAF0] px-5 py-4 text-[15px] italic text-[#4A237A] leading-relaxed"
                        >
                          {block.text}
                        </blockquote>
                      );
                    }
                    if (block.type === 'list' && block.items) {
                      return (
                        <ul key={index} className="list-disc pl-6 space-y-2">
                          {block.items.map((item, idx) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                      );
                    }
                    return <p key={index}>{block.text}</p>;
                  })
                )}
              </div>

              {paginatedMode && paged.totalPages > 1 && (
                <div className="flex items-center justify-between pt-4 border-t border-[#E6E0F0]">
                  <button
                    type="button"
                    disabled={paged.isFirstPage}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DED7EA] bg-white disabled:opacity-40 text-xs font-medium"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Previous page</span>
                  </button>
                  <span className="text-xs text-[#655B75] tabular-nums">
                    Page {paged.page} of {paged.totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={paged.isLastPage}
                    onClick={() => setCurrentPage((p) => Math.min(paged.totalPages, p + 1))}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DED7EA] bg-white disabled:opacity-40 text-xs font-medium"
                  >
                    <span>Next page</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}

              {pageData.links.length > 0 && (
                <section className="pt-8 border-t border-[#E6E0F0] space-y-3">
                  <h2 className="text-xs font-medium text-[#655B75]">Links on this page</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {pageData.links.slice(0, 10).map((link, idx) => {
                      const safe = sanitizeHref(link.href);
                      if (!safe) return null;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => onNavigate(safe)}
                          className="text-left text-xs text-[#5B2D9E] hover:text-[#4A237A] hover:bg-[#F2EEF8] rounded-xl px-3 py-2 border border-transparent hover:border-[#E2DAF0] transition-colors truncate"
                          title={safe}
                        >
                          {link.text}
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              <footer className="pt-6 border-t border-[#E6E0F0] flex flex-wrap items-center justify-between gap-2 text-xs text-[#7D748E]">
                <span>
                  Removed: {pageData.strippedStats.scriptsRemoved} scripts · {pageData.strippedStats.mediaBlocked} media · {pageData.strippedStats.overlaysRemoved} overlays
                </span>
                <button
                  type="button"
                  onClick={() => void fetchReaderCopy(url)}
                  className="flex items-center gap-1 hover:text-[#4A237A]"
                >
                  <RotateCw className="w-3 h-3" />
                  <span>Refresh live copy</span>
                </button>
              </footer>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
};
