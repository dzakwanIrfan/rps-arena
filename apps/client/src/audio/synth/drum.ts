import { attackDecay, samplesOf } from './envelope';
import { biquad } from './filters';
import { mixInto } from './measure';
import { whiteNoise } from './noise';

// A membrane (taiko, doc 04 section 1.1): a sine whose pitch falls quickly from startHz to endHz, for the body, plus a
// band of noise for the skin. "don" is the centre of the drum (low, long), "ka" the rim (short, bright).
export interface DrumOptions {
  startHz: number;
  endHz: number;
  // Time constant of the pitch fall.
  sweepMs: number;
  // Time constant of the body's decay.
  tauMs: number;
  durationMs: number;
  skinHz: number;
  skinQ?: number;
  skinMs: number;
  // Level of the skin against the body.
  skin: number;
}

export function drum(sampleRate: number, next: () => number, o: DrumOptions): Float32Array {
  const length = samplesOf(o.durationMs, sampleRate);
  const body = new Float32Array(length);
  let phase = 0;
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const hz = o.endHz + (o.startHz - o.endHz) * Math.exp(-t / (o.sweepMs / 1000));
    phase += (2 * Math.PI * hz) / sampleRate;
    body[i] = Math.sin(phase);
  }
  attackDecay(body, sampleRate, 1, o.tauMs);
  const skin = whiteNoise(length, next);
  biquad(skin, sampleRate, 'bandpass', o.skinHz, o.skinQ ?? 1.2);
  attackDecay(skin, sampleRate, 0.3, o.skinMs);
  return mixInto(body, skin, 0, o.skin);
}

export const don = (sampleRate: number, next: () => number, scale = 1): Float32Array =>
  drum(sampleRate, next, { startHz: 120 * scale, endHz: 62 * scale, sweepMs: 40, tauMs: 140, durationMs: 600, skinHz: 900, skinMs: 12, skin: 0.35 });

export const ka = (sampleRate: number, next: () => number): Float32Array =>
  drum(sampleRate, next, { startHz: 700, endHz: 600, sweepMs: 10, tauMs: 18, durationMs: 120, skinHz: 3000, skinQ: 2, skinMs: 8, skin: 1.1 });
