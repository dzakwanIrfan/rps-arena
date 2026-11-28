import { samplesOf } from './envelope';
import { onePoleLowpass } from './filters';
import { mulberry32, signed } from './prng';

// The one shared room (doc 04 section 2): an impulse response of decaying noise, a little darker as it fades, with a
// different noise per ear so the tail is wide. Every cue that sends to the room sounds as if it is in the same space.
export function roomImpulse(sampleRate: number, seed = 7, { durationMs = 1200, tauMs = 260, preDelayMs = 8, lowpassHz = 4200 } = {}): [Float32Array, Float32Array] {
  const length = samplesOf(durationMs, sampleRate);
  const pre = samplesOf(preDelayMs, sampleRate);
  const ear = (s: number) => {
    const next = mulberry32(s);
    const out = new Float32Array(length);
    const k = Math.exp(-1 / ((tauMs / 1000) * sampleRate));
    let level = 1;
    for (let i = pre; i < length; i++) {
      out[i] = signed(next) * level;
      level *= k;
    }
    onePoleLowpass(out, sampleRate, lowpassHz);
    // Scale to a modest energy so the convolver's output sits near the dry level of the send.
    let energy = 0;
    for (const v of out) energy += v * v;
    const g = 1 / Math.sqrt(energy || 1);
    for (let i = 0; i < length; i++) out[i] = (out[i] ?? 0) * g;
    return out;
  };
  return [ear(seed), ear(seed + 1)];
}
