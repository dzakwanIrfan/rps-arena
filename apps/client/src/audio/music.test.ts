import { describe, expect, it } from 'vitest';
import { BARS, createLayerRender, LOOP_MS, MUSIC_LAYERS, renderLayer } from './music';
import { peak, rms, toDb } from './synth/measure';

// A low rate keeps the test fast; the structure does not depend on it.
const SR = 8_000;

describe('music (doc 04 section 5)', () => {
  it('is 16 bars at 92 BPM: 41.74 s', () => {
    expect(BARS).toBe(16);
    expect(LOOP_MS / 1000).toBeCloseTo(41.74, 2);
  });

  it.each(MUSIC_LAYERS)('%s: finite, loud enough, under -3 dBFS peak, and seamless at the loop point', (layer) => {
    const out = renderLayer(layer, SR);
    expect(out.samples.length).toBe(Math.round((LOOP_MS / 1000) * SR));
    expect(out.samples.every(Number.isFinite)).toBe(true);
    expect(out.peakDb).toBeLessThanOrEqual(-3);
    expect(out.rmsDb).toBeGreaterThan(-34);
    // No click at the seam: what rings through the loop point moves no more than the signal does just before it.
    expect(out.seamJump).toBeLessThanOrEqual(out.neighbourJump * 1.5 + 1e-4);
    // No dropout either: the first 200 ms still carry what rang out of bar 16 plus the new downbeat.
    const head = out.samples.subarray(0, SR / 5);
    expect(toDb(rms(head))).toBeGreaterThan(out.rmsDb - 12);
  });

  it('renders the same samples bar by bar as all at once, in any bar order', () => {
    const whole = renderLayer('menu', SR).samples;
    const r = createLayerRender('menu', SR);
    for (let bar = BARS - 1; bar >= 0; bar--) r.renderBar(bar);
    const parts = r.finish().samples;
    // A plain loop: toEqual on 333,000 samples is very slow. Another order of additions differs only in rounding.
    expect(parts.length).toBe(whole.length);
    expect(parts.every((v, i) => Math.abs(v - (whole[i] ?? 0)) < 1e-6)).toBe(true);
  });

  it('keeps the two layers together around -24 dBFS', () => {
    const [a, b] = MUSIC_LAYERS.map((l) => renderLayer(l, SR).samples);
    const sum = new Float32Array(a?.length ?? 0);
    for (let i = 0; i < sum.length; i++) sum[i] = (a?.[i] ?? 0) + (b?.[i] ?? 0);
    expect(toDb(rms(sum))).toBeGreaterThan(-27);
    expect(toDb(rms(sum))).toBeLessThan(-21);
    expect(toDb(peak(sum))).toBeLessThan(0);
  });
});
