import React, { useState, useEffect, useRef } from 'react';
import { Logo } from './Logo';
import {
  Search,
  CloudRain,
  Volume2,
  VolumeX,
  BookOpen,
  Landmark,
  Library,
  Flower2,
} from 'lucide-react';

interface NewTabPageProps {
  onNavigate: (url: string) => void;
  onOpenAudioMixer: () => void;
  isRainPlaying: boolean;
  isAudioDucked: boolean;
  onToggleRain: () => void;
  activeSoundLabel: string;
  openTabsCount: number;
}

export const NewTabPage: React.FC<NewTabPageProps> = ({
  onNavigate,
  onOpenAudioMixer,
  isRainPlaying,
  isAudioDucked,
  onToggleRain,
  activeSoundLabel,
  openTabsCount,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [isBreathing, setIsBreathing] = useState(false);
  const [breathPhase, setBreathPhase] = useState<'Inhale slowly' | 'Exhale slowly'>('Inhale slowly');
  const breathTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (breathTimerRef.current) clearInterval(breathTimerRef.current);
    };
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    onNavigate(searchQuery);
  };

  const toggleBreath = () => {
    if (isBreathing) {
      if (breathTimerRef.current) clearInterval(breathTimerRef.current);
      breathTimerRef.current = null;
      setIsBreathing(false);
      setBreathPhase('Inhale slowly');
      return;
    }

    setIsBreathing(true);
    setBreathPhase('Inhale slowly');
    let step = 0;
    breathTimerRef.current = setInterval(() => {
      step += 1;
      setBreathPhase((prev) => (prev === 'Inhale slowly' ? 'Exhale slowly' : 'Inhale slowly'));
      if (step >= 4) {
        if (breathTimerRef.current) clearInterval(breathTimerRef.current);
        breathTimerRef.current = null;
        setIsBreathing(false);
      }
    }, 4000);
  };

  const shortcuts = [
    {
      label: 'Journal',
      url: 'zen://journal',
      bg: 'bg-[#ECE7F6] hover:bg-[#E4DCF2]',
      iconColor: 'text-[#6A5796]',
      Icon: BookOpen,
    },
    {
      label: 'Philosophy',
      url: 'zen://philosophy',
      bg: 'bg-[#E5ECF4] hover:bg-[#DBE5F0]',
      iconColor: 'text-[#556B8A]',
      Icon: Landmark,
    },
    {
      label: 'Library',
      url: 'zen://library',
      bg: 'bg-[#E6EEF2] hover:bg-[#DCE7ED]',
      iconColor: 'text-[#546E7D]',
      Icon: Library,
    },
    {
      label: 'Meditation',
      url: 'zen://meditation',
      bg: 'bg-[#EFE7F2] hover:bg-[#E7DCEC]',
      iconColor: 'text-[#785B85]',
      Icon: Flower2,
    },
  ];

  return (
    <div className="zen-newtab-canvas min-h-full flex flex-col items-center justify-center px-5 sm:px-6 py-5 sm:py-10 text-[#2E223D]">
      <div className="w-full max-w-[600px] mx-auto flex flex-col items-center text-center">
        {/* Emblem & Wordmark */}
        <div className="flex flex-col items-center gap-2.5 sm:gap-4 mb-5 sm:mb-7">
          <Logo size={88} className="w-[72px] h-[72px] sm:w-[88px] sm:h-[88px]" />
          <h1 className="font-display text-[32px] sm:text-[40px] font-semibold tracking-[-0.025em] text-[#1E1926] leading-tight">
            Chrome Zen
          </h1>
        </div>

        {/* Calm Omnibox Search */}
        <form onSubmit={handleSearchSubmit} className="w-full mb-5" role="search" aria-label="Search the web with intention">
          <label htmlFor="zen-newtab-search" className="sr-only">
            Where would you like to go with intention?
          </label>
          <div className="flex items-center rounded-full bg-white border border-[#E0D9EB] focus-within:border-[#7A56B8] transition-colors px-4 sm:px-5 py-3.5">
            <Search className="w-[18px] h-[18px] text-[#7D748E] mr-2.5 sm:mr-3 shrink-0" aria-hidden="true" />
            <input
              id="zen-newtab-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Where would you like to go with intention?"
              className="w-full bg-transparent text-[13.5px] sm:text-[15px] text-[#2E223D] placeholder:text-[#7D748E] focus:outline-none"
            />
          </div>
        </form>

        {/* Two Calm Frosted Widgets */}
        <div className="grid grid-cols-1 sm:grid-cols-[1.35fr_1fr] gap-3 w-full mb-5">
          {/* Breathing Prompt Card */}
          <button
            type="button"
            onClick={toggleBreath}
            aria-pressed={isBreathing}
            className="flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-white/75 hover:bg-white border border-[#E2DCEB] transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7A56B8]"
          >
            <div className="relative w-8 h-8 shrink-0 flex items-center justify-center" aria-hidden="true">
              <div
                className={`absolute inset-0 rounded-full bg-[#B49FD8]/35 border border-[#B49FD8]/60 ${
                  isBreathing ? 'animate-zen-breathe-8s' : ''
                }`}
              />
              <div className="relative w-4 h-4 rounded-full bg-[#EAE3F6] border border-[#967CC4]/60" />
            </div>
            <div className="min-w-0">
              <div className="text-[13.5px] font-medium text-[#2E223D] leading-snug truncate">
                {isBreathing ? breathPhase : 'Take a slow breath before you browse'}
              </div>
              <div className="text-[12px] text-[#655B75] leading-snug">
                {isBreathing ? 'Click again to pause' : '4s inhale, 4s exhale'}
              </div>
            </div>
          </button>

          {/* Ambient Soundscape Quick Control */}
          <div className="flex items-center justify-between gap-2 px-4 py-3.5 rounded-2xl bg-white/75 hover:bg-white border border-[#E2DCEB] transition-colors">
            <button
              type="button"
              onClick={onOpenAudioMixer}
              className="flex items-center gap-2.5 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7A56B8] rounded-lg"
            >
              <CloudRain className="w-[18px] h-[18px] text-[#5B4F70] shrink-0" aria-hidden="true" />
              <span className="text-[13.5px] font-medium text-[#2E223D] truncate">
                {activeSoundLabel}
                <span className="text-[#655B75] font-normal">
                  {' · '}
                  {isAudioDucked ? 'Faded' : isRainPlaying ? 'On' : 'Off'}
                </span>
              </span>
            </button>
            <button
              type="button"
              onClick={onToggleRain}
              aria-label={isRainPlaying ? 'Mute ambient soundscape' : 'Play soft rain soundscape'}
              aria-pressed={isRainPlaying}
              className="p-1.5 rounded-lg text-[#5B4F70] hover:bg-[#ECE7F6] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7A56B8]"
            >
              {isRainPlaying ? (
                <Volume2 className="w-[18px] h-[18px]" />
              ) : (
                <VolumeX className="w-[18px] h-[18px] text-[#8F86A0]" />
              )}
            </button>
          </div>
        </div>

        {/* 4 Pastel Shortcut Tiles */}
        <nav aria-label="Sanctuary shortcuts" className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 w-full">
          {shortcuts.map(({ label, url, bg, iconColor, Icon }) => (
            <button
              key={label}
              type="button"
              onClick={() => onNavigate(url)}
              className={`${bg} flex flex-col items-center justify-center gap-2.5 py-5 px-3 rounded-2xl border border-black/[0.04] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7A56B8]`}
            >
              <Icon className={`w-7 h-7 stroke-[1.6] ${iconColor}`} aria-hidden="true" />
              <span className="text-[13.5px] font-medium text-[#2E223D] whitespace-nowrap">{label}</span>
            </button>
          ))}
        </nav>

        {/* Quiet Footer Status */}
        <p className="mt-5 sm:mt-8 text-[12.5px] text-[#655B75] tabular-nums">
          {openTabsCount} {openTabsCount === 1 ? 'tab' : 'tabs'} open · Mindful browsing mode active
        </p>
      </div>
    </div>
  );
};
