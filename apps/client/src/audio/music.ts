import { BEAT_MS, MOTIF } from './motif';
import { don, drum, ka } from './synth/drum';
import { fadeOut, samplesOf } from './synth/envelope';
import { karplus } from './synth/karplus';
import { fromDb, mixInto, peak, rms, toDb } from './synth/measure';
import { mulberry32 } from './synth/prng';
import { breathPad, hzOf, pulse } from './synth/tones';

// The music (doc 04 section 5): 16 bars at 92 BPM in two layers that always play together and in phase. "menu" is
// the calm yo-scale koto, a chip bass drone, and a sparse breathy pad; "duel" adds taiko, shime ticks in part B, and
// passing notes from the in scale. Only the gain of each layer changes in play (bgm.ts).
//
// Rendered per bar, so baking can take one bar per idle slot; a note that rings past its bar is still written whole
// into the full buffer. The last 2 seconds (what rings past bar 16) are folded back onto the start, so the loop point
// is seamless.

export type MusicLayer = 'menu' | 'duel';
export const MUSIC_LAYERS: readonly MusicLayer[] = ['menu', 'duel'];

// Mono at 22.05 kHz: the music is lowpassed at 6.5 kHz anyway.
export const MUSIC_SAMPLE_RATE = 22_050;
export const BARS = 16;
export const BAR_MS = 4 * BEAT_MS;
export const LOOP_MS = BARS * BAR_MS;
export const TAIL_MS = 2_000;

// Each layer's RMS before the fader; together about -24 dBFS (doc 04 section 7). Peaks stay under -3 dBFS.
const LAYER_RMS_DB: Record<MusicLayer, number> = { menu: -25, duel: -28 };
const PEAK_LIMIT_DB = -3.5;

type Kind = 'koto' | 'pulse' | 'pad' | 'don' | 'ka' | 'shime';

export interface MusicEvent {
  // 0-based bar and beat within it.
  bar: number;
  beat: number;
  kind: Kind;
  note?: string;
  beats: number;
  gain: number;
}

const e = (bar: number, beat: number, kind: Kind, beats: number, gain: number, note?: string): MusicEvent => ({ bar, beat, kind, beats, gain, note });

function menuScore(): MusicEvent[] {
  const out: MusicEvent[] = [];
  const motif = (bar: number, gain: number, notes?: readonly string[]) => MOTIF.forEach((m, i) => out.push(e(bar, m.at, 'koto', m.beats, gain, notes?.[i] ?? m.note)));
  // Part A (bars 1-8): the motif, an answer, then a variation.
  motif(0, 1);
  [
    [0, 'G4', 0.5],
    [0.5, 'A4', 0.5],
    [1, 'B4', 1],
    [2, 'A4', 0.5],
    [2.5, 'G4', 1.5],
  ].forEach(([beat, note, beats]) => out.push(e(1, beat as number, 'koto', beats as number, 0.9, note as string)));
  motif(2, 1);
  [
    [0, 'A4', 1],
    [1, 'G4', 0.5],
    [1.5, 'E4', 0.5],
    [2, 'D4', 2],
  ].forEach(([beat, note, beats]) => out.push(e(3, beat as number, 'koto', beats as number, 0.9, note as string)));
  motif(4, 0.9, ['A4', 'B4', 'D5', 'B4', 'A4']);
  [
    [0, 'G4', 0.5],
    [0.5, 'A4', 0.5],
    [1, 'E4', 1],
    [2, 'D4', 2],
  ].forEach(([beat, note, beats]) => out.push(e(5, beat as number, 'koto', beats as number, 0.85, note as string)));
  motif(6, 0.95);
  [
    [0, 'E4', 1],
    [1, 'D4', 3],
  ].forEach(([beat, note, beats]) => out.push(e(7, beat as number, 'koto', beats as number, 0.85, note as string)));
  // Part B (bars 9-16): sparser; fragments of the motif with room to breathe.
  out.push(e(9, 0, 'koto', 0.5, 0.75, 'D4'), e(9, 0.5, 'koto', 1.5, 0.75, 'E4'));
  out.push(e(11, 0, 'koto', 2, 0.7, 'A4'));
  out.push(e(13, 0, 'koto', 0.5, 0.7, 'G4'), e(13, 0.5, 'koto', 1.5, 0.7, 'E4'));
  out.push(e(15, 2, 'koto', 2, 0.65, 'D4'));
  for (let bar = 0; bar < BARS; bar++) {
    const partA = bar < 8;
    // A low broken chord under the tune: D3, A3, E4 in part A; only D3 in part B.
    out.push(e(bar, 0, 'koto', 1.5, partA ? 0.4 : 0.35, 'D3'));
    if (partA) out.push(e(bar, 1.5, 'koto', 1.5, 0.3, 'A3'), e(bar, 3, 'koto', 1, 0.25, 'E4'));
    // Chip bass: D2 then A1 in part A; a long D2 every other bar in part B.
    if (partA) out.push(e(bar, 0, 'pulse', 2, 0.5, 'D2'), e(bar, 2, 'pulse', 2, 0.45, 'A1'));
    else if (bar % 2 === 0) out.push(e(bar, 0, 'pulse', 4, 0.35, 'D2'));
  }
  // The breathy pad, four bars at a time.
  out.push(e(0, 0, 'pad', 16, 0.22, 'A3'), e(4, 0, 'pad', 16, 0.22, 'D4'), e(8, 0, 'pad', 16, 0.2, 'D4'), e(12, 0, 'pad', 16, 0.2, 'A3'));
  return out;
}

