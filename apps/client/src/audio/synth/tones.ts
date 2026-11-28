import { samplesOf } from './envelope';
import { biquad, onePoleLowpass } from './filters';
import { whiteNoise } from './noise';

// Tones that are not plucked or struck: the chip bass of the 8-bit side, and the breathy flute pad of the music.

// PolyBLEP smooths the jump of a naive pulse wave, which would otherwise alias into whistles at 22.05 kHz.
function polyBlep(t: number, dt: number): number {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

// A pulse wave (duty 0.25 is the classic hollow chip bass), with a short attack and release, then a gentle lowpass.
export function pulse(hz: number, durationMs: number, sampleRate: number, { duty = 0.25, attackMs = 6, releaseMs = 60, lowpassHz = 1400 } = {}): Float32Array {
  const out = new Float32Array(samplesOf(durationMs, sampleRate));
  const dt = hz / sampleRate;
  let t = 0;
  const attack = samplesOf(attackMs, sampleRate);
  const release = samplesOf(releaseMs, sampleRate);
  for (let i = 0; i < out.length; i++) {
    let v = t < duty ? 1 : -1;
    v += polyBlep(t, dt);
    v -= polyBlep((t + 1 - duty) % 1, dt);
    const env = Math.min(1, i / attack, (out.length - i) / release);
    out[i] = (v - (2 * duty - 1)) * env;
    t = (t + dt) % 1;
  }
  return onePoleLowpass(out, sampleRate, lowpassHz);
}

// A breathy flute-like pad (shakuhachi in spirit): sine plus a soft triangle, a slow swell, vibrato that arrives
// late as a player's would, and a thread of breath noise around the note.
export function breathPad(
  hz: number,
  durationMs: number,
  sampleRate: number,
  next: () => number,
  { attackMs = 400, releaseMs = 600, vibratoDelayMs = 500, vibratoHz = 5, vibratoCents = 18, breath = 0.18 } = {},
): Float32Array {
  const out = new Float32Array(samplesOf(durationMs, sampleRate));
  const attack = samplesOf(attackMs, sampleRate);
  const release = samplesOf(releaseMs, sampleRate);
  const vibStart = samplesOf(vibratoDelayMs, sampleRate);
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const vibDepth = i < vibStart ? 0 : Math.min(1, (i - vibStart) / attack);
    const cents = vibDepth * vibratoCents * Math.sin((2 * Math.PI * vibratoHz * i) / sampleRate);
    phase += (2 * Math.PI * hz * 2 ** (cents / 1200)) / sampleRate;
    const tri = (2 / Math.PI) * Math.asin(Math.sin(phase));
    const env = Math.min(1, i / attack, (out.length - i) / release);
    out[i] = (Math.sin(phase) * 0.8 + tri * 0.2) * env;
  }
  const air = whiteNoise(out.length, next);
  biquad(air, sampleRate, 'bandpass', hz * 2, 2);
  for (let i = 0; i < out.length; i++) {
    const env = Math.min(1, i / attack, (out.length - i) / release);
    out[i] = (out[i] ?? 0) + (air[i] ?? 0) * breath * env;
  }
  return out;
}

// Equal temperament from note names: "D4", "Eb4", "A#3". A4 = 440 Hz.
const STEPS: Record<string, number> = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };
export function hzOf(note: string): number {
  const m = /^([A-G])(b|#)?(-?\d)$/.exec(note);
  if (!m) throw new Error(`hzOf: not a note: ${note}`);
  const [, letter = 'A', accidental, octave = '4'] = m;
  const semis = (STEPS[letter] ?? 0) + (accidental === 'b' ? -1 : accidental === '#' ? 1 : 0) + (Number(octave) - 4) * 12;
  return 440 * 2 ** (semis / 12);
}
