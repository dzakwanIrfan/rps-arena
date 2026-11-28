// Gameplay motion (ADR 010). The durations live in styles/tokens.css; this module reads them so the Visual Sequencer
// waits exactly as long as the CSS animates. Shell screens do not use this: they stay at MOTION 1.

export type MotionMode = 'normal' | 'reduced' | 'instant';

export interface MotionDurations {
  tap: number;
  beat: number;
  flip: number;
  travel: number;
  banner: number;
  hold: number;
  stagger: number;
  shake: number;
  // ADR 013: the classic duel's clash (docs/rematch-clash-audio/03 §5).
  faceoff: number;
  ma: number;
  charge: number;
  hitstop: number;
  effect: number;
  flash: number;
  // Extra pause before the verdict stamp: 0 normally, 300 ms with reduced motion so the reveal still reads in order.
  verdictHold: number;
}

// Same numbers as tokens.css, for when the stylesheet is not there (tests, the first frame before CSS loads).
export const DEFAULT_DURATIONS: Readonly<MotionDurations> = {
  tap: 80,
  beat: 240,
  flip: 320,
  travel: 480,
  banner: 900,
  hold: 600,
  stagger: 60,
  shake: 240,
  faceoff: 280,
  ma: 120,
  charge: 240,
  hitstop: 100,
  effect: 560,
  flash: 60,
  verdictHold: 0,
};

// Reduced motion: nothing moves, but a short hold keeps the steps of a reveal apart (tokens.css media block).
const STILL = { faceoff: 0, ma: 0, charge: 0, hitstop: 0, effect: 0, flash: 0 };

export const REDUCED_DURATIONS: Readonly<MotionDurations> = { tap: 0, beat: 0, flip: 0, travel: 0, banner: 0, hold: 300, stagger: 0, shake: 0, ...STILL, verdictHold: 300 };

export const INSTANT_DURATIONS: Readonly<MotionDurations> = { tap: 0, beat: 0, flip: 0, travel: 0, banner: 0, hold: 0, stagger: 0, shake: 0, ...STILL, verdictHold: 0 };

const TOKEN: Record<keyof MotionDurations, string> = {
  tap: '--dur-tap',
  beat: '--dur-beat',
  flip: '--dur-flip',
  travel: '--dur-travel',
  banner: '--dur-banner',
  hold: '--dur-hold',
  stagger: '--stagger',
  shake: '--shake-dur',
  faceoff: '--dur-faceoff',
  ma: '--dur-ma',
  charge: '--dur-charge',
  hitstop: '--dur-hitstop',
  effect: '--dur-effect',
  flash: '--dur-flash',
  verdictHold: '--clash-verdict-hold',
};

// `?motion=instant` (local runs and E2E) wins; otherwise the player's reduced-motion setting.
export function motionMode(search: string = safeSearch()): MotionMode {
  if (new URLSearchParams(search).get('motion') === 'instant') return 'instant';
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'normal';
  } catch {
    return 'normal';
  }
}

function safeSearch(): string {
  try {
    return typeof location === 'undefined' ? '' : location.search;
  } catch {
    return '';
  }
}

// "240ms" or "0.24s" to milliseconds; null when the value is missing or not a time.
export function parseDuration(value: string): number | null {
  const match = /^\s*(-?[\d.]+)(ms|s)\s*$/.exec(value);
  if (!match) return null;
  const n = Number(match[1]) * (match[2] === 's' ? 1000 : 1);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

// The durations for a mode. Normal and reduced read the live tokens (the CSS media block already swapped them for
// reduced motion) and fall back to the defaults per token; instant is all zero.
export function motionDurations(mode: MotionMode = motionMode(), read: (token: string) => string = readToken): MotionDurations {
  if (mode === 'instant') return { ...INSTANT_DURATIONS };
  const fallback = mode === 'reduced' ? REDUCED_DURATIONS : DEFAULT_DURATIONS;
  const out = { ...fallback };
  for (const key of Object.keys(TOKEN) as (keyof MotionDurations)[]) {
    const parsed = parseDuration(read(TOKEN[key]));
    if (parsed !== null) out[key] = parsed;
  }
  return out;
}

function readToken(token: string): string {
  try {
    return typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement).getPropertyValue(token) : '';
  } catch {
    return '';
  }
}
