import { samplesOf } from './envelope';

// Modal synthesis: a struck body (wood, bell, metal) as a few sine partials that each decay at their own rate. The
// ratios are not whole numbers, which is what makes it sound like an object instead of a beep.
export interface Partial {
  hz: number;
  amp: number;
  // Time constant of the decay.
  tauMs: number;
}

export function modal(partials: readonly Partial[], durationMs: number, sampleRate: number, phase = 0): Float32Array {
  const out = new Float32Array(samplesOf(durationMs, sampleRate));
  for (const p of partials) {
    const step = (2 * Math.PI * p.hz) / sampleRate;
    const k = Math.exp(-1 / Math.max(1, (p.tauMs / 1000) * sampleRate));
    let level = p.amp;
    for (let i = 0; i < out.length; i++) {
      out[i] = (out[i] ?? 0) + Math.sin(phase + step * i) * level;
      level *= k;
    }
  }
  return out;
}
