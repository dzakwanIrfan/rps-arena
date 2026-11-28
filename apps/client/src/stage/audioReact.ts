import type { MusicClock } from '../audio/audioManager';
import { LOOP_MS, type DrumHit } from '../audio/music';

// ADR 015, docs/threejs-immersion/03 section 9: the room hears the music without analysing it. The score is ours
// (audio/music.ts SCORE) and the loop's start is known (audio/bgm.ts), so the lantern pulses exactly on the taiko.
// Pure: the runtime reads it once per ambient frame, with Stage motion Full only; Calm and reduced never call it.

export const PULSE_DECAY_MS = 180;
export const PULSE_MAX = 1.5;
export const FLICKER = 0.5;

// Where the loop is now, in ms (0 before it started).
export function loopMs(clock: Pick<MusicClock, 'startedAt' | 'now'>): number {
  const elapsed = (clock.now - clock.startedAt) * 1000;
  return elapsed <= 0 ? 0 : elapsed % LOOP_MS;
}

// The lantern's brightness offset in ramp steps: +1 on a don and +0.5 on a ka (duel layer only), fading over 180 ms,
// over a slow seeded flicker of +-0.5 step; all scaled by the music's level and by the layer (duel 1, menu 0.5).
// Muted, the slider at 0, or no music: exactly 0, a still lantern, because nothing is heard to follow.
export function lanternPulse(clock: MusicClock | null, hits: readonly DrumHit[], seed: number): number {
  if (!clock?.playing || clock.level <= 0) return 0;
  const t = loopMs(clock);
  let drum = 0;
  if (clock.layers.duel) {
    for (const h of hits) {
      const since = (t - h.ms + LOOP_MS) % LOOP_MS;
      if (since < PULSE_DECAY_MS) drum += (h.kind === 'don' ? 1 : 0.5) * (1 - since / PULSE_DECAY_MS);
    }
  }
  const flicker = FLICKER * (Math.sin(t / 97 + seed * 1.3) * 0.6 + Math.sin(t / 233 + seed * 0.7) * 0.4);
  const scale = clock.level * (clock.layers.duel ? 1 : 0.5);
  return Math.max(-FLICKER, Math.min(PULSE_MAX, (Math.min(PULSE_MAX, drum) + flicker) * scale));
}

// The dust drifts 10% faster while the duel layer plays, scaled by the music's level.
export function dustSpeed(clock: MusicClock | null): number {
  if (!clock?.playing || !clock.layers.duel) return 1;
  return 1 + 0.1 * Math.max(0, Math.min(1, clock.level));
}
