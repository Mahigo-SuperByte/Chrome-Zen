import React, { useState } from 'react';
import { X, Sun, Moon, Bookmark, BookmarkCheck } from 'lucide-react';
import type { RenderedPage } from '../types';
import { sanitizeHref } from '../utils/browserLogic';

interface SunsetReaderProps {
  title: string;
  subtitle?: string;
  content?: string;
  page?: RenderedPage;
  isSavedOffline?: boolean;
  onSaveOffline?: () => void;
  onOpenLink?: (url: string) => void;
  onClose: () => void;
}

export const SunsetReader: React.FC<SunsetReaderProps> = ({
  title,
  subtitle,
  content,
  page,
  isSavedOffline = false,
  onSaveOffline,
  onOpenLink,
  onClose,
}) => {
  const [fontSize, setFontSize] = useState<'normal' | 'large' | 'xlarge'>('normal');
  const [fontFamily, setFontFamily] = useState<'serif' | 'sans'>('serif');
  const [tone, setTone] = useState<'dusk' | 'twilight'>('dusk');

  const sizeClass =
    fontSize === 'xlarge'
      ? 'text-[21px] leading-[1.82]'
      : fontSize === 'large'
        ? 'text-[18.5px] leading-[1.78]'
        : 'text-[16.5px] leading-[1.75]';

  const palette =
    tone === 'twilight'
      ? {
          bg: 'bg-[#221B28] text-[#EDE6F0]',
          muted: 'text-[#B8AAC4]',
          heading: 'text-[#F7F2FA]',
          border: 'border-[#3C3047]',
          control: 'bg-[#2F2538] text-[#E6DCEB]',
          activeControl: 'bg-[#5B2D9E] text-white',
          quote: 'bg-[#2B2233] border-[#4A3C58] text-[#E8DFED]',
          link: 'text-[#C8B5EA] hover:text-white underline underline-offset-4',
        }
      : {
          bg: 'bg-[#F7EFE6] text-[#463026]',
          muted: 'text-[#7A6154]',
          heading: 'text-[#311F17]',
          border: 'border-[#E4D5C6]',
          control: 'bg-[#EDE1D4] text-[#463026]',
          activeControl: 'bg-[#FFFFFF] text-[#311F17]',
          quote: 'bg-[#F0E6DA] border-[#DFCFBE] text-[#4F372C]',
          link: 'text-[#5B2D9E] hover:text-[#4A237A] underline underline-offset-4',
        };

  const strippedTotal = page
    ? page.strippedStats.scriptsRemoved +
      page.strippedStats.mediaBlocked +
      page.strippedStats.overlaysRemoved +
      page.strippedStats.adsRemoved
    : 0;

  return (
    <article className={`min-h-full ${palette.bg} transition-colors duration-200 py-10 px-6`}>
      <div className="max-w-[68ch] mx-auto space-y-8">
        {/* Reader Controls */}
        <div className={`flex flex-wrap items-center justify-between gap-3 border-b ${palette.border} pb-4`}>
          <div className={`flex items-center gap-2 text-xs font-medium ${palette.muted}`}>
            {tone === 'twilight' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            <span>Sunset Reader Mode</span>
            {page?.readingMinutes && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{page.readingMinutes} min read</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Font family */}
            <div className={`flex items-center gap-0.5 p-0.5 rounded-lg ${palette.control}`}>
              <button
                type="button"
                onClick={() => setFontFamily('serif')}
                className={`px-2 py-1 rounded-md text-xs font-reader-serif ${
                  fontFamily === 'serif' ? palette.activeControl : palette.muted
                }`}
              >
                Serif
              </button>
              <button
                type="button"
                onClick={() => setFontFamily('sans')}
                className={`px-2 py-1 rounded-md text-xs ${
                  fontFamily === 'sans' ? palette.activeControl : palette.muted
                }`}
              >
                Sans
              </button>
            </div>

            {/* Font size */}
            <div className={`flex items-center gap-0.5 p-0.5 rounded-lg ${palette.control}`}>
              {(['normal', 'large', 'xlarge'] as const).map((sz, i) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setFontSize(sz)}
                  aria-label={`Set text size ${sz}`}
                  className={`px-2 py-1 rounded-md text-xs font-medium ${
                    fontSize === sz ? palette.activeControl : palette.muted
                  }`}
                >
                  {i === 0 ? 'A' : i === 1 ? 'A+' : 'A++'}
                </button>
              ))}
            </div>

            {/* Dusk / Twilight tone */}
            <button
              type="button"
              onClick={() => setTone((prev) => (prev === 'dusk' ? 'twilight' : 'dusk'))}
              aria-label={tone === 'dusk' ? 'Switch to dark twilight reader' : 'Switch to warm dusk paper'}
              className={`p-1.5 rounded-lg ${palette.control} transition-colors`}
            >
              {tone === 'dusk' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            </button>

            {onSaveOffline && (
              <button
                type="button"
                onClick={onSaveOffline}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${palette.control} transition-colors whitespace-nowrap`}
              >
                {isSavedOffline ? (
                  <>
                    <BookmarkCheck className="w-3.5 h-3.5" />
                    <span>Saved Offline</span>
                  </>
                ) : (
                  <>
                    <Bookmark className="w-3.5 h-3.5" />
                    <span>Save Offline</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium ${palette.control} transition-colors whitespace-nowrap`}
            >
              <X className="w-3.5 h-3.5" />
              <span>Exit</span>
            </button>
          </div>
        </div>

        {/* Title & Quiet Metadata */}
        <header className="space-y-3">
          <h1
            className={`${
              fontFamily === 'serif' ? 'font-reader-serif' : 'font-display'
            } text-3xl sm:text-[38px] font-medium tracking-tight leading-[1.18] ${palette.heading} text-balance`}
          >
            {title}
          </h1>
          <p className={`text-xs ${palette.muted} flex flex-wrap items-center gap-x-2 gap-y-1`}>
            {page?.siteName && <span>{page.siteName}</span>}
            {page?.byline && (
              <>
                <span aria-hidden="true">·</span>
                <span>{page.byline}</span>
              </>
            )}
            {subtitle && !page?.siteName && <span>{subtitle}</span>}
            {page && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {strippedTotal > 0 ? `${strippedTotal} clutter elements stripped` : 'Autoplay & pop-ups blocked'}
                </span>
              </>
            )}
            {!page && <span>Warm dusk canvas · Autoplay blocked · Zero clutter</span>}
          </p>
        </header>

        {/* Body Content */}
        <div
          className={`${fontFamily === 'serif' ? 'font-reader-serif' : ''} ${sizeClass} space-y-5 border-t ${
            palette.border
          } pt-8`}
        >
          {page && page.blocks.length > 0 ? (
            page.blocks.map((block, index) => {
              if (block.type === 'heading') {
                return (
                  <h2
                    key={index}
                    className={`font-semibold tracking-tight pt-4 ${palette.heading} ${
                      (block.level ?? 2) <= 2 ? 'text-2xl' : 'text-xl'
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
                    className={`rounded-2xl border px-6 py-4 italic text-[0.96em] leading-relaxed ${palette.quote}`}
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
          ) : (
            <div className="whitespace-pre-line space-y-5">
              {(content ?? '').split(/\n{2,}/).map((para, idx) => (
                <p key={idx}>{para.trim()}</p>
              ))}
            </div>
          )}
        </div>

        {/* Safe Extracted Links */}
        {page && page.links.length > 0 && onOpenLink && (
          <section className={`pt-8 border-t ${palette.border} space-y-3`}>
            <h2 className={`text-sm font-medium ${palette.muted}`}>Referenced links</h2>
            <ul className="space-y-2 text-sm">
              {page.links.slice(0, 8).map((link, idx) => {
                const safe = sanitizeHref(link.href);
                if (!safe) return null;
                return (
                  <li key={idx}>
                    <button
                      type="button"
                      onClick={() => onOpenLink(safe)}
                      className={`${palette.link} text-left`}
                    >
                      {link.text}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <footer className={`pt-10 border-t ${palette.border} text-center text-xs ${palette.muted}`}>
          Sunset Reader · Quiet reading without distractions
        </footer>
      </div>
    </article>
  );
};
