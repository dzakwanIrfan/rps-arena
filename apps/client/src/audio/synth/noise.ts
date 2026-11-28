import { signed } from './prng';

// White noise from the seeded generator: the raw material of every transient (wood clack, cloth, breath).
export function whiteNoise(length: number, next: () => number): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = signed(next);
  return out;
}