function duelScore(): MusicEvent[] {
  const out: MusicEvent[] = [];
  for (let bar = 0; bar < BARS; bar++) {
    if (bar < 8) {
      out.push(e(bar, 0, 'don', 1, 1), e(bar, 2, 'don', 1, 0.8), e(bar, 1.5, 'ka', 0.5, 0.6), e(bar, 3.5, 'ka', 0.5, 0.7));
    } else {
      // Part B: one don per bar and the shime ticking lightly.
      out.push(e(bar, 0, 'don', 1, 0.9));
      for (const beat of [1, 2, 2.5, 3, 3.5]) out.push(e(bar, beat, 'shime', 0.5, beat === 2 ? 0.6 : 0.4));
    }
  }
  // Passing notes from the in scale at the end of every fourth bar.
  out.push(e(3, 3, 'koto', 0.5, 0.6, 'G4'), e(3, 3.5, 'koto', 0.5, 0.6, 'Eb4'));
  out.push(e(7, 3, 'koto', 0.5, 0.6, 'Bb4'), e(7, 3.5, 'koto', 0.5, 0.6, 'A4'));
  out.push(e(11, 3, 'koto', 0.5, 0.55, 'G4'), e(11, 3.5, 'koto', 0.5, 0.55, 'Eb4'));
  out.push(e(15, 3, 'koto', 0.5, 0.55, 'Eb4'), e(15, 3.5, 'koto', 0.5, 0.55, 'D4'));
  return out;
}

export const SCORE: Record<MusicLayer, readonly MusicEvent[]> = { menu: menuScore(), duel: duelScore() };

// ADR 015 (docs/threejs-immersion/03 section 9.1): the taiko hits of a layer, as ms offsets inside one loop, for the
// 3D stage's lantern. Read from the score itself, so the light can never drift from what plays. The menu has none.
export interface DrumHit {
  ms: number;
  kind: 'don' | 'ka';
}
export function drumHits(layer: MusicLayer): DrumHit[] {
  return SCORE[layer]
    .filter((ev) => ev.kind === 'don' || ev.kind === 'ka')
    .map((ev) => ({ ms: (ev.bar * 4 + ev.beat) * BEAT_MS, kind: ev.kind as 'don' | 'ka' }))
    .sort((a, b) => a.ms - b.ms);
}

