import type { RoseVoiceCue, RoseVoiceSystem } from '../types';

type WebkitWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

interface FormantTriple {
  f1: number;
  f2: number;
  f3: number;
  q1: number;
  q2: number;
  q3: number;
  g1: number;
  g2: number;
  g3: number;
}

type VowelId = 'a' | 'i' | 'u' | 'o' | 'e' | 'uh';
type ConsonantOnset = 'none' | 'b' | 'd' | 'h' | 'w';

interface SyllableSpec {
  offset: number;
  duration: number;
  f0Start: number;
  f0Peak: number;
  f0End: number;
  peakPos?: number; // 0..1 fraction through duration
  vowelStart: VowelId;
  vowelEnd: VowelId;
  onset: ConsonantOnset;
  volume: number;
  breathiness?: number; // 0..1
  vibratoDepth?: number; // Hz
}

// Toddler vocal tract formants (~1.35x-1.5x adult frequencies for a warm, cute child timbre)
const VOWELS: Record<VowelId, FormantTriple> = {
  a: { f1: 1050, f2: 1750, f3: 3300, q1: 6.5, q2: 8.0, q3: 10.0, g1: 1.0, g2: 0.72, g3: 0.28 },
  i: { f1: 420, f2: 2950, f3: 3700, q1: 7.0, q2: 9.5, q3: 11.0, g1: 0.95, g2: 0.68, g3: 0.32 },
  u: { f1: 460, f2: 1150, f3: 3100, q1: 6.5, q2: 7.5, q3: 9.5, g1: 1.0, g2: 0.58, g3: 0.2 },
  o: { f1: 680, f2: 1250, f3: 3200, q1: 6.5, q2: 7.5, q3: 9.5, g1: 1.0, g2: 0.64, g3: 0.24 },
  e: { f1: 620, f2: 2450, f3: 3500, q1: 6.8, q2: 8.8, q3: 10.5, g1: 0.95, g2: 0.7, g3: 0.28 },
  uh: { f1: 740, f2: 1780, f3: 3300, q1: 6.0, q2: 7.5, q3: 9.5, g1: 0.95, g2: 0.62, g3: 0.24 },
};

const VALID_CUES: readonly RoseVoiceCue[] = [
  'birdie',
  'chase',
  'giggle',
  'jump',
  'glide',
  'wave',
  'feather',
];

const FALLBACK_CUE_ORDER: Record<RoseVoiceCue, readonly RoseVoiceCue[]> = {
  birdie: ['birdie', 'wave', 'chase', 'giggle', 'jump', 'feather', 'glide'],
  chase: ['chase', 'birdie', 'giggle', 'jump', 'wave', 'feather', 'glide'],
  giggle: ['giggle', 'chase', 'birdie', 'jump', 'feather', 'wave', 'glide'],
  jump: ['jump', 'giggle', 'chase', 'birdie', 'glide', 'wave', 'feather'],
  glide: ['glide', 'jump', 'giggle', 'feather', 'birdie', 'chase', 'wave'],
  wave: ['wave', 'birdie', 'giggle', 'chase', 'jump', 'feather', 'glide'],
  feather: ['feather', 'giggle', 'birdie', 'glide', 'wave', 'chase', 'jump'],
};

const GLOBAL_COOLDOWN_MS = 900;
const PER_CUE_COOLDOWN_MS = 1350;

function isRoseVoiceCue(value: string): value is RoseVoiceCue {
  return (VALID_CUES as readonly string[]).includes(value);
}

