// ADR 015, docs/threejs-immersion/02 section 5.1: a critically damped spring, the fastest way to a target without
// passing it. With omega = 5.8 / T a move that starts at rest is within 2% of its target after T (the duration token),
// and T = 0 is a cut. The exact solution is used, so a long frame never makes it overshoot.

export const omegaFor = (ms: number): number => (ms <= 0 ? Number.POSITIVE_INFINITY : 5.8 / (ms / 1000));

// One step of dt seconds: [position, velocity].
export function springStep(x: number, v: number, target: number, omega: number, dt: number): [number, number] {
  if (!Number.isFinite(omega) || dt <= 0) return Number.isFinite(omega) ? [x, v] : [target, 0];
  const d = x - target;
  const k = v + omega * d;
  const e = Math.exp(-omega * dt);
  return [target + (d + k * dt) * e, (v - omega * k * dt) * e];
}

export interface Spring {
  value: number;
  velocity: number;
  target: number;
  omega: number;
}

export const spring = (value: number): Spring => ({ value, velocity: 0, target: value, omega: Number.POSITIVE_INFINITY });

export function stepSpring(s: Spring, dt: number): void {
  [s.value, s.velocity] = springStep(s.value, s.velocity, s.target, s.omega, dt);
}

// Settled: close enough, and slow enough (per second), that another frame would not move a pixel.
export const settled = (s: Spring, epsilon = 1e-3, perSecond = epsilon * 10): boolean => Math.abs(s.value - s.target) < epsilon && Math.abs(s.velocity) < perSecond;
