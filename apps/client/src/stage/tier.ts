// ADR 015, docs/threejs-immersion/04 section 3: the quality tier sets what the stage holds, never its resolution (the
// art resolution is small at every tier). Pure: the runtime feeds it frame times; every threshold is a unit test.

export type Tier = 'high' | 'medium' | 'low';

export interface TierContent {
  dust: number;
  halo: boolean;
  blobs: number;
  // Ambient life (breathing, parallax, dust, the lantern's pulse); off at low, as with Calm.
  ambient: boolean;
}

export const TIER_CONTENT: Readonly<Record<Tier, TierContent>> = {
  high: { dust: 128, halo: true, blobs: 8, ambient: true },
  medium: { dust: 64, halo: true, blobs: 6, ambient: true },
  low: { dust: 0, halo: false, blobs: 4, ambient: false },
};

export function initialTier({ deviceMemory }: { deviceMemory: number | null }): Tier {
  return deviceMemory !== null && deviceMemory <= 2 ? 'low' : 'medium';
}

export const WINDOW = 120;
export const SUSTAIN_MS = 3_000;
export const PROMOTE_AFTER_MS = 2_000;
// p95 above this for 3 s drops one step (low drops to flat).
const DOWN_AT: Record<Tier, number> = { high: 16.7, medium: 20, low: 33 };
// p95 under this at a round or hand boundary rises one step (hysteresis: well below the next tier's limit).
const UP_AT: Record<Tier, number> = { high: Infinity, medium: 12, low: 14 };

export interface GovernorOptions {
  initial: Tier;
  // A hardware renderer and at least 8 cores: the only machines that may reach high.
  mayReachHigh: boolean;
  // Only the production policy adapts (reason auto); a forced stage (?stage=3d, E2E) keeps its tier.
  enabled: boolean;
}

export interface Governor {
  // One frame interval; returns the new tier (or 'flat') when it changed, else null.
  sample(frameMs: number, nowMs: number): Tier | 'flat' | null;
  // A round or a hand ended: the only moment the tier may rise.
  boundary(): Tier | null;
  tier(): Tier;
  p95(): number | null;
  // Dev hook (window.__rpsStageDebug.setTier): pins a tier and stops adapting.
  force(tier: Tier): void;
}

export function percentile95(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)]!;
}

export function createGovernor({ initial, mayReachHigh, enabled }: GovernorOptions): Governor {
  let tier = initial;
  let on = enabled;
  let samples: number[] = [];
  let firstAt: number | null = null;
  let overSince: number | null = null;
  let promoted = false;
  const p95 = () => percentile95(samples);
  const reset = () => {
    samples = [];
    overSince = null;
  };
  const DOWN: Record<Tier, Tier | 'flat'> = { high: 'medium', medium: 'low', low: 'flat' };
  const UP: Record<Tier, Tier | null> = { high: null, medium: mayReachHigh ? 'high' : null, low: 'medium' };
  return {
    sample(frameMs, nowMs) {
      if (!Number.isFinite(frameMs) || frameMs <= 0) return null;
      samples.push(frameMs);
      if (samples.length > WINDOW) samples.shift();
      if (!on) return null;
      firstAt ??= nowMs;
      const p = p95()!;
      // The first two seconds of drawing decide whether a capable machine starts at high.
      if (!promoted && nowMs - firstAt >= PROMOTE_AFTER_MS) {
        promoted = true;
        if (tier === 'medium' && mayReachHigh && p < UP_AT.medium) {
          tier = 'high';
          reset();
          return tier;
        }
      }
      if (p > DOWN_AT[tier]) {
        overSince ??= nowMs;
        if (nowMs - overSince >= SUSTAIN_MS) {
          const next = DOWN[tier];
          reset();
          if (next === 'flat') {
            on = false;
            return 'flat';
          }
          tier = next;
          return tier;
        }
      } else overSince = null;
      return null;
    },
    boundary() {
      const p = p95();
      const up = UP[tier];
      if (!on || !up || p === null || samples.length < WINDOW / 2 || p >= UP_AT[tier]) return null;
      tier = up;
      reset();
      return tier;
    },
    tier: () => tier,
    p95,
    force(next) {
      tier = next;
      on = false;
      reset();
    },
  };
}
