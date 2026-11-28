import { attackDecay, fadeOut, samplesOf } from './synth/envelope';
import { biquad } from './synth/filters';
import { modal } from './synth/modal';
import { mixInto, normalize } from './synth/measure';
import { whiteNoise } from './synth/noise';
import { mulberry32, signed } from './synth/prng';

// ADR 014: every sound is a recipe of layers rendered from code (doc 04 sections 2 and 4). Phase 8 holds the two
// reference cues that prove the pipeline from DSP to the speaker; phase 9 adds the rest on the Sound board.

export type CueId = 'ui-click' | 'hyoshigi-double';

// The slot for a curated recording later (doc 04 section 2). A file is imported with Vite's ?url, so a missing file
// fails the build instead of turning into a 404 in the player's console. No cue uses it yet.
export type SoundSource = { kind: 'dsp'; render: (sampleRate: number, seed: number) => Float32Array } | { kind: 'file'; url: string };

export interface Layer {
  name: string;
  // Rendered at its own length from `atMs` into the cue.
  atMs: number;
  render: (sampleRate: number, next: () => number) => Float32Array;
}

export interface CueRecipe {
  id: CueId;
  durationMs: number;
  // Gain of the cue before the Effects fader (doc 04 section 4 "Level").
  levelDb: number;
  layers: readonly Layer[];
  // One baked variant per seed; play() takes them in turn (round-robin).
  seeds: readonly number[];
  // Random detune per play, in cents (0 for anything that must stay on the scale).
  detuneCents: number;
  // Random gain per play, +/- dB.
  gainJitterDb: number;
  // Ducking of the music while it plays, if any (applied from phase 9 when there is music).
  duck?: { db: number; ms: number };
}

// Every cue is normalised to this peak, with headroom under the -3 dBFS target (doc 04 section 7).
export const CUE_PEAK_DB = -4;

// A wood tap: a short noise transient for the contact, a hollow body, and one brighter partial for the grain.
function woodTap(sampleRate: number, next: () => number, { bodyHz, grainHz, tauMs }: { bodyHz: number; grainHz: number; tauMs: number }) {
  // Tiny per-variant pitch differences (a few cents), so the round-robin variants are not identical.
  const wobble = 1 + signed(next) * 0.004;
  const body = modal(
    [
      { hz: bodyHz * wobble, amp: 1, tauMs },
      { hz: grainHz * wobble, amp: 0.45, tauMs: tauMs * 0.55 },
      { hz: grainHz * 2.31 * wobble, amp: 0.12, tauMs: tauMs * 0.3 },
    ],
    tauMs * 5,
    sampleRate,
    next() * Math.PI,
  );
  return attackDecay(body, sampleRate, 0.6, tauMs * 2);
}

function contact(sampleRate: number, next: () => number, { ms, hz, q }: { ms: number; hz: number; q: number }) {
  const noise = whiteNoise(samplesOf(ms * 4, sampleRate), next);
  biquad(noise, sampleRate, 'bandpass', hz, q);
  return attackDecay(noise, sampleRate, 0.3, ms);
}

// Hyoshigi: two blocks of hard wood struck together, as at the start of a kabuki scene. One clack is a band of noise
// with a short resonant body; `bright` lifts the second clack a little.
function clack(sampleRate: number, next: () => number, bright: number) {
  const out = new Float32Array(samplesOf(200, sampleRate));
  const noise = contact(sampleRate, next, { ms: 4, hz: 1800 * bright, q: 6 });
  const body = modal(
    [
      { hz: 1100 * bright, amp: 1, tauMs: 26 },
      { hz: 2540 * bright, amp: 0.38, tauMs: 14 },
      { hz: 3920 * bright, amp: 0.14, tauMs: 8 },
    ],
    200,
    sampleRate,
    next() * Math.PI,
  );
  attackDecay(body, sampleRate, 0.4, 24);
  mixInto(out, noise, 0, 1.4);
  mixInto(out, body, 0, 0.9);
  return out;
}

export const CUES: Record<CueId, CueRecipe> = {
  'ui-click': {
    id: 'ui-click',
    durationMs: 120,
    levelDb: -20,
    seeds: [11, 12, 13],
    detuneCents: 35,
    gainJitterDb: 1.5,
    layers: [
      { name: 'contact', atMs: 0, render: (sr, next) => contact(sr, next, { ms: 3, hz: 2600, q: 1.2 }) },
      { name: 'wood body', atMs: 0, render: (sr, next) => woodTap(sr, next, { bodyHz: 420, grainHz: 1200, tauMs: 18 }) },
    ],
  },
  'hyoshigi-double': {
    id: 'hyoshigi-double',
    durationMs: 300,
    levelDb: -12,
    seeds: [21, 22],
    detuneCents: 20,
    gainJitterDb: 1,
    duck: { db: -4, ms: 300 },
    layers: [
      { name: 'first clack', atMs: 0, render: (sr, next) => clack(sr, next, 1) },
      { name: 'second clack', atMs: 140, render: (sr, next) => clack(sr, next, 1.06) },
    ],
  },
};

// A pure function of (recipe, sample rate, seed): the same in every browser and in Vitest.
export function renderCue(recipe: CueRecipe, sampleRate: number, seed: number): Float32Array {
  const out = new Float32Array(samplesOf(recipe.durationMs, sampleRate));
  recipe.layers.forEach((layer, i) => {
    // Each layer draws from its own stream, so adding a layer does not change the others.
    const next = mulberry32(seed * 31 + i);
    mixInto(out, layer.render(sampleRate, next), Math.round((layer.atMs / 1000) * sampleRate));
  });
  biquad(out, sampleRate, 'highpass', 60, 0.7);
  fadeOut(out, sampleRate);
  return normalize(out, CUE_PEAK_DB);
}
