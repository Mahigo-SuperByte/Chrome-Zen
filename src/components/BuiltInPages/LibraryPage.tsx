import React from 'react';
import { BookOpen } from 'lucide-react';
import { LIBRARY_ARTICLES } from '../../data/zenContent';

interface LibraryPageProps {
  onOpenArticle: (title: string, content: string, subtitle?: string) => void;
  onNavigate: (url: string) => void;
}

export const LibraryPage: React.FC<LibraryPageProps> = ({ onOpenArticle, onNavigate }) => {
  return (
    <div className="min-h-full bg-[#F9F7FC] text-[#2E223D] py-10 px-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E6E0F0] pb-5">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[#1E1926]">
              Reading Room
            </h1>
            <p className="text-sm text-[#655B75] mt-1">
              Curated offline-ready essays prepared for Sunset Reader Mode.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('zen://offline')}
            className="text-xs font-medium text-[#5B2D9E] hover:underline underline-offset-4"
          >
            View Offline Library
          </button>
        </header>

        <div className="divide-y divide-[#EAE4F2] border-b border-[#EAE4F2]">
          {LIBRARY_ARTICLES.map((article) => (
            <article key={article.id} className="py-6 space-y-2.5">
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#655B75]">
                <span>{article.category}</span>
                <span aria-hidden="true">·</span>
                <span>{article.author}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{article.readTime}</span>
              </div>

              <h2 className="font-display text-xl font-semibold text-[#1E1926] leading-snug">
                <button
                  type="button"
                  onClick={() =>
                    onOpenArticle(article.title, article.content, `${article.author} · ${article.readTime}`)
                  }
                  className="text-left hover:text-[#4A237A] transition-colors"
                >
                  {article.title}
                </button>
              </h2>

              <p className="text-[15px] text-[#5C536B] leading-relaxed max-w-[66ch]">
                {article.summary}
              </p>

              <div className="pt-1 flex items-center gap-5 text-xs font-medium text-[#5B2D9E]">
                <button
                  type="button"
                  onClick={() =>
                    onOpenArticle(article.title, article.content, `${article.author} · ${article.readTime}`)
                  }
                  className="flex items-center gap-1.5 hover:underline underline-offset-4"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Open in Sunset Reader</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
};
