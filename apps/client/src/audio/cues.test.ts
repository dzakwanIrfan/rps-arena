import { describe, expect, it } from 'vitest';
import { CUES, renderCue, type CueId } from './cues';
import { peak, rms, toDb } from './synth/measure';

const SR = 48_000;
const ids = Object.keys(CUES) as CueId[];

describe('cue recipes (doc 04 sections 2, 4, 7)', () => {
  it('layers every cue: no single raw tone', () => {
    for (const id of ids) expect(CUES[id].layers.length, id).toBeGreaterThanOrEqual(2);
  });

  it('renders the same samples for the same seed, and another variant for another seed', () => {
    for (const id of ids) {
      const [a, b] = CUES[id].seeds;
      expect(renderCue(CUES[id], SR, a ?? 1)).toEqual(renderCue(CUES[id], SR, a ?? 1));
      expect(renderCue(CUES[id], SR, b ?? 2)).not.toEqual(renderCue(CUES[id], SR, a ?? 1));
    }
  });

  it('has the documented length, finite samples, a peak under -3 dBFS, and real energy', () => {
    for (const id of ids) {
      const out = renderCue(CUES[id], SR, 1);
      expect(out.length, id).toBe(Math.round((CUES[id].durationMs / 1000) * SR));
      expect(out.every(Number.isFinite), id).toBe(true);
      expect(toDb(peak(out)), id).toBeLessThanOrEqual(-3);
      expect(toDb(rms(out)), id).toBeGreaterThan(-40);
    }
  });

  it('starts and ends near silence, so a cue never clicks', () => {
    for (const id of ids) {
      const out = renderCue(CUES[id], SR, 1);
      expect(Math.abs(out[out.length - 1] ?? 1), id).toBeLessThan(1e-3);
      expect(Math.abs(out[0] ?? 1), id).toBeLessThan(0.05);
    }
  });

  it('puts the second hyoshigi clack 140 ms after the first', () => {
    const out = renderCue(CUES['hyoshigi-double'], SR, 21);
    const window = (fromMs: number, toMs: number) => rms(out.subarray(Math.round((fromMs / 1000) * SR), Math.round((toMs / 1000) * SR)));
    // Loud at both strikes, quiet just before the second.
    expect(window(0, 10)).toBeGreaterThan(window(125, 138) * 4);
    expect(window(140, 150)).toBeGreaterThan(window(125, 138) * 4);
  });
});
