import { samplesOf } from './envelope';
import { onePoleLowpass } from './filters';
import { signed } from './prng';

// Karplus-Strong plucked string for the koto (doc 04 section 1.1): a burst of noise circulates in a delay line one
// period long, averaged on every pass, so the high harmonics die first like a real string.
//
// The two-point average delays half a sample and the line is a whole number of samples, so on its own a high note
// at 22.05 kHz comes out up to ~30 cents sharp or flat. A first-order allpass supplies the missing fraction (Jaffe and
// Smith), which keeps every note of the motif on its scale.
export interface PluckOptions {
  // 0..1: how much of the pluck's noise passes; lower is a softer, rounder pluck.
  brightness?: number;
  // Per-pass loss; closer to 1 rings longer.
  decay?: number;
}

export function karplus(hz: number, durationMs: number, sampleRate: number, next: () => number, { brightness = 0.6, decay = 0.996 }: PluckOptions = {}): Float32Array {
  const out = new Float32Array(samplesOf(durationMs, sampleRate));
  const period = sampleRate / hz;
  const n = Math.max(2, Math.floor(period - 0.5));
  const frac = Math.min(0.999, Math.max(0.001, period - 0.5 - n));
  const c = (1 - frac) / (1 + frac);
  const line = new Float32Array(n);
  for (let i = 0; i < n; i++) line[i] = signed(next);
  onePoleLowpass(line, sampleRate, 400 + brightness * 9000);
  // Remove the excitation's DC offset, or the string would carry a constant that never decays.
  const mean = line.reduce((a, b) => a + b, 0) / n;
  for (let i = 0; i < n; i++) line[i] = (line[i] ?? 0) - mean;

  let idx = 0;
  let prev = 0;
  let apX = 0;
  let apY = 0;
  for (let i = 0; i < out.length; i++) {
    const x = line[idx] ?? 0;
    out[i] = x;
    const lp = decay * 0.5 * (x + prev);
    prev = x;
    const ap = c * lp + apX - c * apY;
    apX = lp;
    apY = ap;
    line[idx] = ap;
    idx = (idx + 1) % n;
  }
  return out;
}
