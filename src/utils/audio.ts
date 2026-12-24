// Local-only Web Audio API soundscape synthesizer with smooth fade-out
// and automatic ducking when audio or video plays inside a browser tab.

interface ActiveTrackNodes {
  gain: GainNode;
  sources: Array<AudioScheduledSourceNode>;
  cleanupNodes: Array<AudioNode>;
}

class SoundscapeManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private tracks = new Map<string, ActiveTrackNodes>();
  private masterVolume = 0.65;
  private isDucked = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.duckGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;
      this.duckGain.gain.value = this.isDucked ? 0.0 : 1.0;
      this.duckGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public setMasterVolume(vol: number) {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.08);
    }
  }

  /**
   * Smoothly fades out ambient soundscapes when media plays in a tab,
   * and gently fades back in once media stops.
   */
  public setDucked(ducked: boolean) {
    this.isDucked = ducked;
    if (this.duckGain && this.ctx) {
      const target = ducked ? 0.0 : 1.0;
      this.duckGain.gain.setTargetAtTime(target, this.ctx.currentTime, ducked ? 0.25 : 0.45);
    }
  }

  public toggleTrack(id: string, shouldPlay: boolean, volume: number) {
    if (!shouldPlay) {
      this.stopTrack(id);
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.duckGain) return;
    if (this.tracks.has(id)) return;

    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(0.0001, ctx.currentTime);
    const targetGain = this.computeTrackGain(id, volume);
    gainNode.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.35);
    gainNode.connect(this.duckGain);

    const sources: AudioScheduledSourceNode[] = [];
    const cleanupNodes: AudioNode[] = [gainNode];

    if (id === 'rain') {
      const bufferSize = ctx.sampleRate * 3;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      // Pink-ish soft rain texture
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.055;
        b6 = white * 0.115926;
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 280;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 2400;

      source.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(gainNode);
      source.start(0);

      sources.push(source);
      cleanupNodes.push(highpass, lowpass);
    } else if (id === 'brown_noise') {
      const bufferSize = ctx.sampleRate * 3;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let lastOut = 0.0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = data[i];
        data[i] *= 3.0;
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 380;

      source.connect(lowpass);
      lowpass.connect(gainNode);
      source.start(0);

      sources.push(source);
      cleanupNodes.push(lowpass);
    } else if (id === 'singing_bowl') {
      // Warm harmonic Tibetan singing bowl chord with slow shimmer LFO
      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.value = 174; // Warm low resonance

      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.value = 348; // Octave overtone

      const osc3 = ctx.createOscillator();
      osc3.type = 'sine';
      osc3.frequency.value = 522.4; // Subtle beating fifth/harmonic

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.14;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.08;

      const overtoneGain = ctx.createGain();
      overtoneGain.gain.value = 0.35;

      const shimmerGain = ctx.createGain();
      shimmerGain.gain.value = 0.12;

      lfo.connect(lfoGain);
      lfoGain.connect(gainNode.gain);

      osc1.connect(gainNode);
      osc2.connect(overtoneGain);
      overtoneGain.connect(gainNode);
      osc3.connect(shimmerGain);
      shimmerGain.connect(gainNode);

      osc1.start(0);
      osc2.start(0);
      osc3.start(0);
      lfo.start(0);

      sources.push(osc1, osc2, osc3, lfo);
      cleanupNodes.push(lfoGain, overtoneGain, shimmerGain);
    }

    this.tracks.set(id, { gain: gainNode, sources, cleanupNodes });
  }

  private computeTrackGain(id: string, volume: number): number {
    const safeVol = Math.max(0, Math.min(1, volume));
    if (id === 'singing_bowl') return safeVol * 0.22;
    if (id === 'brown_noise') return safeVol * 0.42;
    return safeVol * 0.55;
  }

  public updateTrackVolume(id: string, volume: number) {
    const active = this.tracks.get(id);
    if (active && this.ctx) {
      active.gain.gain.setTargetAtTime(this.computeTrackGain(id, volume), this.ctx.currentTime, 0.08);
    }
  }

  private stopTrack(id: string) {
    const active = this.tracks.get(id);
    if (!active || !this.ctx) return;
    this.tracks.delete(id);

    const ctx = this.ctx;
    try {
      active.gain.gain.cancelScheduledValues(ctx.currentTime);
      active.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.18);
    } catch {
      // ignore audio state race
    }

    window.setTimeout(() => {
      for (const source of active.sources) {
        try {
          source.stop();
          source.disconnect();
        } catch {
          // already stopped
        }
      }
      for (const node of active.cleanupNodes) {
        try {
          node.disconnect();
        } catch {
          // already disconnected
        }
      }
    }, 650);
  }

  public stopAll() {
    for (const id of Array.from(this.tracks.keys())) {
      this.stopTrack(id);
    }
  }
}

export const soundManager = new SoundscapeManager();
