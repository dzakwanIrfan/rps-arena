import { describe, expect, it } from 'vitest';
import { createGovernor, initialTier, percentile95, SUSTAIN_MS, TIER_CONTENT, WINDOW } from './tier';

// Feeds `ms` frames for `forMs` of wall time; returns every change the governor reported.
function feed(g: ReturnType<typeof createGovernor>, ms: number, forMs: number, start = 0) {
  const changes: string[] = [];
  for (let t = start; t < start + forMs; t += ms) {
    const c = g.sample(ms, t);
    if (c) changes.push(c);
  }
  return changes;
}

describe('quality tier and governor (docs/threejs-immersion/04 section 3)', () => {
  it('sets what each tier holds', () => {
    expect(TIER_CONTENT.high).toMatchObject({ dust: 128, blobs: 8, halo: true, ambient: true });
    expect(TIER_CONTENT.medium).toMatchObject({ dust: 64, blobs: 6 });
    expect(TIER_CONTENT.low).toMatchObject({ dust: 0, blobs: 4, halo: false, ambient: false });
  });

  it('starts low on a 2 GB device, medium otherwise', () => {
    expect(initialTier({ deviceMemory: 2 })).toBe('low');
    expect(initialTier({ deviceMemory: 8 })).toBe('medium');
    expect(initialTier({ deviceMemory: null })).toBe('medium');
  });

  it('takes the 95th percentile', () => {
    expect(percentile95([])).toBeNull();
    expect(percentile95(Array.from({ length: 100 }, (_, i) => i + 1))).toBe(95);
  });

  it('promotes a capable machine to high after 2 s under 12 ms, and never a weak one', () => {
    const fast = createGovernor({ initial: 'medium', mayReachHigh: true, enabled: true });
    expect(feed(fast, 8, 2_100)).toEqual(['high']);
    const weak = createGovernor({ initial: 'medium', mayReachHigh: false, enabled: true });
    expect(feed(weak, 8, 2_100)).toEqual([]);
  });

  it('drops one step after 3 s over the limit, and to flat from low', () => {
    const g = createGovernor({ initial: 'medium', mayReachHigh: false, enabled: true });
    expect(feed(g, 25, SUSTAIN_MS - 100)).toEqual([]);
    expect(feed(g, 25, 400, SUSTAIN_MS - 100)).toEqual(['low']);
    expect(feed(g, 40, SUSTAIN_MS + 200, 10_000)).toEqual(['flat']);
  });

  it('a short spike drops nothing', () => {
    const g = createGovernor({ initial: 'medium', mayReachHigh: false, enabled: true });
    feed(g, 30, 1_000);
    expect(feed(g, 10, 4_000, 1_000)).toEqual([]);
    expect(g.tier()).toBe('medium');
  });

  it('rises only at a round boundary, with enough fast frames', () => {
    const g = createGovernor({ initial: 'low', mayReachHigh: true, enabled: true });
    feed(g, 10, 2_100);
    expect(g.tier()).toBe('low');
    expect(g.boundary()).toBe('medium');
    expect(g.boundary()).toBeNull();
    feed(g, 10, WINDOW * 10, 5_000);
    expect(g.boundary()).toBe('high');
  });

  it('never adapts a forced stage, and a forced tier stays', () => {
    const forced = createGovernor({ initial: 'medium', mayReachHigh: true, enabled: false });
    expect(feed(forced, 50, 10_000)).toEqual([]);
    expect(forced.p95()).toBe(50);
    const g = createGovernor({ initial: 'medium', mayReachHigh: false, enabled: true });
    g.force('low');
    expect(feed(g, 50, 10_000)).toEqual([]);
    expect(g.tier()).toBe('low');
  });
});
