import { describe, expect, it } from 'vitest';
import { DEFAULT_DURATIONS, INSTANT_DURATIONS, motionDurations, motionMode, parseDuration, REDUCED_DURATIONS } from './motion';

describe('motion', () => {
  it('lets ?motion=instant win over the media query', () => {
    expect(motionMode('?motion=instant')).toBe('instant');
    expect(motionMode('?debug=1')).not.toBe('instant');
  });

  it('parses CSS times', () => {
    expect(parseDuration('240ms')).toBe(240);
    expect(parseDuration(' 0.3s ')).toBe(300);
    expect(parseDuration('0ms')).toBe(0);
    expect(parseDuration('')).toBeNull();
    expect(parseDuration('steps(4, end)')).toBeNull();
  });

  it('reads live tokens and falls back per token', () => {
    const tokens: Record<string, string> = { '--dur-beat': '200ms', '--dur-banner': 'nonsense' };
    const d = motionDurations('normal', (t) => tokens[t] ?? '');
    expect(d.beat).toBe(200);
    expect(d.banner).toBe(DEFAULT_DURATIONS.banner);
    expect(d.hold).toBe(DEFAULT_DURATIONS.hold);
  });

  it('uses the reduced fallback without CSS, and zero for instant', () => {
    expect(motionDurations('reduced', () => '')).toEqual(REDUCED_DURATIONS);
    expect(motionDurations('instant', () => '999ms')).toEqual(INSTANT_DURATIONS);
  });
});
