import { describe, expect, it } from 'vitest';
import { drum } from './drum';
import { karplus } from './karplus';
import { mulberry32 } from './prng';
import { roomImpulse } from './room';
import { hzOf, pulse } from './tones';

const SR = 22_050;

// Frequency from upward zero crossings over a stretch of signal.
function pitchOf(signal: Float32Array, from: number, to: number, sampleRate: number): number {
  const crossings: number[] = [];
  for (let i = from + 1; i < to; i++) if ((signal[i - 1] ?? 0) <= 0 && (signal[i] ?? 0) > 0) crossings.push(i);
  const first = crossings[0] ?? 0;
  const last = crossings.at(-1) ?? 0;
  return ((crossings.length - 1) * sampleRate) / (last - first);
}

// Pitch near `expected`: the lag with the strongest self-similarity, refined between samples (parabolic).
function autocorrelationPitch(signal: Float32Array, sampleRate: number, expected: number): number {
  const corr = (lag: number) => {
    let sum = 0;
    for (let i = 0; i + lag < signal.length; i++) sum += (signal[i] ?? 0) * (signal[i + lag] ?? 0);
    return sum;
  };
  const centre = sampleRate / expected;
  let best = Math.floor(centre * 0.8);
  for (let lag = best; lag <= Math.ceil(centre * 1.2); lag++) if (corr(lag) > corr(best)) best = lag;
  const [a, b, c] = [corr(best - 1), corr(best), corr(best + 1)];
  const shift = (a - c) / (2 * (a - 2 * b + c));
  return sampleRate / (best + shift);
}

describe('synth primitives', () => {
  it('names notes in equal temperament', () => {
    expect(hzOf('A4')).toBeCloseTo(440);
    expect(hzOf('D4')).toBeCloseTo(293.66, 1);
    expect(hzOf('Eb4')).toBeCloseTo(311.13, 1);
  });

  it.each(['D4', 'A4', 'D5'])('karplus plays %s in tune (within 10 cents), thanks to the fractional delay', (note) => {
    const out = karplus(hzOf(note), 800, SR, mulberry32(3), { brightness: 0.2 });
    const measured = autocorrelationPitch(out.subarray(SR * 0.1, SR * 0.5), SR, hzOf(note));
    expect(Math.abs(1200 * Math.log2(measured / hzOf(note)))).toBeLessThan(10);
  });

  it('karplus decays', () => {
    const out = karplus(hzOf('D4'), 2000, SR, mulberry32(1));
    const energy = (a: number, b: number) => out.subarray(a, b).reduce((s, v) => s + v * v, 0);
    expect(energy(SR * 1.5, SR * 2)).toBeLessThan(energy(0, SR * 0.5) / 4);
  });

  it('a drum falls in pitch', () => {
    const out = drum(SR, mulberry32(2), { startHz: 200, endHz: 60, sweepMs: 40, tauMs: 400, durationMs: 600, skinHz: 900, skinMs: 1, skin: 0 });
    expect(pitchOf(out, 0, SR * 0.03, SR)).toBeGreaterThan(pitchOf(out, SR * 0.3, SR * 0.5, SR) * 1.5);
  });

  it('the room impulse fades, with a different noise per ear', () => {
    const [l, r] = roomImpulse(SR);
    const head = l.subarray(0, SR * 0.1).reduce((s, v) => s + v * v, 0);
    const tail = l.subarray(SR * 1, SR * 1.2).reduce((s, v) => s + v * v, 0);
    expect(tail).toBeLessThan(head / 100);
    expect(l).not.toEqual(r);
  });

  it('the chip pulse carries no DC offset', () => {
    const out = pulse(hzOf('D2'), 1000, SR);
    const mean = out.reduce((s, v) => s + v, 0) / out.length;
    expect(Math.abs(mean)).toBeLessThan(0.02);
  });
});
