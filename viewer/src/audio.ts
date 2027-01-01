/**
 * Web Audio API synthesizer for In the Shadow of the Emperor, plus one recorded
 * sample (`scream.ogg`, CC0) for a noble killed by the Doctor.
 *
 * Honors BGS global `preferences.sound`, unlocks lazily on trusted user gestures,
 * silences when the tab is hidden or muted, and caps simultaneous voices.
 */

import { resolveViewerAssetUrl } from './asset-url.js';

export type SoundCue =
  | 'hover'
  | 'select'
  | 'place'
  | 'knight'
  | 'city'
  | 'coin'
  | 'marriage'
  | 'aging'
  | 'heal'
  | 'scream'
  | 'elector'
  | 'election'
  | 'vote'
  | 'pass'
  | 'undo'
  | 'error';

interface CueRecipe {
  notes: number[];
  waveform: OscillatorType;
  duration: number;
  stepMs: number;
  gain: number;
  pitchEnd?: number;
}

const RECIPES: Record<Exclude<SoundCue, 'scream'>, CueRecipe> = {
  hover: { notes: [640], waveform: 'sine', duration: 0.05, stepMs: 0, gain: 0.08, pitchEnd: 0.97 },
  select: { notes: [520, 620], waveform: 'sine', duration: 0.075, stepMs: 30, gain: 0.15, pitchEnd: 0.98 },
  place: { notes: [330, 440], waveform: 'triangle', duration: 0.14, stepMs: 55, gain: 0.28, pitchEnd: 0.96 },
  knight: { notes: [520, 660], waveform: 'triangle', duration: 0.11, stepMs: 45, gain: 0.26, pitchEnd: 0.94 },
  city: { notes: [262, 330, 392], waveform: 'triangle', duration: 0.18, stepMs: 60, gain: 0.3, pitchEnd: 0.98 },
  coin: { notes: [880, 1175], waveform: 'sine', duration: 0.12, stepMs: 55, gain: 0.22, pitchEnd: 0.99 },
  marriage: { notes: [440, 554, 659], waveform: 'sine', duration: 0.18, stepMs: 65, gain: 0.25, pitchEnd: 1.0 },
  aging: { notes: [220, 175], waveform: 'triangle', duration: 0.26, stepMs: 95, gain: 0.28, pitchEnd: 0.78 },
  heal: { notes: [392, 494, 587], waveform: 'sine', duration: 0.16, stepMs: 60, gain: 0.24, pitchEnd: 1.02 },
  elector: { notes: [392, 587], waveform: 'triangle', duration: 0.22, stepMs: 75, gain: 0.3, pitchEnd: 0.98 },
  election: { notes: [392, 494, 587, 784], waveform: 'triangle', duration: 0.24, stepMs: 75, gain: 0.32, pitchEnd: 0.99 },
  vote: { notes: [370], waveform: 'sine', duration: 0.09, stepMs: 40, gain: 0.18, pitchEnd: 0.94 },
  pass: { notes: [311, 247], waveform: 'sine', duration: 0.11, stepMs: 50, gain: 0.18, pitchEnd: 0.92 },
  undo: { notes: [440, 349], waveform: 'sine', duration: 0.11, stepMs: 45, gain: 0.2, pitchEnd: 0.95 },
  error: { notes: [196, 165], waveform: 'triangle', duration: 0.14, stepMs: 60, gain: 0.24, pitchEnd: 0.85 }
};

const MASTER_GAIN = 0.36;
const MAX_VOICES = 12;
const SCREAM_GAIN = 0.8;

export class GameAudio {
  private enabled = false;
  private context: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private voices: Set<AudioScheduledSourceNode> = new Set();
  private screamBuffer: Promise<AudioBuffer | null> | null = null;
  private soundGeneration = 0;
  private lastHoverAt = 0;
  private gestureHandler: (event: Event) => void;

  constructor() {
    this.gestureHandler = (event: Event) => {
      if (event.isTrusted) {
        this.unlock();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.gestureHandler, { capture: true, passive: true });
      window.addEventListener('keydown', this.gestureHandler, { capture: true, passive: true });
    }
  }