function renderEvent(ev: MusicEvent, sampleRate: number, next: () => number): Float32Array {
  const ms = ev.beats * BEAT_MS;
  switch (ev.kind) {
    case 'koto':
      return fadeOut(karplus(hzOf(ev.note ?? 'D4'), ms + 1_200, sampleRate, next, { brightness: 0.5, decay: 0.995 }), sampleRate, 40);
    case 'pulse':
      return pulse(hzOf(ev.note ?? 'D2'), ms, sampleRate, { releaseMs: 120 });
    case 'pad':
      return breathPad(hzOf(ev.note ?? 'D4'), ms + 400, sampleRate, next, { attackMs: 1_500, releaseMs: 1_800 });
    case 'don':
      return don(sampleRate, next, 0.9);
    case 'ka':
      return ka(sampleRate, next);
    case 'shime':
      return drum(sampleRate, next, { startHz: 1900, endHz: 1700, sweepMs: 8, tauMs: 10, durationMs: 80, skinHz: 4200, skinQ: 2, skinMs: 5, skin: 0.9 });
  }
}

export const loopSamples = (sampleRate: number): number => samplesOf(LOOP_MS, sampleRate);

export interface LayerRender {
  // Renders the events that start in this bar (0..15).
  renderBar(bar: number): void;
  // Folds the tail onto the start, sets the level, and measures.
  finish(): { samples: Float32Array; rmsDb: number; peakDb: number; seamJump: number; neighbourJump: number };
}

export function createLayerRender(layer: MusicLayer, sampleRate = MUSIC_SAMPLE_RATE): LayerRender {
  const loop = loopSamples(sampleRate);
  const full = new Float32Array(loop + samplesOf(TAIL_MS, sampleRate));
  const events = SCORE[layer];
  const seedBase = layer === 'menu' ? 1_000 : 2_000;
  return {
    renderBar(bar) {
      events.forEach((ev, i) => {
        if (ev.bar !== bar) return;
        const offset = Math.round(((ev.bar * 4 + ev.beat) * BEAT_MS * sampleRate) / 1000);
        mixInto(full, renderEvent(ev, sampleRate, mulberry32(seedBase + i)), offset, ev.gain);
      });
    },
    finish() {
      const samples = full.slice(0, loop);
      // Overlap-add: what rang past the last bar continues from the first sample (doc 04 section 5.2).
      for (let i = loop; i < full.length; i++) samples[i - loop] = (samples[i - loop] ?? 0) + (full[i] ?? 0);
      // The RMS target, unless that would push a peak past the limit.
      const gain = Math.min(fromDb(LAYER_RMS_DB[layer]) / (rms(samples) || 1), fromDb(PEAK_LIMIT_DB) / (peak(samples) || 1));
      for (let i = 0; i < samples.length; i++) samples[i] = (samples[i] ?? 0) * gain;
      // The seam: what rings through the loop point (the last sample, then the first sample of the folded tail) must
      // continue as smoothly as the signal moves in the 100 ms before it. A downbeat at bar 1 is a new note with its
      // own onset, as at any other bar, so it is not part of this measure.
      const seamJump = Math.abs((full[loop] ?? 0) - (full[loop - 1] ?? 0)) * gain;
      let neighbourJump = 0;
      for (let i = loop - samplesOf(100, sampleRate); i < loop - 1; i++) neighbourJump = Math.max(neighbourJump, Math.abs((samples[i + 1] ?? 0) - (samples[i] ?? 0)));
      return { samples, rmsDb: Math.round(toDb(rms(samples)) * 10) / 10, peakDb: Math.round(toDb(peak(samples)) * 10) / 10, seamJump, neighbourJump };
    },
  };
}

// The whole layer at once (tests, and the Worker fallback if a bar is ever too slow for one idle slot).
export function renderLayer(layer: MusicLayer, sampleRate = MUSIC_SAMPLE_RATE) {
  const r = createLayerRender(layer, sampleRate);
  for (let bar = 0; bar < BARS; bar++) r.renderBar(bar);
  return r.finish();
}
