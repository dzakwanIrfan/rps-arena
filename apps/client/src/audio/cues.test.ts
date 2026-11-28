import { describe, expect, it } from 'vitest';
import { CUE_IDS, CUES, layerSets, renderCue } from './cues';
import { MOTIF } from './motif';
import { SCORE } from './music';
import { peak, rms, toDb } from './synth/measure';

const SR = 48_000;

describe('cue recipes (doc 04 sections 2, 4, 7)', () => {
  it('covers the 19 cues of the event table', () => {
    expect(CUE_IDS).toHaveLength(19);
  });

  it.each(CUE_IDS)('%s: at least two layers in every variant, so no cue is a single raw tone', (id) => {
    for (const layers of layerSets(CUES[id])) expect(layers.length).toBeGreaterThanOrEqual(2);
  });

  it.each(CUE_IDS)('%s: same samples for the same seed, the documented length, finite, peak under -3 dBFS, real energy, silent end', (id) => {
    const recipe = CUES[id];
    const seed = recipe.seeds[0] ?? 1;
    const a = renderCue(recipe, SR, seed);
    expect(renderCue(recipe, SR, seed)).toEqual(a);
    for (const channel of a) {
      expect(channel.length).toBe(Math.round((recipe.durationMs / 1000) * SR));
      expect(channel.every(Number.isFinite)).toBe(true);
      expect(toDb(peak(channel))).toBeLessThanOrEqual(-3);
      expect(Math.abs(channel[channel.length - 1] ?? 1)).toBeLessThan(1e-3);
    }
    expect(Math.max(...a.map((c) => toDb(rms(c))))).toBeGreaterThan(-45);
  });

  it('gives each round-robin seed and each named variant its own samples', () => {
    for (const id of CUE_IDS) {
      const recipe = CUES[id];
      const [s1, s2] = recipe.seeds;
      if (s2 !== undefined) expect(renderCue(recipe, SR, s2), id).not.toEqual(renderCue(recipe, SR, s1 ?? 1));
      const names = Object.keys(recipe.named ?? {});
      const rendered = names.map((n) => renderCue(recipe, SR, s1 ?? 1, n));
      for (let i = 1; i < rendered.length; i++) expect(rendered[i], `${id} ${names[i]}`).not.toEqual(rendered[0]);
    }
  });

  it('keeps the stingers, the rin, and the closing bell on pitch: no random detune', () => {
    for (const id of ['win-stinger', 'lose-stinger', 'draw-stinger', 'rematch-rin', 'rematch-closed'] as const) expect(CUES[id].detuneCents, id).toBe(0);
  });

  it('pans the draw hits left and right: stereo with different channels', () => {
    const [left, right] = renderCue(CUES['clash-deflect'], SR, 131, 'rock');
    expect(left && right).toBeTruthy();
    expect(left).not.toEqual(right);
  });

  it('puts the second hyoshigi clack 140 ms after the first', () => {
    const [out = new Float32Array()] = renderCue(CUES['hyoshigi-double'], SR, 21);
    const window = (fromMs: number, toMs: number) => rms(out.subarray(Math.round((fromMs / 1000) * SR), Math.round((toMs / 1000) * SR)));
    expect(window(0, 10)).toBeGreaterThan(window(125, 138) * 4);
    expect(window(140, 150)).toBeGreaterThan(window(125, 138) * 4);
  });

  it('stops the taiko riser by 320 ms, so the "ma" pause is silent', () => {
    expect(CUES['taiko-riser'].durationMs).toBe(320);
  });

  it('uses the one signature motif in the music too', () => {
    const opening = SCORE.menu.filter((ev) => ev.bar === 0 && ev.kind === 'koto' && ev.gain === 1).map((ev) => [ev.note, ev.beat]);
    expect(opening).toEqual(MOTIF.map((m) => [m.note, m.at]));
  });
});
