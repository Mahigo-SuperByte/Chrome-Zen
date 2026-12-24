import React, { useRef, useState } from 'react';
import {
  Globe,
  Trash2,
  BookOpen,
  Search,
  Download,
  Upload,
  Archive,
  Layers,
} from 'lucide-react';
import type { OfflineMirror, OfflineSnapshot } from '../../types';
import { formatBytes } from '../../utils/browserLogic';

interface OfflineLibraryPageProps {
  mirrors: OfflineMirror[];
  snapshots: OfflineSnapshot[];
  onOpenMirror: (mirror: OfflineMirror) => void;
  onDeleteMirror: (id: string) => void;
  onImportZip: (file: File) => Promise<void>;
  onOpenSnapshot: (snapshot: OfflineSnapshot) => void;
  onDeleteSnapshot: (id: string) => void;
  onFetchUrl: (url: string) => void;
}

export const OfflineLibraryPage: React.FC<OfflineLibraryPageProps> = ({
  mirrors,
  snapshots,
  onOpenMirror,
  onDeleteMirror,
  onImportZip,
  onOpenSnapshot,
  onDeleteSnapshot,
  onFetchUrl,
}) => {
  const [urlInput, setUrlInput] = useState('');
  const [filter, setFilter] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const q = filter.trim().toLowerCase();
  const filteredMirrors = mirrors.filter(
    (m) =>
      !q ||
      m.title.toLowerCase().includes(q) ||
      m.rootUrl.toLowerCase().includes(q) ||
      m.siteName.toLowerCase().includes(q)
  );
  const filteredSnapshots = snapshots.filter(
    (s) =>
      !q ||
      s.title.toLowerCase().includes(q) ||
      s.url.toLowerCase().includes(q)
  );

  const handleSaveUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    onFetchUrl(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    setUrlInput('');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    setImporting(true);
    try {
      await onImportZip(file);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Could not import that ZIP archive.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="min-h-full bg-[#F9F7FC] text-[#2E223D] py-10 px-6">
      <div className="max-w-3xl mx-auto space-y-8">
        <header className="border-b border-[#E6E0F0] pb-5 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[#1E1926]">
              Offline Library &amp; ZIP Mirrors
            </h1>
            <p className="text-sm text-[#655B75] mt-1">
              Mirror any live website into a portable ZIP archive (like wget) and browse it offline inside Chrome Zen.
            </p>
          </div>

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".zip,application/zip"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 px-4 py-2 rounded-full border border-[#DED7EA] bg-white hover:bg-[#F2EEF8] disabled:opacity-50 text-xs font-medium text-[#4A237A] transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{importing ? 'Importing ZIP…' : 'Open Website .ZIP'}</span>
            </button>
          </div>
        </header>

        {importError && (
          <div className="rounded-xl bg-[#F2EEF8] border border-[#DDD5EB] px-4 py-2.5 text-xs text-[#4A237A]">
            {importError}
          </div>
        )}

        {/* Mirror Any URL Form */}
        <form onSubmit={handleSaveUrl} className="flex flex-col sm:flex-row gap-2.5">
          <div className="flex-1 flex items-center rounded-full bg-white border border-[#DED7EA] focus-within:border-[#7A56B8] px-4 py-2.5 transition-colors">
            <Globe className="w-4 h-4 text-[#7D748E] mr-2.5 shrink-0" aria-hidden="true" />
            <label htmlFor="offline-url-input" className="sr-only">
              Website URL to mirror into ZIP
            </label>
            <input
              id="offline-url-input"
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="Enter any URL (e.g. google.com or example.com)…"
              className="w-full bg-transparent text-sm text-[#2E223D] placeholder:text-[#7D748E] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-full bg-[#4A237A] hover:bg-[#3A1B61] text-white text-xs font-medium whitespace-nowrap transition-colors"
          >
            <Archive className="w-4 h-4" />
            <span>Mirror to ZIP &amp; Browse</span>
          </button>
        </form>

        {/* Filter */}
        {mirrors.length + snapshots.length > 2 && (
          <div className="flex items-center rounded-xl bg-white border border-[#E6E0F0] px-3.5 py-2">
            <Search className="w-4 h-4 text-[#7D748E] mr-2 shrink-0" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter saved ZIP mirrors and snapshots…"
              className="w-full bg-transparent text-xs text-[#2E223D] placeholder:text-[#7D748E] focus:outline-none"
            />
          </div>
        )}

        {/* Section 1: Website ZIP Mirrors */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-medium text-[#655B75] flex items-center gap-1.5">
              <Archive className="w-3.5 h-3.5 text-[#7A56B8]" />
              <span>Website ZIP Mirrors ({filteredMirrors.length})</span>
            </h2>
          </div>

          <div className="divide-y divide-[#EAE4F2] border-y border-[#EAE4F2]">
            {filteredMirrors.length === 0 ? (
              <div className="py-9 text-center text-sm text-[#655B75]">
                No mirrored websites yet. Enter any URL above to capture it to a ZIP mirror, or import an existing website .zip file.
              </div>
            ) : (
              filteredMirrors.map((m) => (
                <div key={m.id} className="py-4 flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-xs text-[#655B75] flex flex-wrap items-center gap-x-2">
                      <span>{m.siteName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {m.pageCount} {m.pageCount === 1 ? 'page' : 'pages'}
                      </span>
                      {typeof m.cssCount === 'number' && m.cssCount > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{m.cssCount} CSS</span>
                        </>
                      )}
                      {typeof m.jsCount === 'number' && m.jsCount > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{m.jsCount} JS</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {m.assetCount} {m.assetCount === 1 ? 'asset' : 'assets'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatBytes(m.zipBytes)}</span>
                      {m.source === 'imported-zip' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Imported ZIP</span>
                        </>
                      )}
                    </div>
                    <h3 className="font-display text-base font-semibold text-[#2E223D]">
                      <button
                        type="button"
                        onClick={() => onOpenMirror(m)}
                        className="text-left hover:text-[#4A237A] hover:underline underline-offset-4"
                      >
                        {m.title}
                      </button>
                    </h3>
                    <p className="text-xs font-mono-url text-[#7D748E] truncate">{m.rootUrl}</p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 pt-1">
                    <button
                      type="button"
                      onClick={() => onOpenMirror(m)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#ECE7F6] hover:bg-[#DFD6F0] text-[#4A237A] text-xs font-medium transition-colors"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      <span>Browse</span>
                    </button>
                    <a
                      href={`/api/mirror/${encodeURIComponent(m.id)}/download`}
                      download
                      aria-label={`Download ZIP mirror for ${m.title}`}
                      className="p-1.5 rounded-lg text-[#5B5368] hover:text-[#4A237A] hover:bg-[#ECE7F6] transition-colors"
                      title="Download .zip"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => onDeleteMirror(m.id)}
                      aria-label={`Delete mirror ${m.title}`}
                      className="p-1.5 rounded-lg text-[#8F86A0] hover:text-[#4A237A] hover:bg-[#ECE7F6] transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Section 2: Reader Article Snapshots */}
        <section className="space-y-3">
          <h2 className="text-xs font-medium text-[#655B75] flex items-center gap-1.5">
            <BookOpen className="w-3.5 h-3.5 text-[#7A56B8]" />
            <span>Saved Reader Articles ({filteredSnapshots.length})</span>
          </h2>
          <div className="divide-y divide-[#EAE4F2] border-y border-[#EAE4F2]">
            {filteredSnapshots.length === 0 ? (
              <div className="py-8 text-center text-sm text-[#655B75]">
                No reader articles saved yet. Switch any site to Reader View and click “Save Offline”.
              </div>
            ) : (
              filteredSnapshots.map((snap) => (
                <div key={snap.id} className="py-4 flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-xs text-[#655B75] flex flex-wrap items-center gap-x-2">
                      <span>{snap.siteName || 'Saved page'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{snap.readingMinutes} min read</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{new Date(snap.savedAt).toLocaleDateString()}</span>
                    </div>
                    <h3 className="font-display text-base font-semibold text-[#2E223D]">
                      <button
                        type="button"
                        onClick={() => onOpenSnapshot(snap)}
                        className="text-left hover:text-[#4A237A] hover:underline underline-offset-4"
                      >
                        {snap.title}
                      </button>
                    </h3>
                    {snap.description && (
                      <p className="text-xs text-[#655B75] leading-relaxed line-clamp-2">
                        {snap.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0 pt-1">
                    <button
                      type="button"
                      onClick={() => onOpenSnapshot(snap)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#ECE7F6] hover:bg-[#DFD6F0] text-[#4A237A] text-xs font-medium transition-colors"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Read</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSnapshot(snap.id)}
                      aria-label={`Delete offline copy of ${snap.title}`}
                      className="p-1.5 rounded-lg text-[#8F86A0] hover:text-[#4A237A] hover:bg-[#ECE7F6] transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
