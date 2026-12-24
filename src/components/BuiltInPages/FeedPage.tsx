import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, BookOpen } from 'lucide-react';
import { QUIET_FEED_POSTS } from '../../data/zenContent';
import { paginateItems } from '../../utils/browserLogic';

interface FeedPageProps {
  onOpenReader: (title: string, content: string, subtitle?: string) => void;
  onNavigate: (url: string) => void;
}

const POSTS_PER_PAGE = 4;

export const FeedPage: React.FC<FeedPageProps> = ({ onOpenReader, onNavigate }) => {
  const [page, setPage] = useState(1);
  const paged = paginateItems(QUIET_FEED_POSTS, page, POSTS_PER_PAGE);

  return (
    <div className="min-h-full bg-[#F9F7FC] text-[#2E223D] py-10 px-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E6E0F0] pb-5">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[#1E1926]">
              Quiet Feed
            </h1>
            <p className="text-sm text-[#655B75] mt-1">
              Hard pagination breaks continuous reading streams into calm, numbered pages.
            </p>
          </div>
          <span className="text-xs text-[#655B75] tabular-nums">
            Page {paged.page} of {paged.totalPages}
          </span>
        </header>

        <div className="divide-y divide-[#EAE4F2] border-b border-[#EAE4F2]">
          {paged.items.map((post) => (
            <article key={post.id} className="py-6 space-y-2.5">
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#655B75]">
                <span className="font-medium text-[#4A237A]">{post.author}</span>
                <span aria-hidden="true">·</span>
                <span>{post.topic}</span>
                <span aria-hidden="true">·</span>
                <span>{post.postedAt}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{post.readTime}</span>
              </div>

              <h2 className="font-display text-lg font-semibold text-[#1E1926] leading-snug">
                {post.title}
              </h2>

              <p className="text-[15px] text-[#4E465E] leading-relaxed max-w-[66ch]">
                {post.body}
              </p>

              <div className="pt-1 flex items-center gap-4 text-xs font-medium text-[#5B2D9E]">
                <button
                  type="button"
                  onClick={() => onOpenReader(post.title, post.body, `${post.author} · ${post.topic}`)}
                  className="flex items-center gap-1.5 hover:underline underline-offset-4"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Read in Sunset Reader</span>
                </button>
                {post.url && (
                  <button
                    type="button"
                    onClick={() => onNavigate(post.url!)}
                    className="hover:underline underline-offset-4"
                  >
                    Open link
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>

        {/* Natural Stopping Point */}
        <div className="rounded-2xl bg-[#F2EEF8] border border-[#E2DAF0] p-5 text-center space-y-3">
          <p className="text-sm font-medium text-[#2E223D]">
            {paged.isLastPage
              ? 'You reached the end of this edition.'
              : `End of page ${paged.page} — a natural stopping point.`}
          </p>
          <p className="text-xs text-[#655B75]">
            {paged.isLastPage
              ? 'You are all caught up. Close this tab or return to your sanctuary.'
              : 'Pause here if you have read enough, or turn deliberately to the next page.'}
          </p>

          <div className="flex items-center justify-center gap-3 pt-1">
            <button
              type="button"
              disabled={paged.isFirstPage}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="flex items-center gap-1 px-3.5 py-2 rounded-xl bg-white border border-[#DED7EA] text-xs font-medium text-[#2E223D] disabled:opacity-40 hover:bg-[#FAF8FD] transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Previous</span>
            </button>

            <div className="flex items-center gap-1">
              {Array.from({ length: paged.totalPages }, (_, i) => i + 1).map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => setPage(num)}
                  aria-current={num === paged.page ? 'page' : undefined}
                  className={`w-8 h-8 rounded-lg text-xs font-medium tabular-nums transition-colors ${
                    num === paged.page
                      ? 'bg-[#4A237A] text-white'
                      : 'text-[#655B75] hover:bg-white'
                  }`}
                >
                  {num}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={paged.isLastPage}
              onClick={() => setPage((p) => Math.min(paged.totalPages, p + 1))}
              className="flex items-center gap-1 px-3.5 py-2 rounded-xl bg-white border border-[#DED7EA] text-xs font-medium text-[#2E223D] disabled:opacity-40 hover:bg-[#FAF8FD] transition-colors"
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
