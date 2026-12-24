import React, { useState } from 'react';
import { Search, RotateCcw, Trash2, Archive } from 'lucide-react';
import type { Tab } from '../../types';

interface ArchivePageProps {
  archivedTabs: Tab[];
  onRestoreTab: (tab: Tab) => void;
  onDeleteArchivedTab: (id: string) => void;
  onClearArchive: () => void;
}

export const ArchivePage: React.FC<ArchivePageProps> = ({
  archivedTabs,
  onRestoreTab,
  onDeleteArchivedTab,
  onClearArchive,
}) => {
  const [search, setSearch] = useState('');

  const filtered = archivedTabs.filter(
    (t) =>
      t.title.toLowerCase().includes(search.toLowerCase()) ||
      t.url.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="min-h-full bg-[#F9F7FC] text-[#2E223D] py-10 px-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E6E0F0] pb-5">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[#1E1926]">
              Quiet Archive
            </h1>
            <p className="text-sm text-[#655B75] mt-1">
              Tabs beyond your five-tab sanctuary rest here quietly until you need them.
            </p>
          </div>
          {archivedTabs.length > 0 && (
            <button
              type="button"
              onClick={onClearArchive}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#DFD8EB] bg-white hover:bg-[#F2EEF8] text-xs font-medium text-[#655B75] hover:text-[#4A237A] transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear all</span>
            </button>
          )}
        </header>

        <div className="relative flex items-center rounded-full bg-white border border-[#DED7EA] focus-within:border-[#7A56B8] px-4 py-2.5 transition-colors">
          <Search className="w-4 h-4 text-[#7D748E] mr-2.5 shrink-0" aria-hidden="true" />
          <label htmlFor="archive-search" className="sr-only">
            Search archived tabs
          </label>
          <input
            id="archive-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search archived tabs…"
            className="w-full bg-transparent text-sm text-[#2E223D] placeholder:text-[#7D748E] focus:outline-none"
          />
        </div>

        <div className="divide-y divide-[#EAE4F2] border-y border-[#EAE4F2]">
          {filtered.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <Archive className="w-7 h-7 mx-auto text-[#B49FD8]" />
              <p className="text-sm text-[#655B75]">
                {search ? 'No archived tabs match your search.' : 'Your Quiet Archive is empty.'}
              </p>
            </div>
          ) : (
            filtered.map((tab) => (
              <div key={tab.id} className="py-4 flex items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-[#2E223D] truncate">{tab.title}</div>
                  <div className="text-xs text-[#655B75] font-mono-url truncate mt-0.5">{tab.url}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onRestoreTab(tab)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#ECE7F6] hover:bg-[#DFD6F0] text-[#4A237A] text-xs font-medium transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restore</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteArchivedTab(tab.id)}
                    aria-label={`Remove ${tab.title} from archive`}
                    className="p-1.5 rounded-lg text-[#8F86A0] hover:text-[#4A237A] hover:bg-[#ECE7F6] transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