function resolveClipUrl(entry: string): string {
  if (
    entry.startsWith('./') ||
    entry.startsWith('/') ||
    entry.startsWith('http://') ||
    entry.startsWith('https://')
  ) {
    return entry;
  }
  return `./audio/rose/${entry}`;
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export function createRoseVoice(): RoseVoiceSystem {
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let breathBuffer: AudioBuffer | null = null;
  let muted = false;

  // Real extracted clips state
  const decodedClips = new Map<RoseVoiceCue, AudioBuffer[]>();
  const rawClipBuffers = new Map<RoseVoiceCue, ArrayBuffer[]>();
  const lastClipIndex = new Map<RoseVoiceCue, number>();
  let totalDecodedClips = 0;
  let clipsPrefetchStarted = false;
  let clipsDecodeStarted = false;

  // Cooldown tracking
  let lastGlobalSpeakMs = 0;
  const lastCueSpeakMs = new Map<RoseVoiceCue, number>();

  function ensureContext(): AudioContext | null {
    if (ctx) {
      return ctx;
    }
    const AudioCtx = window.AudioContext ?? (window as WebkitWindow).webkitAudioContext;
    if (!AudioCtx) {
      return null;
    }

    try {
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : 0.82;
      masterGain.connect(ctx.destination);

      // Soft pink-ish breath buffer for gentle toddler aspiration ('h-', 'whee', 'woooah')
      const length = Math.floor(ctx.sampleRate * 1.5);
      breathBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = breathBuffer.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < length; i += 1) {
        const white = Math.random() * 2 - 1;
        b0 = 0.996 * b0 + white * 0.031;
        b1 = 0.984 * b1 + white * 0.034;
        b2 = 0.945 * b2 + white * 0.052;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.14) * 1.35));
      }

      return ctx;
    } catch {
      return null;
    }
  }

  async function prefetchClipsManifest(): Promise<void> {
    if (clipsPrefetchStarted) {
      return;
    }
    clipsPrefetchStarted = true;

    try {
      const response = await fetch('./audio/rose/clips.json', { cache: 'no-cache' });
      if (!response.ok) {
        return;
      }

      const raw: unknown = await response.json();
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return;
      }

      const manifest = raw as Record<string, unknown>;
      const fetchTasks: Promise<void>[] = [];

      for (const [key, value] of Object.entries(manifest)) {
        if (!isRoseVoiceCue(key) || !Array.isArray(value)) {
          continue;
        }
        const cue = key;
        for (const item of value) {
          if (typeof item !== 'string' || item.trim().length === 0) {
            continue;
          }
          const url = resolveClipUrl(item.trim());
          fetchTasks.push(fetchRawClip(cue, url));
        }
      }

      await Promise.allSettled(fetchTasks);
      if (ctx) {
        void decodePrefetchedClips();
      }
    } catch {
      // Fail silently — formant toddler babble synth fallback handles all cues seamlessly
    }
  }

  async function fetchRawClip(cue: RoseVoiceCue, url: string): Promise<void> {
    try {
      const res = await fetch(url);
      if (!res.ok) {
        return;
      }
      const arrayBuf = await res.arrayBuffer();
      const existing = rawClipBuffers.get(cue);
      if (existing) {
        existing.push(arrayBuf);
      } else {
        rawClipBuffers.set(cue, [arrayBuf]);
      }
    } catch {
      // Ignore missing clip files
    }
  }

  async function decodePrefetchedClips(): Promise<void> {
    if (clipsDecodeStarted || rawClipBuffers.size === 0) {
      return;
    }
    const audio = ensureContext();
    if (!audio) {
      return;
    }
    clipsDecodeStarted = true;

    const decodeTasks: Promise<void>[] = [];
    for (const [cue, buffers] of rawClipBuffers.entries()) {
      for (const buf of buffers) {
        decodeTasks.push(
          audio
            .decodeAudioData(buf.slice(0))
            .then((decoded) => {
              const existing = decodedClips.get(cue);
              if (existing) {
                existing.push(decoded);
              } else {
                decodedClips.set(cue, [decoded]);
              }
              totalDecodedClips += 1;
            })
            .catch(() => {
              // Ignore individual undecodable clip
            }),
        );
      }
    }
    await Promise.allSettled(decodeTasks);
  }

  function loadClipsManifest(): void {
    void prefetchClipsManifest().then(() => decodePrefetchedClips());
  }

  // Kick off raw .m4a prefetch immediately so Rose's sayings are ready on first tap!
  void prefetchClipsManifest();

  function pickRealClip(cue: RoseVoiceCue): { chosenCue: RoseVoiceCue; buffer: AudioBuffer } | null {
    if (totalDecodedClips === 0) {
      return null;
    }

    const searchOrder = FALLBACK_CUE_ORDER[cue];
    for (const candidate of searchOrder) {
      const pool = decodedClips.get(candidate);
      if (pool && pool.length > 0) {
        let idx = Math.floor(Math.random() * pool.length);
        const prev = lastClipIndex.get(candidate);
        if (pool.length > 1 && prev === idx) {
          idx = (idx + 1) % pool.length;
        }
        lastClipIndex.set(candidate, idx);
        return { chosenCue: candidate, buffer: pool[idx] };
      }
    }

    return null;
  }

  function playRealClip(audio: AudioContext, buffer: AudioBuffer): void {
    if (!masterGain) {
      return;
    }
    const now = audio.currentTime;
    const source = audio.createBufferSource();
    source.buffer = buffer;
    // Pitch-shift up into a super cute, bright, high-pitched 2.5-year-old toddler voice
    const rate = randRange(1.58, 1.68);
    source.playbackRate.setValueAtTime(rate, now);

    // Lighten chestiness & add sweet child-voice sparkle
    const highpass = audio.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.setValueAtTime(260, now);

    const sparkle = audio.createBiquadFilter();
    sparkle.type = 'highshelf';
    sparkle.frequency.setValueAtTime(2800, now);
    sparkle.gain.setValueAtTime(3.5, now);

    const clipGain = audio.createGain();
    clipGain.gain.setValueAtTime(0.001, now);
    clipGain.gain.linearRampToValueAtTime(0.95, now + 0.015);
    const playDuration = buffer.duration / rate;
    const fadeStart = Math.max(now + 0.02, now + playDuration - 0.04);
    clipGain.gain.setValueAtTime(0.95, fadeStart);
    clipGain.gain.exponentialRampToValueAtTime(0.001, now + playDuration + 0.01);

    source.connect(highpass);
    highpass.connect(sparkle);
    sparkle.connect(clipGain);
    clipGain.connect(masterGain);

    source.onended = () => {
      source.disconnect();
      highpass.disconnect();
      sparkle.disconnect();
      clipGain.disconnect();
    };

    source.start(now);
  }

  /**
   * Synthesize a single warm, formant-filtered toddler syllable.
   * Uses a low-pass-softened sawtooth + triangle glottal blend with natural vibrato,
   * consonant-like onset sweeps, and 3 parallel resonant bandpass Formant Filters (F1, F2, F3).
   */
  function scheduleSyllable(audio: AudioContext, baseTime: number, spec: SyllableSpec): void {
    if (!masterGain) {
      return;
    }

    const start = baseTime + spec.offset;
    const dur = Math.max(0.06, spec.duration);
    const end = start + dur;
    const peakTime = start + dur * (spec.peakPos ?? 0.42);

    const vStart = VOWELS[spec.vowelStart];
    const vEnd = VOWELS[spec.vowelEnd];

    // --- 1. Soft Glottal Source (Sawtooth + Triangle blend -> warmth lowpass) ---
    const sawOsc = audio.createOscillator();
    sawOsc.type = 'sawtooth';
    const triOsc = audio.createOscillator();
    triOsc.type = 'triangle';

    const sawGain = audio.createGain();
    sawGain.gain.value = 0.42;
    const triGain = audio.createGain();
    triGain.gain.value = 0.58;

    // Expressive pitch contour
    const pitchStart = Math.max(260, Math.min(620, spec.f0Start));
    const pitchPeak = Math.max(260, Math.min(640, spec.f0Peak));
    const pitchEnd = Math.max(240, Math.min(620, spec.f0End));

    sawOsc.frequency.setValueAtTime(pitchStart, start);
    sawOsc.frequency.exponentialRampToValueAtTime(pitchPeak, peakTime);
    sawOsc.frequency.exponentialRampToValueAtTime(pitchEnd, end);

    triOsc.frequency.setValueAtTime(pitchStart, start);
    triOsc.frequency.exponentialRampToValueAtTime(pitchPeak, peakTime);
    triOsc.frequency.exponentialRampToValueAtTime(pitchEnd, end);

    // Subtle natural vocal vibrato
    const vibratoOsc = audio.createOscillator();
    vibratoOsc.type = 'sine';
    vibratoOsc.frequency.value = randRange(5.2, 6.6);
    const vibratoGain = audio.createGain();
    vibratoGain.gain.value = spec.vibratoDepth ?? 7.5;
    vibratoOsc.connect(vibratoGain);
    vibratoGain.connect(sawOsc.frequency);
    vibratoGain.connect(triOsc.frequency);

    // Soften upper sawtooth harmonics so it sounds warm and fleshy, never buzzy/beepy
    const glottalLowpass = audio.createBiquadFilter();
    glottalLowpass.type = 'lowpass';
    glottalLowpass.frequency.setValueAtTime(3400, start);
    glottalLowpass.Q.value = 0.6;

    // Glottal amplitude envelope (shaped by consonant onset)
    const voiceEnv = audio.createGain();
    const onsetAttack =
      spec.onset === 'b'
        ? 0.022
        : spec.onset === 'd'
          ? 0.016
          : spec.onset === 'h'
            ? 0.032
            : spec.onset === 'w'
              ? 0.038
              : 0.025;
    const releaseDur = Math.min(0.055, dur * 0.32);

    voiceEnv.gain.setValueAtTime(0.0001, start);
    if (spec.onset === 'b') {
      // Soft bilabial pre-voice murmur then gentle plosive bloom
      voiceEnv.gain.linearRampToValueAtTime(spec.volume * 0.18, start + 0.012);
      voiceEnv.gain.linearRampToValueAtTime(spec.volume, start + onsetAttack + 0.014);
    } else if (spec.onset === 'd') {
      // Quick soft alveolar tap into vowel
      voiceEnv.gain.linearRampToValueAtTime(spec.volume * 0.96, start + onsetAttack);
    } else {
      voiceEnv.gain.linearRampToValueAtTime(spec.volume, start + onsetAttack);
    }
    voiceEnv.gain.setValueAtTime(spec.volume * 0.88, Math.max(start + onsetAttack + 0.01, end - releaseDur));
    voiceEnv.gain.exponentialRampToValueAtTime(0.0001, end + 0.012);

    sawOsc.connect(sawGain);
    triOsc.connect(triGain);
    sawGain.connect(glottalLowpass);
    triGain.connect(glottalLowpass);
    glottalLowpass.connect(voiceEnv);

    // --- 2. Three Parallel Resonant Bandpass Formant Filters (F1, F2, F3) ---
    const formantBus = audio.createGain();
    formantBus.gain.value = 1.0;

    // Consonant-like formant transitions at syllable onset
    const onsetShiftDur = Math.min(0.048, dur * 0.34);
    let initF1 = vStart.f1;
    let initF2 = vStart.f2;
    let initF3 = vStart.f3;

    if (spec.onset === 'b') {
      initF1 = 280;
      initF2 = 900;
      initF3 = 2700;
    } else if (spec.onset === 'd') {
      initF1 = 360;
      initF2 = 2150;
      initF3 = 3200;
    } else if (spec.onset === 'w') {
      initF1 = VOWELS.u.f1;
      initF2 = VOWELS.u.f2;
      initF3 = VOWELS.u.f3;
    }

    const createFormantBranch = (
      startFreq: number,
      vowelStartFreq: number,
      vowelEndFreq: number,
      qStart: number,
      qEnd: number,
      gainVal: number,
    ): { filter: BiquadFilterNode; gain: GainNode } => {
      const filter = audio.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(startFreq, start);
      if (spec.onset === 'b' || spec.onset === 'd' || spec.onset === 'w') {
        filter.frequency.exponentialRampToValueAtTime(vowelStartFreq, start + onsetShiftDur);
      }
      filter.frequency.exponentialRampToValueAtTime(vowelEndFreq, end);
      filter.Q.setValueAtTime(qStart, start);
      filter.Q.linearRampToValueAtTime(qEnd, end);

      const gain = audio.createGain();
      gain.gain.value = gainVal;

      voiceEnv.connect(filter);
      filter.connect(gain);
      gain.connect(formantBus);

      return { filter, gain };
    };

    const f1Branch = createFormantBranch(initF1, vStart.f1, vEnd.f1, vStart.q1, vEnd.q1, vStart.g1);
    const f2Branch = createFormantBranch(initF2, vStart.f2, vEnd.f2, vStart.q2, vEnd.q2, vStart.g2);
    const f3Branch = createFormantBranch(initF3, vStart.f3, vEnd.f3, vStart.q3, vEnd.q3, vStart.g3);

    // Gentle warmth shelf on final formant mix
    const warmthFilter = audio.createBiquadFilter();
    warmthFilter.type = 'lowpass';
    warmthFilter.frequency.value = 4200;
    warmthFilter.Q.value = 0.5;

    formantBus.connect(warmthFilter);
    warmthFilter.connect(masterGain);

    // --- 3. Optional Soft Breath / Aspiration Layer ('h-', 'glide', 'giggle') ---
    const breathAmt = spec.breathiness ?? (spec.onset === 'h' ? 0.35 : 0);
    let breathSrc: AudioBufferSourceNode | null = null;
    let breathFilter: BiquadFilterNode | null = null;
    let breathGain: GainNode | null = null;

    if (breathAmt > 0.01 && breathBuffer) {
      breathSrc = audio.createBufferSource();
      breathSrc.buffer = breathBuffer;
      breathSrc.loop = true;

      breathFilter = audio.createBiquadFilter();
      breathFilter.type = 'bandpass';
      breathFilter.frequency.setValueAtTime(vStart.f2 * 0.9, start);
      breathFilter.frequency.exponentialRampToValueAtTime(vEnd.f2 * 0.9, end);
      breathFilter.Q.value = 1.8;

      breathGain = audio.createGain();
      const peakBreath = spec.volume * breathAmt * 0.28;
      breathGain.gain.setValueAtTime(0.0001, start);
      if (spec.onset === 'h') {
        // Gentle 'h-' puff right at onset
        breathGain.gain.linearRampToValueAtTime(peakBreath * 1.4, start + 0.018);
        breathGain.gain.exponentialRampToValueAtTime(peakBreath * 0.35, start + 0.065);
        breathGain.gain.exponentialRampToValueAtTime(0.0001, end);
      } else {
        breathGain.gain.linearRampToValueAtTime(peakBreath, start + dur * 0.35);
        breathGain.gain.exponentialRampToValueAtTime(0.0001, end + 0.01);
      }

      breathSrc.connect(breathFilter);
      breathFilter.connect(breathGain);
      breathGain.connect(warmthFilter);

      breathSrc.start(start);
      breathSrc.stop(end + 0.03);
    }

    sawOsc.start(start);
    triOsc.start(start);
    vibratoOsc.start(start);

    const stopTime = end + 0.03;
    sawOsc.stop(stopTime);
    triOsc.stop(stopTime);
    vibratoOsc.stop(stopTime);

    sawOsc.onended = () => {
      sawOsc.disconnect();
      triOsc.disconnect();
      vibratoOsc.disconnect();
      vibratoGain.disconnect();
      sawGain.disconnect();
      triGain.disconnect();
      glottalLowpass.disconnect();
      voiceEnv.disconnect();
      f1Branch.filter.disconnect();
      f1Branch.gain.disconnect();
      f2Branch.filter.disconnect();
      f2Branch.gain.disconnect();
      f3Branch.filter.disconnect();
      f3Branch.gain.disconnect();
      formantBus.disconnect();
      warmthFilter.disconnect();
      breathSrc?.disconnect();
      breathFilter?.disconnect();
      breathGain?.disconnect();
    };
  }

  function buildCueSyllables(cue: RoseVoiceCue): SyllableSpec[] {
    // Gentle per-utterance pitch transposition so Rose's voice stays lively and organic
    const shift = randRange(0.96, 1.05);

    switch (cue) {
      case 'birdie': {
        // Happy 2-syllable rising-falling toddler babble ("bi-dee!" / "ba-dee!")
        const useBa = Math.random() < 0.45;
        return [
          {
            offset: 0,
            duration: 0.135,
            f0Start: 395 * shift,
            f0Peak: 475 * shift,
            f0End: 460 * shift,
            peakPos: 0.65,
            vowelStart: useBa ? 'a' : 'i',
            vowelEnd: useBa ? 'uh' : 'e',
            onset: 'b',
            volume: 0.56,
            vibratoDepth: 6,
          },
          {
            offset: 0.145,
            duration: 0.21,
            f0Start: 485 * shift,
            f0Peak: 505 * shift,
            f0End: 395 * shift,
            peakPos: 0.28,
            vowelStart: 'i',
            vowelEnd: 'i',
            onset: 'd',
            volume: 0.58,
            breathiness: 0.12,
            vibratoDepth: 8,
          },
        ];
      }

      case 'chase': {
        // Excited quick playful "oooh!" / "ba-ba!"
        if (Math.random() < 0.5) {
          return [
            {
              offset: 0,
              duration: 0.24,
              f0Start: 385 * shift,
              f0Peak: 495 * shift,
              f0End: 445 * shift,
              peakPos: 0.58,
              vowelStart: 'u',
              vowelEnd: 'o',
              onset: 'none',
              volume: 0.54,
              breathiness: 0.16,
              vibratoDepth: 9,
            },
          ];
        }
        return [
          {
            offset: 0,
            duration: 0.11,
            f0Start: 410 * shift,
            f0Peak: 465 * shift,
            f0End: 430 * shift,
            peakPos: 0.5,
            vowelStart: 'a',
            vowelEnd: 'a',
            onset: 'b',
            volume: 0.54,
          },
          {
            offset: 0.125,
            duration: 0.14,
            f0Start: 440 * shift,
            f0Peak: 500 * shift,
            f0End: 425 * shift,
            peakPos: 0.45,
            vowelStart: 'a',
            vowelEnd: 'uh',
            onset: 'b',
            volume: 0.56,
          },
        ];
      }

      case 'giggle': {
        // 3-4 rapid bouncy light toddler "hee-hee-hee!" chirps with rising pitch
        const count = Math.random() < 0.55 ? 3 : 4;
        const syllables: SyllableSpec[] = [];
        let cursor = 0;
        for (let i = 0; i < count; i += 1) {
          const stepUp = i * 22;
          const dur = randRange(0.082, 0.098);
          syllables.push({
            offset: cursor,
            duration: dur,
            f0Start: (410 + stepUp) * shift,
            f0Peak: (475 + stepUp) * shift,
            f0End: (430 + stepUp * 0.8) * shift,
            peakPos: 0.45,
            vowelStart: 'i',
            vowelEnd: i === count - 1 ? 'e' : 'i',
            onset: 'h',
            volume: 0.46 + (i === count - 1 ? 0.04 : 0),
            breathiness: 0.34,
            vibratoDepth: 5,
          });
          cursor += dur + randRange(0.036, 0.048);
        }
        return syllables;
      }

      case 'jump': {
        // Cute cheerful upward "whee!" / "hop!"
        if (Math.random() < 0.6) {
          return [
            {
              offset: 0,
              duration: 0.22,
              f0Start: 380 * shift,
              f0Peak: 505 * shift,
              f0End: 490 * shift,
              peakPos: 0.72,
              vowelStart: 'u',
              vowelEnd: 'i',
              onset: 'w',
              volume: 0.54,
              breathiness: 0.22,
              vibratoDepth: 7,
            },
          ];
        }
        return [
          {
            offset: 0,
            duration: 0.13,
            f0Start: 390 * shift,
            f0Peak: 485 * shift,
            f0End: 455 * shift,
            peakPos: 0.6,
            vowelStart: 'o',
            vowelEnd: 'a',
            onset: 'h',
            volume: 0.52,
            breathiness: 0.28,
            vibratoDepth: 5,
          },
        ];
      }

      case 'glide': {
        // Breathy delighted "woooah!"
        return [
          {
            offset: 0,
            duration: 0.38,
            f0Start: 375 * shift,
            f0Peak: 485 * shift,
            f0End: 415 * shift,
            peakPos: 0.48,
            vowelStart: 'u',
            vowelEnd: 'a',
            onset: 'w',
            volume: 0.52,
            breathiness: 0.32,
            vibratoDepth: 10,
          },
        ];
      }

      case 'wave': {
        // Friendly 2-syllable "hi-hi!" / "bir-dee!"
        if (Math.random() < 0.55) {
          return [
            {
              offset: 0,
              duration: 0.145,
              f0Start: 405 * shift,
              f0Peak: 485 * shift,
              f0End: 460 * shift,
              peakPos: 0.62,
              vowelStart: 'a',
              vowelEnd: 'i',
              onset: 'h',
              volume: 0.52,
              breathiness: 0.3,
              vibratoDepth: 6,
            },
            {
              offset: 0.175,
              duration: 0.175,
              f0Start: 420 * shift,
              f0Peak: 505 * shift,
              f0End: 435 * shift,
              peakPos: 0.48,
              vowelStart: 'a',
              vowelEnd: 'i',
              onset: 'h',
              volume: 0.54,
              breathiness: 0.28,
              vibratoDepth: 7,
            },
          ];
        }
        return buildCueSyllables('birdie');
      }

      case 'feather': {
        // Sweet soft "ooh!"
        return [
          {
            offset: 0,
            duration: 0.23,
            f0Start: 380 * shift,
            f0Peak: 465 * shift,
            f0End: 435 * shift,
            peakPos: 0.55,
            vowelStart: 'u',
            vowelEnd: 'o',
            onset: 'none',
            volume: 0.46,
            breathiness: 0.22,
            vibratoDepth: 7,
          },
        ];
      }
    }
  }

  function speakSynth(audio: AudioContext, cue: RoseVoiceCue): void {
    const baseTime = audio.currentTime + 0.01;
    const syllables = buildCueSyllables(cue);
    for (const syllable of syllables) {
      scheduleSyllable(audio, baseTime, syllable);
    }
  }

  return {
    unlock(): void {
      const audio = ensureContext();
      if (audio && audio.state === 'suspended') {
        audio.resume().catch(() => {});
      }
      // Non-blockingly check for optional real extracted Rose voice clips
      void loadClipsManifest();
    },

    setMuted(nextMuted: boolean): void {
      muted = nextMuted;
      if (masterGain && ctx) {
        masterGain.gain.setTargetAtTime(muted ? 0 : 0.82, ctx.currentTime, 0.03);
      }
    },

    isMuted(): boolean {
      return muted;
    },

    speak(cue: RoseVoiceCue): void {
      if (muted) {
        return;
      }

      const audio = ensureContext();
      if (!audio || audio.state !== 'running' || !masterGain) {
        return;
      }

      const nowMs = performance.now();
      if (nowMs - lastGlobalSpeakMs < GLOBAL_COOLDOWN_MS) {
        return;
      }
      const prevCueMs = lastCueSpeakMs.get(cue);
      if (prevCueMs !== undefined && nowMs - prevCueMs < PER_CUE_COOLDOWN_MS) {
        return;
      }

      lastGlobalSpeakMs = nowMs;
      lastCueSpeakMs.set(cue, nowMs);

      const realClip = pickRealClip(cue);
      if (realClip) {
        playRealClip(audio, realClip.buffer);
      } else {
        speakSynth(audio, cue);
      }
    },

    hasRealClips(): boolean {
      return totalDecodedClips > 0;
    },
  };
}
