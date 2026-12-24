import React, { useState, useEffect } from 'react';
import { Logo } from './Logo';
import { ArrowLeft } from 'lucide-react';

interface FrictionModalProps {
  domain: string;
  seconds?: number;
  onProceed: () => void;
  onCancel: () => void;
}

export const FrictionModal: React.FC<FrictionModalProps> = ({
  domain,
  seconds = 5,
  onProceed,
  onCancel,
}) => {
  const [remaining, setRemaining] = useState(seconds);
  const canProceed = remaining <= 0;

  useEffect(() => {
    setRemaining(seconds);
    const timer = setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [seconds, domain]);

  const breathCue =
    remaining > 3 ? 'Inhale gently' : remaining > 1 ? 'Pause for a moment' : remaining === 1 ? 'Exhale softly' : 'Ready when you are';

  return (
    <div
      className="fixed inset-0 z-50 bg-[#2E1A47]/28 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="friction-heading"
    >
      <div className="bg-[#FAF8FD] border border-[#DDD5EB] rounded-3xl max-w-md w-full p-8 flex flex-col items-center text-center gap-6">
        <Logo size={52} />

        <div className="space-y-2">
          <p className="text-xs font-medium text-[#655B75]">
            Intentional pause · {domain}
          </p>
          <h2 id="friction-heading" className="font-display text-xl font-semibold text-[#2E223D] leading-snug text-balance">
            Do you really need to check this right now?
          </h2>
          <p className="text-sm text-[#655B75] leading-relaxed">
            Take a slow breath before opening a high-stimulation site.
          </p>
        </div>

        {/* Gentle 5-second breathing ring */}
        <div className="relative w-32 h-32 flex items-center justify-center my-1">
          <div className="absolute inset-0 rounded-full bg-[#B49FD8]/25 animate-zen-breathe-5s" />
          <div className="absolute inset-4 rounded-full bg-[#7A56B8]/18 animate-zen-breathe-5s" />
          <div className="relative z-10 w-20 h-20 rounded-full bg-[#4A237A] text-white flex flex-col items-center justify-center">
            <span className="text-2xl font-semibold tabular-nums leading-none">
              {canProceed ? '0' : remaining}
            </span>
            <span className="text-[11px] text-[#E4DCF2] mt-1">
              {canProceed ? 'done' : 'sec'}
            </span>
          </div>
        </div>

        <p className="text-[13px] font-medium text-[#5B2D9E]" aria-live="polite">
          {breathCue}
        </p>

        <div className="flex flex-col sm:flex-row gap-3 w-full">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-white hover:bg-[#F2EEF8] border border-[#DDD5EB] text-[#2E223D] font-medium text-sm transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Go Back</span>
          </button>

          <button
            type="button"
            onClick={onProceed}
            disabled={!canProceed}
            className={`flex-1 py-2.5 px-4 rounded-xl font-medium text-sm transition-colors whitespace-nowrap tabular-nums ${
              canProceed
                ? 'bg-[#4A237A] text-white hover:bg-[#3A1B61]'
                : 'bg-[#E9E4F2] text-[#8F86A0] cursor-not-allowed'
            }`}
          >
            {canProceed ? 'Open Site' : `Wait ${remaining}s`}
          </button>
        </div>
      </div>
    </div>
  );
};
