// Filters on plain sample arrays, applied in place: a one-pole lowpass for warmth and the RBJ biquads (Audio EQ
// Cookbook) for the band-limited noise of clicks, clacks, and sweeps.

export function onePoleLowpass(signal: Float32Array, sampleRate: number, cutoffHz: number): Float32Array {
  const a = Math.exp((-2 * Math.PI * cutoffHz) / sampleRate);
  let y = 0;
  for (let i = 0; i < signal.length; i++) {
    y = (1 - a) * (signal[i] ?? 0) + a * y;
    signal[i] = y;
  }
  return signal;
}

export type BiquadKind = 'lowpass' | 'highpass' | 'bandpass';

export interface Coefficients {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

// Normalised by a0, so the difference equation is y = b0 x + b1 x1 + b2 x2 - a1 y1 - a2 y2.
export function coefficients(kind: BiquadKind, freqHz: number, q: number, sampleRate: number): Coefficients {
  const w0 = (2 * Math.PI * Math.min(Math.max(freqHz, 10), sampleRate * 0.45)) / sampleRate;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  let b0: number;
  let b1: number;
  let b2: number;
  switch (kind) {
    case 'lowpass':
      b0 = (1 - cos) / 2;
      b1 = 1 - cos;
      b2 = (1 - cos) / 2;
      break;
    case 'highpass':
      b0 = (1 + cos) / 2;
      b1 = -(1 + cos);
      b2 = (1 + cos) / 2;
      break;
    case 'bandpass':
      // Constant 0 dB peak gain.
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
      break;
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: (-2 * cos) / a0, a2: (1 - alpha) / a0 };
}

// A biquad whose coefficients may change while it runs (sweeps); the state carries across.
export function biquadState() {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  return (x: number, c: Coefficients): number => {
    const y = c.b0 * x + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y;
  };
}

export function biquad(signal: Float32Array, sampleRate: number, kind: BiquadKind, freqHz: number, q: number): Float32Array {
  const c = coefficients(kind, freqHz, q, sampleRate);
  const step = biquadState();
  for (let i = 0; i < signal.length; i++) signal[i] = step(signal[i] ?? 0, c);
  return signal;
}
