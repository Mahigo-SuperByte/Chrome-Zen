import React from 'react';
import { Volume2, VolumeX, X, CloudRain, Disc, Waves, Pause, Play } from 'lucide-react';
import type { AudioTrack } from '../types';

interface AmbientMixerModalProps {
  isOpen: boolean;
  onClose: () => void;
  tracks: AudioTrack[];
  masterVolume: number;
  isDucked: boolean;
  tabMediaSimulated: boolean;
  onToggleTrack: (id: AudioTrack['id']) => void;
  onTrackVolume: (id: AudioTrack['id'], volume: number) => void;
  onMasterVolume: (volume: number) => void;
  onToggleSimulatedMedia: () => void;
}

export const AmbientMixerModal: React.FC<AmbientMixerModalProps> = ({
  isOpen,
  onClose,
  tracks,
  masterVolume,
  isDucked,
  tabMediaSimulated,
  onToggleTrack,
  onTrackVolume,
  onMasterVolume,
  onToggleSimulatedMedia,
}) => {
  if (!isOpen) return null;

  const getIcon = (id: AudioTrack['id']) => {
    if (id === 'rain') return <CloudRain className="w-[18px] h-[18px] text-[#5B2D9E]" />;
    if (id === 'singing_bowl') return <Disc className="w-[18px] h-[18px] text-[#5B2D9E]" />;
    return <Waves className="w-[18px] h-[18px] text-[#5B2D9E]" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#2E1A47]/22 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ambient-heading"
    >
      <div className="bg-[#FAF8FD] border border-[#DDD5EB] rounded-3xl max-w-md w-full p-6 flex flex-col gap-5 text-[#2E223D]">
        <div className="flex items-start justify-between border-b border-[#E8E2F2] pb-4">
          <div>
            <h2 id="ambient-heading" className="font-display text-lg font-semibold text-[#2E223D]">
              Ambient Soundscapes
            </h2>
            <p className="text-xs text-[#655B75] mt-0.5">
              Generated locally in your browser · No streaming required
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close ambient mixer"
            className="w-8 h-8 rounded-full hover:bg-[#ECE7F6] flex items-center justify-center text-[#655B75] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Master Volume */}
        <div className="flex items-center gap-3.5 px-1">
          <button
            type="button"
            onClick={() => onMasterVolume(masterVolume === 0 ? 0.65 : 0)}
            aria-label={masterVolume === 0 ? 'Unmute master volume' : 'Mute master volume'}
            className="p-2 rounded-xl bg-white border border-[#E2DCEB] text-[#5B2D9E] hover:bg-[#F2EEF8] transition-colors"
          >
            {masterVolume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <div className="flex-1">
            <div className="flex justify-between text-xs text-[#655B75] mb-1.5">
              <label htmlFor="master-volume">Master volume</label>
              <span className="tabular-nums">{Math.round(masterVolume * 100)}%</span>
            </div>
            <input
              id="master-volume"
              type="range"
              min="0"
              max="1"
              step="0.02"
              value={masterVolume}
              onChange={(e) => onMasterVolume(parseFloat(e.target.value))}
              className="w-full accent-[#4A237A] cursor-pointer"
            />
          </div>
        </div>

        {/* Tracks */}
        <div className="divide-y divide-[#ECE7F6] border border-[#E2DCEB] rounded-2xl bg-white overflow-hidden">
          {tracks.map((track) => (
            <div key={track.id} className="px-4 py-3.5 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#F2EEF8] flex items-center justify-center shrink-0">
                    {getIcon(track.id)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#2E223D]">{track.name}</div>
                    <div className="text-xs text-[#655B75] truncate">{track.subtitle}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleTrack(track.id)}
                  aria-pressed={track.isPlaying}
                  className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    track.isPlaying
                      ? 'bg-[#4A237A] text-white hover:bg-[#3A1B61]'
                      : 'bg-[#F2EEF8] text-[#4A237A] hover:bg-[#E7E0F4]'
                  }`}
                >
                  {track.isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{track.isPlaying ? 'Stop' : 'Play'}</span>
                </button>
              </div>
              {track.isPlaying && (
                <div className="flex items-center gap-3 pl-12">
                  <input
                    type="range"
                    aria-label={`${track.name} volume`}
                    min="0"
                    max="1"
                    step="0.02"
                    value={track.volume}
                    onChange={(e) => onTrackVolume(track.id, parseFloat(e.target.value))}
                    className="flex-1 accent-[#7A56B8] cursor-pointer"
                  />
                  <span className="text-[11px] text-[#655B75] tabular-nums w-8 text-right">
                    {Math.round(track.volume * 100)}%
                  </span>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Auto-Fade on Tab Media */}
        <div className="flex items-center justify-between gap-3 pt-1 text-xs text-[#655B75]">
          <span className="leading-snug">
            {isDucked
              ? 'Ambient audio faded out while tab media is playing.'
              : 'Auto-fades out whenever audio or video plays in a tab.'}
          </span>
          <button
            type="button"
            onClick={onToggleSimulatedMedia}
            aria-pressed={tabMediaSimulated}
            className="px-3 py-1.5 rounded-lg border border-[#DDD5EB] bg-white hover:bg-[#F2EEF8] text-[#4A237A] font-medium whitespace-nowrap shrink-0 transition-colors"
          >
            {tabMediaSimulated ? 'End media fade' : 'Test fade'}
          </button>
        </div>
      </div>
    </div>
  );
};
