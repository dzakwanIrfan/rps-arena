// Loudness is measured from the samples, never guessed (doc 04 section 7).

export function peak(signal: Float32Array): number {
  let max = 0;
  for (const v of signal) max = Math.max(max, Math.abs(v));
  return max;
}

export function rms(signal: Float32Array): number {
  if (signal.length === 0) return 0;
  let sum = 0;
  for (const v of signal) sum += v * v;
  return Math.sqrt(sum / signal.length);
}

export const toDb = (amplitude: number): number => (amplitude > 0 ? 20 * Math.log10(amplitude) : -Infinity);
export const fromDb = (db: number): number => 10 ** (db / 20);

// Adds src into target from sample `offset`, scaled by gain.
export function mixInto(target: Float32Array, src: Float32Array, offset = 0, gain = 1): Float32Array {
  for (let i = 0; i < src.length && offset + i < target.length; i++) target[offset + i] = (target[offset + i] ?? 0) + (src[i] ?? 0) * gain;
  return target;
}

// Scales the whole buffer so its peak sits at peakDb (dBFS). Silence stays silence.
export function normalize(signal: Float32Array, peakDb: number): Float32Array {
  const p = peak(signal);
  if (p === 0) return signal;
  const g = fromDb(peakDb) / p;
  for (let i = 0; i < signal.length; i++) signal[i] = (signal[i] ?? 0) * g;
  return signal;
}
