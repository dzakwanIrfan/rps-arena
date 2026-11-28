import { CUES, renderCue, type CueId } from './cues';

// Bakes each cue into AudioBuffers once, lazily, and keeps them (doc 04 section 3.1). A cue asked for before its turn
// in the idle queue is baked on the spot: the two phase-8 cues take a few milliseconds.

export interface BankContext {
  readonly sampleRate: number;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer;
}

export interface Bank {
  variants(id: CueId): AudioBuffer[];
  // Bakes every cue in idle time, one per idle slot; onBaked runs after each one.
  bakeAll(idle: (task: () => void) => void, onBaked?: (id: CueId) => void): void;
  // Milliseconds spent baking each cue (all variants), measured.
  timings(): Partial<Record<CueId, number>>;
}

export function createBank(ctx: BankContext, now: () => number = () => performance.now()): Bank {
  const baked = new Map<CueId, AudioBuffer[]>();
  const spent: Partial<Record<CueId, number>> = {};

  const bake = (id: CueId): AudioBuffer[] => {
    const ready = baked.get(id);
    if (ready) return ready;
    const started = now();
    const recipe = CUES[id];
    const buffers = recipe.seeds.map((seed) => {
      const samples = renderCue(recipe, ctx.sampleRate, seed);
      const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
      buffer.getChannelData(0).set(samples);
      return buffer;
    });
    baked.set(id, buffers);
    spent[id] = Math.round((now() - started) * 10) / 10;
    return buffers;
  };

  return {
    variants: bake,
    bakeAll(idle, onBaked) {
      const queue = (Object.keys(CUES) as CueId[]).filter((id) => !baked.has(id));
      const step = () => {
        const id = queue.shift();
        if (!id) return;
        bake(id);
        onBaked?.(id);
        idle(step);
      };
      idle(step);
    },
    timings: () => ({ ...spent }),
  };
}
