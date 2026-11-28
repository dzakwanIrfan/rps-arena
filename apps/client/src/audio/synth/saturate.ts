// Soft saturation: rounds the peaks of a hit so it sounds dense instead of spiky (a little "8-bit warmth").
export function saturate(signal: Float32Array, drive = 2): Float32Array {
  const norm = Math.tanh(drive);
  for (let i = 0; i < signal.length; i++) signal[i] = Math.tanh(drive * (signal[i] ?? 0)) / norm;
  return signal;
}
