import { describe, expect, it } from 'vitest';
import type { MusicClock } from '../audio/audioManager';
import { drumHits, LOOP_MS } from '../audio/music';
import { dustSpeed, lanternPulse, loopMs, PULSE_MAX } from './audioReact';

const hits = drumHits('duel');
const clockAt = (ms: number, patch: Partial<MusicClock> = {}): MusicClock => ({ playing: true, startedAt: 10, now: 10 + ms / 1000, layers: { menu: true, duel: true }, level: 1, ...patch });

describe('audio-reactive lantern (docs/threejs-immersion/03 section 9)', () => {
  it('reads the loop position from the context clock', () => {
    expect(loopMs(clockAt(500))).toBeCloseTo(500);
    expect(loopMs(clockAt(LOOP_MS + 250))).toBeCloseTo(250);
    expect(loopMs({ startedAt: 10, now: 9 })).toBe(0);
  });

  it('pulses on a don and fades within 180 ms', () => {
    const don = hits.find((h) => h.kind === 'don')!;
    const on = lanternPulse(clockAt(don.ms + 1), hits, 1);
    const later = lanternPulse(clockAt(don.ms + 200), hits, 1);
    expect(on).toBeGreaterThan(later);
    expect(on).toBeGreaterThan(0.4);
    expect(on).toBeLessThanOrEqual(PULSE_MAX);
  });

  it('is exactly still when muted, at slider 0, without music, or with no clock', () => {
    expect(lanternPulse(clockAt(5, { level: 0 }), hits, 1)).toBe(0);
    expect(lanternPulse(clockAt(5, { playing: false }), hits, 1)).toBe(0);
    expect(lanternPulse(null, hits, 1)).toBe(0);
  });

  it('keeps the menu to a gentle flicker (no drums, half scale) inside -0.5..+1.5 steps', () => {
    for (let ms = 0; ms < LOOP_MS; ms += 37) {
      const menu = lanternPulse(clockAt(ms, { layers: { menu: true, duel: false } }), hits, 3);
      expect(Math.abs(menu)).toBeLessThanOrEqual(0.25 + 1e-9);
      const duel = lanternPulse(clockAt(ms), hits, 3);
      expect(duel).toBeGreaterThanOrEqual(-0.5);
      expect(duel).toBeLessThanOrEqual(PULSE_MAX);
    }
  });

  it('drifts the dust 10% faster only while the duel layer plays, by the level', () => {
    expect(dustSpeed(null)).toBe(1);
    expect(dustSpeed(clockAt(0, { layers: { menu: true, duel: false } }))).toBe(1);
    expect(dustSpeed(clockAt(0))).toBeCloseTo(1.1);
    expect(dustSpeed(clockAt(0, { level: 0.5 }))).toBeCloseTo(1.05);
  });
});
