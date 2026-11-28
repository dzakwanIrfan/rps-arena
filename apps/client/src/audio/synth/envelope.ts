// Amplitude shapes, applied in place. Times are in milliseconds, so a recipe reads like the table in doc 04 section 4.

export const samplesOf = (ms: number, sampleRate: number): number => Math.max(1, Math.round((ms / 1000) * sampleRate));

// A short linear attack, then an exponential decay with time constant tauMs (the level falls to 37% after tauMs).
// The attack keeps a sharp sound from clicking on its first sample.
export function attackDecay(signal: Float32Array, sampleRate: number, attackMs: number, tauMs: number): Float32Array {
  const attack = samplesOf(attackMs, sampleRate);
  const k = Math.exp(-1 / Math.max(1, (tauMs / 1000) * sampleRate));
  let level = 1;
  for (let i = 0; i < signal.length; i++) {
    const rise = i < attack ? i / attack : 1;
    if (i >= attack) level *= k;
    signal[i] = (signal[i] ?? 0) * rise * level;
  }
  return signal;
}

// A short fade at the very end, so a buffer never stops on a non-zero sample.
export function fadeOut(signal: Float32Array, sampleRate: number, ms = 4): Float32Array {
  const n = Math.min(signal.length, samplesOf(ms, sampleRate));
  for (let i = 0; i < n; i++) {
    const j = signal.length - 1 - i;
    signal[j] = (signal[j] ?? 0) * (i / n);
  }
  return signal;
}
