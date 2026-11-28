import { CUE_IDS, CUES, renderCue, type CueId } from './cues';
import { peak, rms, toDb } from './synth/measure';

// Bakes each cue into AudioBuffers once, lazily, and keeps them with their measurements (doc 04 sections 3.1 and 7).
// A cue asked for before its turn in the idle queue is baked on the spot.

export interface BankContext {
  readonly sampleRate: number;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer;
}

// Measured from the baked samples, never estimated (R-36).
export interface CueStats {
  peakDb: number;
  rmsDb: number;
  bakeMs: number;
  variants: number;
  bytes: number;
  channels: number;
}

interface Baked {
  turn: AudioBuffer[];
  named: Map<string, AudioBuffer>;
  stats: CueStats;
}

export interface Bank {
  // A round-robin variant by index, or a named one (falls back to the round-robin set for an unknown name).
  buffer(id: CueId, pick: { index?: number; variant?: string }): AudioBuffer | null;
  count(id: CueId): number;
  // Bakes every cue in idle time, one per slot; onBaked after each, onDone once all are baked.
  bakeAll(idle: (task: () => void) => void, onBaked?: (id: CueId) => void, onDone?: () => void): void;
  stats(): Partial<Record<CueId, CueStats>>;
}

export function createBank(ctx: BankContext, now: () => number = () => performance.now()): Bank {
  const baked = new Map<CueId, Baked>();

  const bake = (id: CueId): Baked => {
    const ready = baked.get(id);
    if (ready) return ready;
    const started = now();
    const recipe = CUES[id];
    let maxPeak = 0;
    let sumRms = 0;
    let renders = 0;
    let bytes = 0;
    let channels = 1;
    const toBuffer = (data: Float32Array[]) => {
      channels = Math.max(channels, data.length);
      const length = data[0]?.length ?? 1;
      const buffer = ctx.createBuffer(data.length, length, ctx.sampleRate);
      data.forEach((channel, i) => {
        buffer.getChannelData(i).set(channel);
        maxPeak = Math.max(maxPeak, peak(channel));
        sumRms += rms(channel);
        bytes += channel.length * 4;
      });
      renders += data.length;
      return buffer;
    };
    const turn = recipe.seeds.map((seed) => toBuffer(renderCue(recipe, ctx.sampleRate, seed)));
    const named = new Map<string, AudioBuffer>();
    for (const name of Object.keys(recipe.named ?? {})) named.set(name, toBuffer(renderCue(recipe, ctx.sampleRate, recipe.seeds[0] ?? 1, name)));
    const entry: Baked = {
      turn,
      named,
      stats: {
        peakDb: Math.round(toDb(maxPeak) * 10) / 10,
        rmsDb: Math.round(toDb(sumRms / Math.max(1, renders)) * 10) / 10,
        bakeMs: Math.round((now() - started) * 10) / 10,
        variants: turn.length + named.size,
        bytes,
        channels,
      },
    };
    baked.set(id, entry);
    return entry;
  };

  return {
    buffer(id, { index = 0, variant }) {
      const entry = bake(id);
      if (variant) {
        const named = entry.named.get(variant);
        if (named) return named;
      }
      return entry.turn[index % Math.max(1, entry.turn.length)] ?? null;
    },
    count: (id) => bake(id).turn.length,
    bakeAll(idle, onBaked, onDone) {
      const queue = CUE_IDS.filter((id) => !baked.has(id));
      const step = () => {
        const id = queue.shift();
        if (!id) {
          onDone?.();
          return;
        }
        bake(id);
        onBaked?.(id);
        idle(step);
      };
      idle(step);
    },
    stats: () => Object.fromEntries([...baked].map(([id, b]) => [id, b.stats])) as Partial<Record<CueId, CueStats>>,
  };
}
