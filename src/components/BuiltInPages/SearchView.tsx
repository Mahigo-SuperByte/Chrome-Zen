import React, { useState, useEffect, useMemo } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Search,
  BookOpen,
  Globe,
  WifiOff,
  Image as ImageIcon,
  ExternalLink,
  X,
} from 'lucide-react';
import type { OfflineSnapshot, SearchImageItem, SearchResponsePayload, SearchResultItem } from '../../types';
import { LIBRARY_ARTICLES, PHILOSOPHY_ESSAYS, QUIET_FEED_POSTS } from '../../data/zenContent';
import { paginateItems, readJsonResponse } from '../../utils/browserLogic';

interface SearchViewProps {
  query: string;
  offlineSnapshots: OfflineSnapshot[];
  onNavigate: (url: string) => void;
  onOpenReader: (title: string, content: string, subtitle?: string) => void;
}

const RESULTS_PER_PAGE = 4;

export const SearchView: React.FC<SearchViewProps> = ({
  query,
  offlineSnapshots,
  onNavigate,
  onOpenReader,
}) => {
  const [localInput, setLocalInput] = useState(query);
  const [currentPage, setCurrentPage] = useState(1);
  const [viewTab, setViewTab] = useState<'all' | 'images'>('all');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [payload, setPayload] = useState<SearchResponsePayload | null>(null);
  const [failedImageUrls, setFailedImageUrls] = useState<Record<string, true>>({});
  const [selectedImage, setSelectedImage] = useState<SearchImageItem | null>(null);

  const markImageFailed = (url?: string) => {
    if (!url) return;
    setFailedImageUrls((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  };

  useEffect(() => {
    if (!selectedImage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedImage(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedImage]);

  // Build local searchable index from offline snapshots + curated Sanctuary content
  const localMatches = useMemo<SearchResultItem[]>(() => {
    const q = query.trim().toLowerCase();
    const pool: SearchResultItem[] = [];

    for (const snap of offlineSnapshots) {
      const body = snap.blocks.map((b) => (b.type === 'list' ? (b.items ?? []).join(' ') : b.text)).join(' ');
      pool.push({
        id: `snap-${snap.id}`,
        title: snap.title,
        url: snap.url,
        domain: snap.siteName || 'Offline Library',
        snippet: snap.description || body.slice(0, 180) + (body.length > 180 ? '…' : ''),
        source: 'local',
        content: body,
      });
    }

    for (const art of LIBRARY_ARTICLES) {
      pool.push({
        id: `lib-${art.id}`,
        title: art.title,
        url: 'zen://library',
        domain: `Reading Room · ${art.category}`,
        snippet: art.summary,
        source: 'local',
        content: art.content,
      });
    }

    for (const essay of PHILOSOPHY_ESSAYS) {
      pool.push({
        id: `phil-${essay.id}`,
        title: essay.title,
        url: 'zen://philosophy',
        domain: `Philosophy · ${essay.author}`,
        snippet: essay.excerpt,
        source: 'local',
        content: essay.content,
      });
    }

    for (const post of QUIET_FEED_POSTS) {
      pool.push({
        id: `feed-${post.id}`,
        title: post.title,
        url: 'zen://feed',
        domain: `Quiet Feed · ${post.author}`,
        snippet: post.body,
        source: 'local',
        content: post.body,
      });
    }

    if (!q) return pool;
    const terms = q.split(/\s+/).filter(Boolean);
    return pool.filter((item) => {
      const hay = `${item.title} ${item.snippet} ${item.domain} ${item.content ?? ''}`.toLowerCase();
      return terms.some((t) => hay.includes(t));
    });
  }, [query, offlineSnapshots]);

  useEffect(() => {
    setLocalInput(query);
    setCurrentPage(1);
    setViewTab('all');
    setErrorMsg(null);
    setFailedImageUrls({});
    setSelectedImage(null);

    if (!query.trim()) {
      setPayload(null);
      return;
    }

    let cancelled = false;
    setLoading(true);

    fetch(`/api/search?q=${encodeURIComponent(query)}`)
      .then(async (res) => {
        const parsed = await readJsonResponse<SearchResponsePayload>(
          res,
          'Web search is currently unavailable.'
        );
        if (!parsed.ok || !parsed.data) {
          throw new Error(parsed.error || 'Web search is currently unavailable.');
        }
        return parsed.data;
      })
      .then((data) => {
        if (!cancelled) {
          setPayload(data);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to reach web search.');
          setPayload(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [query]);

  const combinedResults = useMemo(() => {
    const web = payload?.results ?? [];
    if (web.length === 0) return localMatches;
    const seen = new Set(web.map((w) => w.url));
    const extraLocal = localMatches.filter((l) => !seen.has(l.url)).slice(0, 4);
    return [...web, ...extraLocal];
  }, [payload, localMatches]);

  const visibleImages = useMemo(
    () =>
      (payload?.images ?? []).filter(
        (img) => !failedImageUrls[img.thumbnailUrl] && !failedImageUrls[img.imageUrl]
      ),
    [payload, failedImageUrls]
  );

  const paged = paginateItems(combinedResults, currentPage, RESULTS_PER_PAGE);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!localInput.trim()) return;
    onNavigate(localInput);
  };

  const openImageForResult = (item: SearchResultItem) => {
    if (!item.imageUrl) return;
    setSelectedImage({
      id: `res-img-${item.id}`,
      title: item.title,
      thumbnailUrl: item.imageUrl,
      imageUrl: item.imageUrl,
      sourceUrl: item.url,
      sourceName: item.domain,
    });
  };

  return (
    <div className="min-h-full bg-[#F9F7FC] text-[#2E223D] py-10 px-6">
      <div className="max-w-3xl mx-auto space-y-7">
        {/* Search Header */}
        <div className="space-y-4">
          <form onSubmit={handleSubmit} role="search" aria-label="Chrome Zen Search">
            <label htmlFor="zen-results-search" className="sr-only">
              Search the web
            </label>
            <div className="flex items-center rounded-full bg-white border border-[#DED7EA] focus-within:border-[#7A56B8] px-5 py-3 transition-colors">
              <Search className="w-[18px] h-[18px] text-[#7D748E] mr-3 shrink-0" aria-hidden="true" />
              <input
                id="zen-results-search"
                type="text"
                value={localInput}
                onChange={(e) => setLocalInput(e.target.value)}
                placeholder="Search the web or enter a URL…"
                className="w-full bg-transparent text-[15px] text-[#2E223D] placeholder:text-[#7D748E] focus:outline-none"
              />
              <button
                type="submit"
                className="ml-2 px-4 py-1.5 rounded-full bg-[#4A237A] hover:bg-[#3A1B61] text-white text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
              >
                Search
              </button>
            </div>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE4F2] pb-2.5 text-xs">
            <div className="flex items-center gap-5" role="tablist" aria-label="Search result views">
              <button
                type="button"
                role="tab"
                aria-selected={viewTab === 'all'}
                onClick={() => setViewTab('all')}
                className={`flex items-center gap-1.5 pb-1 -mb-3 border-b-2 font-medium whitespace-nowrap transition-colors ${
                  viewTab === 'all'
                    ? 'border-[#4A237A] text-[#4A237A]'
                    : 'border-transparent text-[#655B75] hover:text-[#2E223D]'
                }`}
              >
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                <span>All Results</span>
                <span className="tabular-nums text-[11px] text-[#7D748E]">({combinedResults.length})</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={viewTab === 'images'}
                onClick={() => setViewTab('images')}
                className={`flex items-center gap-1.5 pb-1 -mb-3 border-b-2 font-medium whitespace-nowrap transition-colors ${
                  viewTab === 'images'
                    ? 'border-[#4A237A] text-[#4A237A]'
                    : 'border-transparent text-[#655B75] hover:text-[#2E223D]'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Images</span>
                <span className="tabular-nums text-[11px] text-[#7D748E]">({visibleImages.length})</span>
              </button>
            </div>

            <div className="text-[#655B75] tabular-nums">
              {loading
                ? `Searching calmly for "${query}"…`
                : viewTab === 'all'
                  ? `Page ${paged.page} of ${paged.totalPages}`
                  : `${visibleImages.length} image${visibleImages.length === 1 ? '' : 's'}`}
            </div>
          </div>
        </div>

        {/* Loading Skeleton */}
        {loading && (
          <div className="space-y-5" aria-busy="true">
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <div
                  key={n}
                  className="aspect-[4/3] rounded-xl border border-[#E6E0F0] bg-[#EFEAF6] animate-pulse"
                />
              ))}
            </div>
            {[0, 1, 2].map((n) => (
              <div key={n} className="rounded-2xl border border-[#E6E0F0] bg-white p-5 space-y-2.5 animate-pulse">
                <div className="h-3 w-44 bg-[#EFEAF6] rounded" />
                <div className="h-4 w-2/3 bg-[#E9E3F3] rounded" />
                <div className="h-3 w-full bg-[#F4F0FA] rounded" />
              </div>
            ))}
          </div>
        )}

        {/* Calm Error or Fallback Notice */}
        {!loading && (errorMsg || (payload?.source === 'local-fallback' && payload.notice)) && (
          <div className="flex items-start gap-3 rounded-2xl border border-[#DFD8EB] bg-[#F2EEF8] p-4 text-sm text-[#4A237A]">
            <WifiOff className="w-4 h-4 mt-0.5 shrink-0 text-[#655B75]" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-medium">
                {errorMsg ? 'Web search unavailable' : 'Showing direct web launchers & local matches'}
              </p>
              <p className="text-xs text-[#655B75] leading-relaxed">
                {errorMsg
                  ? `${errorMsg} Showing matching entries from your Offline Library and Reading Room below.`
                  : payload?.notice}
              </p>
            </div>
          </div>
        )}

        {/* Images View Tab */}
        {!loading && viewTab === 'images' && (
          <section aria-label="Image search results" className="space-y-5">
            {visibleImages.length === 0 ? (
              <div className="rounded-2xl border border-[#E6E0F0] bg-white py-12 px-6 text-center space-y-3">
                <ImageIcon className="w-7 h-7 mx-auto text-[#8A7FA0]" aria-hidden="true" />
                <p className="text-sm text-[#655B75]">
                  No visual results were returned for "{query}".
                </p>
                <button
                  type="button"
                  onClick={() => setViewTab('all')}
                  className="px-4 py-2 rounded-xl bg-[#ECE7F6] hover:bg-[#E0D7F0] text-[#4A237A] text-xs font-medium whitespace-nowrap transition-colors"
                >
                  Return to All Results
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                {visibleImages.map((img) => (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => setSelectedImage(img)}
                    className="group text-left rounded-2xl border border-[#E4DDEE] bg-white overflow-hidden hover:border-[#9E84CE] transition-colors focus:outline-none focus:ring-2 focus:ring-[#7A56B8]"
                  >
                    <div className="aspect-[4/3] w-full bg-[#EFEAF6] overflow-hidden">
                      <img
                        src={img.thumbnailUrl}
                        alt={img.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() => markImageFailed(img.thumbnailUrl)}
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                      />
                    </div>
                    <div className="p-2.5 space-y-0.5">
                      <div className="text-xs font-medium text-[#2E223D] truncate">{img.title}</div>
                      <div className="text-[11px] text-[#7D748E] truncate">{img.sourceName}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {/* All Results View */}
        {!loading && viewTab === 'all' && (
          <>
            {/* Calm Grounded Synthesis */}
            {payload?.summary && (
              <section className="rounded-2xl border border-[#E4DDEE] bg-white p-6 space-y-2.5">
                <div className="text-xs font-medium text-[#655B75]">Calm Overview</div>
                <div className="text-[15px] text-[#2E223D] leading-relaxed whitespace-pre-line max-w-[68ch]">
                  {payload.summary}
                </div>
              </section>
            )}

            {/* Inline Image Preview Gallery */}
            {visibleImages.length > 0 && (
              <section aria-label={`Images for ${query}`} className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-xs font-semibold text-[#4A237A] uppercase tracking-wider">
                    <ImageIcon className="w-3.5 h-3.5 text-[#7A56B8]" aria-hidden="true" />
                    <span>Images for &ldquo;{query}&rdquo;</span>
                  </h2>
                  <button
                    type="button"
                    onClick={() => setViewTab('images')}
                    className="text-xs font-medium text-[#5B2D9E] hover:underline underline-offset-4 whitespace-nowrap"
                  >
                    View all {visibleImages.length} images
                  </button>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                  {visibleImages.slice(0, 6).map((img) => (
                    <button
                      key={img.id}
                      type="button"
                      onClick={() => setSelectedImage(img)}
                      title={img.title}
                      className="group relative aspect-[4/3] rounded-xl border border-[#E4DDEE] bg-[#EFEAF6] overflow-hidden hover:border-[#7A56B8] transition-colors focus:outline-none focus:ring-2 focus:ring-[#7A56B8]"
                    >
                      <img
                        src={img.thumbnailUrl}
                        alt={img.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() => markImageFailed(img.thumbnailUrl)}
                        className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-200"
                      />
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Paginated Results */}
            <div className="divide-y divide-[#EAE4F2] border-y border-[#EAE4F2]">
              {paged.items.length === 0 ? (
                <div className="py-12 text-center space-y-3">
                  <p className="text-sm text-[#655B75]">
                    No matching results were found for "{query}".
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('zen://library')}
                    className="px-4 py-2 rounded-xl bg-[#ECE7F6] hover:bg-[#E0D7F0] text-[#4A237A] text-xs font-medium whitespace-nowrap transition-colors"
                  >
                    Browse Reading Room
                  </button>
                </div>
              ) : (
                paged.items.map((item) => {
                  const thumb = item.imageUrl && !failedImageUrls[item.imageUrl] ? item.imageUrl : null;
                  return (
                    <article key={item.id} className="py-5 flex items-start justify-between gap-4">
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex items-center gap-2 text-xs text-[#655B75]">
                          {item.source === 'web' ? (
                            <Globe className="w-3.5 h-3.5 shrink-0 text-[#7A56B8]" aria-hidden="true" />
                          ) : (
                            <BookOpen className="w-3.5 h-3.5 shrink-0 text-[#7A56B8]" aria-hidden="true" />
                          )}
                          <span className="truncate">{item.domain}</span>
                          <span aria-hidden="true">·</span>
                          <span className="whitespace-nowrap">
                            {item.source === 'web' ? 'Web result' : 'Offline & local'}
                          </span>
                        </div>

                        <h2 className="font-display text-[17px] font-semibold text-[#4A237A] hover:text-[#5B2D9E] leading-snug">
                          <button
                            type="button"
                            onClick={() => {
                              if (item.source === 'web') {
                                onNavigate(item.url);
                              } else if (item.content) {
                                onOpenReader(item.title, item.content, item.domain);
                              } else {
                                onNavigate(item.url);
                              }
                            }}
                            className="text-left hover:underline underline-offset-4"
                          >
                            {item.title}
                          </button>
                        </h2>

                        <p className="text-[14px] text-[#5C536B] leading-relaxed max-w-[68ch]">
                          {item.snippet}
                        </p>

                        {item.source === 'web' && (
                          <div className="pt-1 flex items-center gap-4 text-xs font-medium text-[#5B2D9E]">
                            <button
                              type="button"
                              onClick={() => onNavigate(item.url)}
                              className="hover:underline underline-offset-4 whitespace-nowrap"
                            >
                              Mirror &amp; browse offline
                            </button>
                          </div>
                        )}
                      </div>

                      {thumb && (
                        <button
                          type="button"
                          onClick={() => openImageForResult(item)}
                          title={`Preview image for ${item.title}`}
                          className="shrink-0 w-24 h-20 rounded-xl border border-[#E4DDEE] bg-[#EFEAF6] overflow-hidden hover:border-[#7A56B8] transition-colors"
                        >
                          <img
                            src={thumb}
                            alt={item.title}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onError={() => markImageFailed(thumb)}
                            className="w-full h-full object-cover"
                          />
                        </button>
                      )}
                    </article>
                  );
                })
              )}
            </div>

            {/* Discrete Hard Pagination Controls */}
            {paged.totalItems > 0 && (
              <nav
                aria-label="Search result pages"
                className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2"
              >
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={paged.isFirstPage}
                  className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                    paged.isFirstPage
                      ? 'text-[#A8A0B6] cursor-not-allowed'
                      : 'bg-white border border-[#DED7EA] text-[#2E223D] hover:bg-[#F2EEF8]'
                  }`}
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Previous</span>
                </button>

                <div className="flex flex-col items-center gap-1.5">
                  <div className="flex items-center gap-1">
                    {Array.from({ length: paged.totalPages }, (_, i) => i + 1).map((pageNum) => (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => setCurrentPage(pageNum)}
                        aria-current={pageNum === paged.page ? 'page' : undefined}
                        className={`w-8 h-8 rounded-lg text-xs font-medium tabular-nums transition-colors ${
                          pageNum === paged.page
                            ? 'bg-[#4A237A] text-white'
                            : 'text-[#655B75] hover:bg-[#ECE7F6]'
                        }`}
                      >
                        {pageNum}
                      </button>
                    ))}
                  </div>
                  <span className="text-[11px] text-[#7D748E]">
                    Natural stopping point · Page {paged.page} of {paged.totalPages}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(paged.totalPages, p + 1))}
                  disabled={paged.isLastPage}
                  className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                    paged.isLastPage
                      ? 'text-[#A8A0B6] cursor-not-allowed'
                      : 'bg-white border border-[#DED7EA] text-[#2E223D] hover:bg-[#F2EEF8]'
                  }`}
                >
                  <span>Next</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </nav>
            )}
          </>
        )}
      </div>

      {/* Image Preview Lightbox Modal */}
      {selectedImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={selectedImage.title}
          onClick={() => setSelectedImage(null)}
          className="fixed inset-0 z-50 bg-[#1F172B]/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl rounded-2xl border border-[#DED7EA] bg-white overflow-hidden shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#EAE4F2]">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-[#2E223D] truncate">{selectedImage.title}</h3>
                <p className="text-xs text-[#655B75] truncate tabular-nums">
                  {selectedImage.sourceName}
                  {selectedImage.width && selectedImage.height
                    ? ` · ${selectedImage.width} × ${selectedImage.height}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedImage(null)}
                aria-label="Close image preview"
                className="p-1.5 rounded-lg text-[#655B75] hover:bg-[#F2EEF8] hover:text-[#2E223D] transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-[#F6F3FA] flex items-center justify-center max-h-[64vh] overflow-hidden">
              <img
                src={selectedImage.imageUrl}
                alt={selectedImage.title}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  const target = e.currentTarget;
                  if (target.src !== selectedImage.thumbnailUrl) {
                    target.src = selectedImage.thumbnailUrl;
                  }
                }}
                className="max-h-[64vh] w-full object-contain"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 px-4 py-3 border-t border-[#EAE4F2] bg-white">
              <button
                type="button"
                onClick={() => {
                  const dest = selectedImage.sourceUrl;
                  setSelectedImage(null);
                  onNavigate(dest);
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#4A237A] hover:bg-[#3A1B61] text-white text-xs font-medium whitespace-nowrap transition-colors"
              >
                <span>Open source page</span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedImage(null)}
                className="px-3.5 py-2 rounded-xl border border-[#DED7EA] bg-white hover:bg-[#F2EEF8] text-[#2E223D] text-xs font-medium whitespace-nowrap transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
