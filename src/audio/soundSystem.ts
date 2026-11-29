import type { BiomeId, SoundSystem } from '../types';

type WebkitWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

const PENTATONIC_STAR_NOTES = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5]; // C5 D5 E5 G5 A5 C6
const PENTATONIC_FIREFLY_NOTES = [659.25, 783.99, 987.77, 1318.51]; // E5 G5 B5 E6
const CHIME_DAY_NOTES = [523.25, 659.25, 783.99, 880.0, 1046.5, 1174.66];
const CHIME_NIGHT_NOTES = [392.0, 440.0, 523.25, 659.25, 783.99];

export function createSoundSystem(): SoundSystem {
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let muted = false;

  // Ambient breeze nodes
  let breezeSource: AudioBufferSourceNode | null = null;
  let breezeFilter: BiquadFilterNode | null = null;
  let breezeGain: GainNode | null = null;
  let ambienceTime = 0;
  let nextChimeTimer = 3.5;

  function ensureContext(): AudioContext | null {
    if (ctx) return ctx;
    const AudioCtx =
      window.AudioContext ?? (window as WebkitWindow).webkitAudioContext;
    if (!AudioCtx) return null;

    try {
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : 0.72;
      masterGain.connect(ctx.destination);

      // Generate a smooth 2-second soft pink-ish noise buffer
      const length = Math.floor(ctx.sampleRate * 2.0);
      noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.95 * b2 + white * 0.048;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.4));
      }

      setupBreeze();
      return ctx;
    } catch {
      return null;
    }
  }

  function setupBreeze(): void {
    if (!ctx || !masterGain || !noiseBuffer || breezeSource) return;

    breezeSource = ctx.createBufferSource();
    breezeSource.buffer = noiseBuffer;
    breezeSource.loop = true;

    breezeFilter = ctx.createBiquadFilter();
    breezeFilter.type = 'bandpass';
    breezeFilter.frequency.value = 420;
    breezeFilter.Q.value = 1.4;

    breezeGain = ctx.createGain();
    breezeGain.gain.value = 0.0001;

    breezeSource.connect(breezeFilter);
    breezeFilter.connect(breezeGain);
    breezeGain.connect(masterGain);
    breezeSource.start();
  }

  function isPlayable(): boolean {
    if (muted) return false;
    const audio = ensureContext();
    return Boolean(audio && audio.state === 'running' && masterGain);
  }

  function playTone(
    freq: number,
    startTime: number,
    duration: number,
    volume: number,
    type: OscillatorType = 'sine',
    endFreq?: number
  ): void {
    if (!ctx || !masterGain) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, endFreq),
        startTime + duration
      );
    }

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + Math.min(0.015, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(masterGain);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  function playFilteredNoise(
    startTime: number,
    duration: number,
    filterType: BiquadFilterType,
    freq: number,
    q: number,
    volume: number,
    endFreq?: number
  ): void {
    if (!ctx || !masterGain || !noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    // Start at random offset so repeated steps sound natural
    const offset = Math.random() * Math.max(0.1, noiseBuffer.duration - duration - 0.1);

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, startTime);
    filter.Q.setValueAtTime(q, startTime);
    if (endFreq !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(40, endFreq),
        startTime + duration
      );
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + Math.min(0.012, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(masterGain);

    src.start(startTime, offset, duration + 0.04);
  }

  return {
    unlock(): void {
      const audio = ensureContext();
      if (!audio) return;
      if (audio.state === 'suspended') {
        void audio.resume();
      }
    },

    setMuted(nextMuted: boolean): void {
      muted = nextMuted;
      if (ctx && masterGain) {
        const now = ctx.currentTime;
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, now, 0.04);
      }
    },

    isMuted(): boolean {
      return muted;
    },

    playFootstep(biome: BiomeId): void {
      if (!isPlayable() || !ctx) return;
      const now = ctx.currentTime;
      const jitter = 0.9 + Math.random() * 0.22;

      switch (biome) {
        case 'beach': {
          // Soft warm sand swish
          playFilteredNoise(now, 0.085, 'bandpass', 1450 * jitter, 1.3, 0.11, 900);
          playTone(130 * jitter, now, 0.045, 0.03, 'sine', 95);
          break;
        }
        case 'water': {
          // Gentle shallow water splash + tiny bubble blip
          playFilteredNoise(now, 0.13, 'bandpass', 950 * jitter, 1.6, 0.15, 1600);
          playTone(360 * jitter, now + 0.01, 0.07, 0.045, 'sine', 740 * jitter);
          break;
        }
        case 'crystal_grove': {
          // Soft tap + delicate crystalline ping
          playFilteredNoise(now, 0.06, 'highpass', 2200 * jitter, 1.2, 0.07);
          const pingFreq = Math.random() > 0.5 ? 1760 : 2093;
          playTone(pingFreq * (0.98 + Math.random() * 0.04), now, 0.11, 0.028, 'sine');
          break;
        }
        case 'meadow':
        case 'forest':
        case 'hilltop':
        default: {
          // Cozy grass/earth tap
          playFilteredNoise(now, 0.065, 'bandpass', 480 * jitter, 1.1, 0.11, 280);
          playTone(125 * jitter, now, 0.05, 0.045, 'triangle', 75);
          break;
        }
      }
    },

    playJump(): void {
      if (!isPlayable() || !ctx) return;
      const now = ctx.currentTime;
      playTone(290, now, 0.14, 0.14, 'sine', 560);
      playTone(435, now + 0.02, 0.12, 0.06, 'triangle', 720);
    },

    playDoubleJump(): void {
      if (!isPlayable() || !ctx) return;
      const now = ctx.currentTime;
      playTone(440, now, 0.11, 0.13, 'sine', 780);
      playTone(659.25, now + 0.045, 0.16, 0.11, 'triangle', 1046.5);
    },

    playGlideOpen(): void {
      if (!isPlayable() || !ctx) return;
      const now = ctx.currentTime;
      // Soft airy swoosh + dreamy chime swell
      playFilteredNoise(now, 0.38, 'bandpass', 520, 1.8, 0.16, 1750);
      playTone(523.25, now + 0.03, 0.34, 0.065, 'sine');
      playTone(783.99, now + 0.07, 0.36, 0.055, 'sine');
      playTone(1318.51, now + 0.11, 0.38, 0.035, 'triangle');
    },

    playCollectStar(): void {
      if (!isPlayable() || !ctx) return;
      const now = ctx.currentTime;
      PENTATONIC_STAR_NOTES.forEach((freq, idx) => {
        const t = now + idx * 0.058;
        playTone(freq, t, 0.32, 0.11, 'triangle');
        playTone(freq * 2, t + 0.01, 0.24, 0.035, 'sine');
      });
    },

    playCollectFirefly(): void {
      if (!isPlayable() || !ctx) return;
      const now = ctx.currentTime;
      PENTATONIC_FIREFLY_NOTES.forEach((freq, idx) => {
        const t = now + idx * 0.065;
        playTone(freq, t, 0.34, 0.09, 'sine');
        playTone(freq * 1.5, t + 0.015, 0.22, 0.025, 'sine');
      });
    },

    playWave(): void {
      if (!isPlayable() || !ctx) return;
      const now = ctx.currentTime;
      const motif = [659.25, 783.99, 1046.5];
      motif.forEach((freq, idx) => {
        const t = now + idx * 0.075;
        playTone(freq, t, 0.24, 0.095, 'sine');
        playTone(freq * 2, t, 0.14, 0.02, 'triangle');
      });
    },

    playAnimalChirp(): void {
      if (!isPlayable() || !ctx) return;
      const now = ctx.currentTime;
      const base = 860 + Math.random() * 240;
      playTone(base, now, 0.085, 0.085, 'sine', base * 1.48);
      playTone(base * 1.12, now + 0.1, 0.1, 0.075, 'sine', base * 1.62);
    },

    playShutter(): void {
      if (!isPlayable() || !ctx) return;
      const now = ctx.currentTime;
      // Crisp cozy two-part camera click
      playFilteredNoise(now, 0.028, 'highpass', 1800, 1.0, 0.22);
      playTone(1650, now, 0.02, 0.06, 'square', 900);
      playFilteredNoise(now + 0.042, 0.032, 'highpass', 2400, 1.2, 0.16);
    },

    playPop(): void {
      if (muted) return;
      const c = ensureContext();
      if (!c || !masterGain) return;
      const now = c.currentTime;

      // Punchy cartoon cork POP! (fast pitch sweep + air burst)
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.exponentialRampToValueAtTime(720, now + 0.045);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.11);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.32, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

      osc.connect(gain);
      gain.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.14);

      // Secondary crisp cork snap
      playTone(980, now + 0.015, 0.045, 0.14, 'triangle');
    },

    updateAmbience(dt: number, timeOfDay: number, biome: BiomeId): void {
      if (!ctx || ctx.state !== 'running' || !breezeGain || !breezeFilter) return;

      ambienceTime += dt;
      const now = ctx.currentTime;

      // Gentle breathing wind modulation
      const wave = 0.5 + 0.5 * Math.sin(ambienceTime * 0.42);
      const biomeWindBoost =
        biome === 'hilltop' ? 1.45 : biome === 'beach' ? 1.25 : biome === 'forest' ? 0.75 : 1.0;

      const targetFreq =
        biome === 'beach'
          ? 340 + wave * 280
          : biome === 'crystal_grove'
            ? 560 + wave * 360
            : 300 + wave * 240;

      const targetVol = muted ? 0.0001 : (0.018 + wave * 0.02) * biomeWindBoost;

      breezeFilter.frequency.setTargetAtTime(targetFreq, now, 0.25);
      breezeGain.gain.setTargetAtTime(targetVol, now, 0.25);

      if (muted) return;

      // Soft periodic wind-chime / crystal shimmer ambience
      nextChimeTimer -= dt;
      if (nextChimeTimer <= 0) {
        const isNight = timeOfDay < 0.22 || timeOfDay > 0.78;
        const pool = isNight ? CHIME_NIGHT_NOTES : CHIME_DAY_NOTES;
        const note = pool[Math.floor(Math.random() * pool.length)];
        const freq = biome === 'crystal_grove' ? note * 1.5 : note;

        playTone(freq, now, 0.9, 0.022, 'sine');
        if (Math.random() > 0.45) {
          const second = pool[Math.floor(Math.random() * pool.length)];
          playTone(
            biome === 'crystal_grove' ? second * 1.5 : second,
            now + 0.22,
            0.85,
            0.016,
            'sine'
          );
        }

        nextChimeTimer = biome === 'crystal_grove' ? 3.2 + Math.random() * 3.5 : 5.0 + Math.random() * 5.5;
      }
    },
  };
}
