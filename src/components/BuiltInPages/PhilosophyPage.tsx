import React from 'react';
import { PHILOSOPHY_ESSAYS } from '../../data/zenContent';

interface PhilosophyPageProps {
  onOpenReader: (title: string, content: string, subtitle?: string) => void;
}

export const PhilosophyPage: React.FC<PhilosophyPageProps> = ({ onOpenReader }) => {
  return (
    <div className="min-h-full bg-[#F9F7FC] text-[#2E223D] py-10 px-6">
      <div className="max-w-3xl mx-auto space-y-8">
        <header className="border-b border-[#E6E0F0] pb-5">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#1E1926]">
            Philosophy
          </h1>
          <p className="text-sm text-[#655B75] mt-1">
            Short essays on attention, intentional technology, and calm browser design.
          </p>
        </header>

        <blockquote className="rounded-2xl bg-[#F2EEF8] border border-[#E2DAF0] p-6 space-y-2">
          <p className="font-reader-serif text-lg italic text-[#2E223D] leading-relaxed">
            “Dwell on the beauty of life. Watch the stars, and see yourself running with them.”
          </p>
          <footer className="text-xs text-[#655B75]">Marcus Aurelius, Meditations</footer>
        </blockquote>

        <div className="divide-y divide-[#EAE4F2] border-y border-[#EAE4F2]">
          {PHILOSOPHY_ESSAYS.map((essay) => (
            <article key={essay.id} className="py-6 space-y-3">
              <div className="text-xs text-[#655B75]">
                {essay.author} · <span className="tabular-nums">{essay.readTime}</span>
              </div>
              <h2 className="font-display text-xl font-semibold text-[#1E1926] leading-snug">
                {essay.title}
              </h2>
              <p className="text-[15px] text-[#5C536B] leading-relaxed max-w-[66ch]">
                {essay.excerpt}
              </p>
              <button
                type="button"
                onClick={() =>
                  onOpenReader(essay.title, essay.content, `${essay.author} · ${essay.readTime}`)
                }
                className="text-xs font-medium text-[#5B2D9E] hover:underline underline-offset-4"
              >
                Read full essay in Sunset Reader
              </button>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
};
