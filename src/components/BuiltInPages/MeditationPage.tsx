import React, { useState, useEffect } from 'react';
import { Play, Pause, RotateCcw } from 'lucide-react';

export const MeditationPage: React.FC = () => {
  const [isActive, setIsActive] = useState(false);
  const [duration, setDuration] = useState(300);
  const [secondsLeft, setSecondsLeft] = useState(300);
  const [phase, setPhase] = useState<'Inhale' | 'Hold' | 'Exhale' | 'Rest'>('Inhale');

  useEffect(() => {
    if (!isActive || secondsLeft <= 0) {
      if (secondsLeft === 0) setIsActive(false);
      return;
    }
    const timer = setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [isActive, secondsLeft]);

  useEffect(() => {
    if (!isActive) return;
    let step = 0;
    const breathInterval = setInterval(() => {
      step = (step + 1) % 4;
      if (step === 0) setPhase('Inhale');
      else if (step === 1) setPhase('Hold');
      else if (step === 2) setPhase('Exhale');
      else setPhase('Rest');
    }, 4000);
    return () => clearInterval(breathInterval);
  }, [isActive]);

  const formatTime = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const s = secs % 60;
    return `${mins}:${s < 10 ? '0' : ''}${s}`;
  };

  const selectDuration = (secs: number) => {
    setIsActive(false);
    setDuration(secs);
    setSecondsLeft(secs);
    setPhase('Inhale');
  };

  return (
    <div className="min-h-full bg-[#F9F7FC] text-[#2E223D] py-12 px-6 flex items-center justify-center">
      <div className="max-w-md w-full text-center space-y-8">
        <header className="space-y-2">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#1E1926]">
            Meditation
          </h1>
          <p className="text-sm text-[#655B75]">
            Return to a steady four-second breath cycle.
          </p>
        </header>

        <div className="relative w-60 h-60 mx-auto flex items-center justify-center">
          <div
            className={`absolute inset-0 rounded-full bg-[#B49FD8]/22 ${
              isActive ? 'animate-zen-breathe-8s' : ''
            }`}
          />
          <div className="relative w-44 h-44 rounded-full bg-white border border-[#DDD5EB] flex flex-col items-center justify-center gap-1.5">
            <span className="font-display text-4xl font-medium tracking-tight text-[#2E223D] tabular-nums">
              {formatTime(secondsLeft)}
            </span>
            <span className="text-xs font-medium text-[#5B2D9E]" aria-live="polite">
              {isActive ? phase : secondsLeft === 0 ? 'Complete' : 'Ready'}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => setIsActive((v) => !v)}
            className="flex items-center gap-2 py-2.5 px-6 rounded-full bg-[#4A237A] hover:bg-[#3A1B61] text-white text-sm font-medium transition-colors"
          >
            {isActive ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            <span>{isActive ? 'Pause' : 'Begin'}</span>
          </button>

          <button
            type="button"
            onClick={() => selectDuration(duration)}
            aria-label="Reset meditation timer"
            className="w-10 h-10 rounded-full bg-white border border-[#DED7EA] hover:bg-[#F2EEF8] flex items-center justify-center text-[#4A237A] transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        <div className="flex justify-center gap-2">
          {[180, 300, 600, 900].map((secs) => (
            <button
              key={secs}
              type="button"
              onClick={() => selectDuration(secs)}
              className={`py-1.5 px-3.5 rounded-xl text-xs font-medium tabular-nums transition-colors ${
                duration === secs
                  ? 'bg-[#ECE7F6] text-[#4A237A]'
                  : 'text-[#655B75] hover:bg-white'
              }`}
            >
              {secs / 60} min
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