  public setEnabled(next: boolean): void {
    const enabled = Boolean(next);
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    if (!enabled) {
      this.stop();
      if (this.masterGain && this.context) {
        this.masterGain.gain.setValueAtTime(0, this.context.currentTime);
      }
    } else if (this.masterGain && this.context) {
      this.masterGain.gain.setValueAtTime(MASTER_GAIN, this.context.currentTime);
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public unlock(): void {
    if (!this.enabled || typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    void this.loadScream(ctx);
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  }

  public play(cue: SoundCue): void {
    if (!this.enabled || typeof document === 'undefined' || document.hidden) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    if (cue === 'hover') {
      // Never auto-resume AudioContext on hover, and throttle rapid tile sweeps (90ms)
      if (ctx.state !== 'running') return;
      if (ctx.currentTime - this.lastHoverAt < 0.09) return;
      if (this.voices.size >= MAX_VOICES) return;
      this.lastHoverAt = ctx.currentTime;
      this.playNow(ctx, this.masterGain, cue);
      return;
    }

    const generation = this.soundGeneration;
    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          if (this.enabled && generation === this.soundGeneration && !document.hidden) {
            this.playNow(ctx, this.masterGain!, cue);
          }
        })
        .catch(() => {});
      return;
    }

    this.playNow(ctx, this.masterGain, cue);
  }

  public stop(): void {
    this.soundGeneration += 1;
    for (const osc of this.voices) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // Ignore already-stopped oscillators
      }
    }
    this.voices.clear();
  }

  public destroy(): void {
    this.stop();
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.gestureHandler, { capture: true });
      window.removeEventListener('keydown', this.gestureHandler, { capture: true });
    }
    if (this.context) {
      void this.context.close().catch(() => {});
      this.context = null;
      this.masterGain = null;
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.context) return this.context;
    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;
    if (!AudioCtx) return null;
    try {
      const ctx = new AudioCtx();
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(this.enabled ? MASTER_GAIN : 0, ctx.currentTime);
      gain.connect(ctx.destination);
      this.context = ctx;
      this.masterGain = gain;
      return ctx;
    } catch {
      return null;
    }
  }

  /** Loads the scream once; resolves to null if it cannot be fetched or decoded. */
  private loadScream(ctx: AudioContext): Promise<AudioBuffer | null> {
    this.screamBuffer ??= (async () => {
      try {
        const response = await fetch(resolveViewerAssetUrl('scream.ogg'));
        if (!response.ok) return null;
        return await ctx.decodeAudioData(await response.arrayBuffer());
      } catch {
        return null;
      }
    })();
    return this.screamBuffer;
  }

  private async playScream(ctx: AudioContext, dest: GainNode): Promise<void> {
    const generation = this.soundGeneration;
    const buffer = await this.loadScream(ctx);
    if (!this.enabled || generation !== this.soundGeneration || document.hidden) return;
    if (!buffer) {
      // e.g. browsers without Ogg Vorbis support
      this.playNow(ctx, dest, 'aging');
      return;
    }
    const source = ctx.createBufferSource();
    const env = ctx.createGain();
    source.buffer = buffer;
    env.gain.setValueAtTime(SCREAM_GAIN, ctx.currentTime);
    source.connect(env);
    env.connect(dest);
    this.voices.add(source);
    source.onended = () => {
      this.voices.delete(source);
      source.disconnect();
      env.disconnect();
    };
    source.start();
  }

  private playNow(ctx: AudioContext, dest: GainNode, cue: SoundCue): void {
    if (cue === 'scream') {
      void this.playScream(ctx, dest);
      return;
    }
    const recipe = RECIPES[cue];
    if (!recipe) return;

    // Trim oldest voices if saturated
    while (this.voices.size + recipe.notes.length > MAX_VOICES) {
      const oldest = this.voices.values().next().value as AudioScheduledSourceNode | undefined;
      if (!oldest) break;
      this.voices.delete(oldest);
      try {
        oldest.stop();
        oldest.disconnect();
      } catch {
        // Ignore
      }
    }

    const baseTime = ctx.currentTime + 0.005;
    recipe.notes.forEach((freq, idx) => {
      const start = baseTime + (idx * recipe.stepMs) / 1000;
      const end = start + recipe.duration;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();

      osc.type = recipe.waveform;
      osc.frequency.setValueAtTime(freq, start);
      if (recipe.pitchEnd && recipe.pitchEnd !== 1) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq * recipe.pitchEnd), end);
      }

      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(recipe.gain, start + 0.008);
      env.gain.setValueAtTime(recipe.gain, start + recipe.duration * 0.35);
      env.gain.exponentialRampToValueAtTime(0.0001, end);

      osc.connect(env);
      env.connect(dest);

      this.voices.add(osc);
      osc.onended = () => {
        this.voices.delete(osc);
        try {
          osc.disconnect();
          env.disconnect();
        } catch {
          // Ignore
        }
      };

      osc.start(start);
      osc.stop(end + 0.015);
    });
  }
}
