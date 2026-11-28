import { samplesOf } from './envelope';
import { biquadState, coefficients, type BiquadKind } from './filters';
import { whiteNoise } from './noise';

// Filtered noise whose centre moves from fromHz to toHz on an exponential path: whooshes, rustles, the riser. The
// coefficients are recomputed every 32 samples, often enough to sound smooth and cheap enough to bake quickly.
export function sweptNoise(
  sampleRate: number,
  next: () => number,
  { durationMs, fromHz, toHz, q = 1, kind = 'bandpass' }: { durationMs: number; fromHz: number; toHz: number; q?: number; kind?: BiquadKind },
): Float32Array {
  const out = whiteNoise(samplesOf(durationMs, sampleRate), next);
  return sweepFilter(out, sampleRate, { fromHz, toHz, q, kind });
}

export function sweepFilter(signal: Float32Array, sampleRate: number, { fromHz, toHz, q = 1, kind = 'bandpass' }: { fromHz: number; toHz: number; q?: number; kind?: BiquadKind }): Float32Array {
  const step = biquadState();
  const ratio = toHz / fromHz;
  let c = coefficients(kind, fromHz, q, sampleRate);
  for (let i = 0; i < signal.length; i++) {
    if (i % 32 === 0) c = coefficients(kind, fromHz * ratio ** (i / Math.max(1, signal.length - 1)), q, sampleRate);
    signal[i] = step(signal[i] ?? 0, c);
  }
  return signal;
}

// An amplitude shape that rises (power > 1 rises late) and cuts at the end with a short fade: a charge or a riser.
export function swell(signal: Float32Array, sampleRate: number, power = 2, releaseMs = 12): Float32Array {
  const release = samplesOf(releaseMs, sampleRate);
  for (let i = 0; i < signal.length; i++) {
    const rise = (i / signal.length) ** power;
    const tail = Math.min(1, (signal.length - i) / release);
    signal[i] = (signal[i] ?? 0) * rise * tail;
  }
  return signal;
}
