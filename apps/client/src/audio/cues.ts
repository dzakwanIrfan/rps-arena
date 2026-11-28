import { MOTIF, MOTIF_BEATS } from './motif';
import { don, drum, ka } from './synth/drum';
import { attackDecay, fadeOut, samplesOf } from './synth/envelope';
import { biquad, onePoleLowpass } from './synth/filters';
import { karplus } from './synth/karplus';
import { modal, type Partial } from './synth/modal';
import { fromDb, mixInto, normalize } from './synth/measure';
import { whiteNoise } from './synth/noise';
import { mulberry32, signed } from './synth/prng';
import { saturate } from './synth/saturate';
import { swell, sweptNoise } from './synth/sweep';
import { hzOf } from './synth/tones';

// ADR 014: every sound is a recipe of layers rendered from code (doc 04 sections 1, 2, and 4). The table there is the
// specification; the numbers here are the starting values, measured and tuned on the Sound board (#__ui).

export type CueId =
  | 'ui-hover'
  | 'ui-click'
  | 'hyoshigi-double'
  | 'move-lock'
  | 'opponent-ready'
  | 'card-flip'
  | 'taiko-riser'
  | 'charge-whoosh'
  | 'impact-core'
  | 'slash-shing'
  | 'smash-clang'
  | 'seal-wrap'
  | 'clash-deflect'
  | 'win-stinger'
  | 'lose-stinger'
  | 'draw-stinger'
  | 'coin-chime'
  | 'rematch-rin'
  | 'rematch-closed';

// The slot for a curated recording later (doc 04 section 2). A file is imported with Vite's ?url, so a missing file
// fails the build instead of turning into a 404 in the player's console. No cue uses it yet.
export type SoundSource = { kind: 'dsp'; render: (sampleRate: number, seed: number) => Float32Array } | { kind: 'file'; url: string };

type Render = (sampleRate: number, next: () => number) => Float32Array;

export interface Layer {
  name: string;
  // Placed from `atMs` into the cue.
  atMs: number;
  render: Render;
  gainDb?: number;
  // -1 (left) .. 1 (right). A cue with any panned layer is rendered in stereo.
  pan?: number;
}

export interface CueRecipe {
  id: CueId;
  // The game event from doc 04 section 4, shown on the Sound board.
  event: string;
  durationMs: number;
  // Gain of the cue before the Effects fader (doc 04 section 4 "Level").
  levelDb: number;
  // Send to the shared room, in dB; absent means dry (the UI sounds).
  roomDb?: number;
  layers: readonly Layer[];
  // One baked variant per seed; play() takes them in turn (round-robin).
  seeds: readonly number[];
  // Variants chosen by name instead of in turn (the material of a draw, the softer seal charge). Each replaces the
  // layers and is baked once.
  named?: Readonly<Record<string, readonly Layer[]>>;
  // Random detune per play, in cents (0 for anything that must stay on the scale).
  detuneCents: number;
  // Random gain per play, +/- dB.
  gainJitterDb: number;
  // Ducking of the music while it plays.
  duck?: { db: number; ms: number };
}

// Every cue is normalised to this peak, with headroom under the -3 dBFS target (doc 04 section 7).
export const CUE_PEAK_DB = -4;

// ---- Building blocks ----

// A wood tap: a hollow body and a brighter grain partial (mokugyo-like UI clicks).
function woodTap(sampleRate: number, next: () => number, { bodyHz, grainHz, tauMs }: { bodyHz: number; grainHz: number; tauMs: number }) {
  // Tiny per-variant pitch differences (a few cents), so the round-robin variants are not identical.
  const wobble = 1 + signed(next) * 0.004;
  const body = modal(
    [
      { hz: bodyHz * wobble, amp: 1, tauMs },
      { hz: grainHz * wobble, amp: 0.45, tauMs: tauMs * 0.55 },
      { hz: grainHz * 2.31 * wobble, amp: 0.12, tauMs: tauMs * 0.3 },
    ],
    tauMs * 5,
    sampleRate,
    next() * Math.PI,
  );
  return attackDecay(body, sampleRate, 0.6, tauMs * 2);
}

// A short band of noise: the moment of contact.
function contact(sampleRate: number, next: () => number, { ms, hz, q }: { ms: number; hz: number; q: number }) {
  const noise = whiteNoise(samplesOf(ms * 4, sampleRate), next);
  biquad(noise, sampleRate, 'bandpass', hz, q);
  return attackDecay(noise, sampleRate, 0.3, ms);
}

// Hyoshigi: two blocks of hard wood struck together, as at the start of a kabuki scene.
function clack(sampleRate: number, next: () => number, bright: number) {
  const out = new Float32Array(samplesOf(200, sampleRate));
  const noise = contact(sampleRate, next, { ms: 4, hz: 1800 * bright, q: 6 });
  const body = modal(
    [
      { hz: 1100 * bright, amp: 1, tauMs: 26 },
      { hz: 2540 * bright, amp: 0.38, tauMs: 14 },
      { hz: 3920 * bright, amp: 0.14, tauMs: 8 },
    ],
    200,
    sampleRate,
    next() * Math.PI,
  );
  attackDecay(body, sampleRate, 0.4, 24);
  mixInto(out, noise, 0, 1.4);
  mixInto(out, body, 0, 0.9);
  return out;
}

// Struck metal: inharmonic partials that each fade at their own rate, louder low ones ringing longest.
function metal(sampleRate: number, next: () => number, hz: readonly number[], tauMs: number, durationMs: number) {
  const wobble = 1 + signed(next) * 0.003;
  const partials: Partial[] = hz.map((f, i) => ({ hz: f * wobble, amp: 1 / (1 + i * 0.6), tauMs: tauMs / (1 + i * 0.35) }));
  return attackDecay(modal(partials, durationMs, sampleRate, next() * Math.PI), sampleRate, 0.3, durationMs);
}

// One koto note: a pluck, faded out at its own end.
function koto(sampleRate: number, next: () => number, note: string, ms: number, brightness = 0.6, decay = 0.996) {
  return fadeOut(karplus(hzOf(note), ms, sampleRate, next, { brightness, decay }), sampleRate, 30);
}

// Several koto notes in one layer: [note, start ms, length ms, gain].
function phrase(sampleRate: number, next: () => number, notes: readonly (readonly [string, number, number, number?])[], brightness = 0.6, totalMs = 1200) {
  const out = new Float32Array(samplesOf(totalMs, sampleRate));
  for (const [note, at, ms, gain = 1] of notes) mixInto(out, koto(sampleRate, next, note, ms, brightness), Math.round((at / 1000) * sampleRate), gain);
  return out;
}

// The motif, its rhythm squeezed into `totalMs`, optionally with other notes (the loss stinger keeps the rhythm only).
function motifNotes(totalMs: number, notes: readonly string[] = MOTIF.map((m) => m.note)): [string, number, number][] {
  const beat = totalMs / MOTIF_BEATS;
  return MOTIF.map((m, i) => [notes[i] ?? m.note, m.at * beat, m.beats * beat + 500]);
}

// Paper: noise around 2.5-3.5 kHz chopped into short grains.
function rustle(sampleRate: number, next: () => number, { ms, hz, grainMs = [8, 15] as [number, number] }: { ms: number; hz: number; grainMs?: [number, number] }) {
  const out = whiteNoise(samplesOf(ms, sampleRate), next);
  biquad(out, sampleRate, 'bandpass', hz, 1.4);
  let i = 0;
  while (i < out.length) {
    const grain = samplesOf(grainMs[0] + next() * (grainMs[1] - grainMs[0]), sampleRate);
    const level = 0.3 + next() * 0.7;
    for (let k = 0; k < grain && i < out.length; k++, i++) out[i] = (out[i] ?? 0) * level * Math.sin((Math.PI * k) / grain);
  }
  return out;
}

// A bell (rin): partials with the measured ratios of a struck bowl.
function rin(sampleRate: number, next: () => number, baseHz: number, tauMs: number, durationMs: number) {
  const ratios = [1, 2.71, 5.02, 8.16];
  return attackDecay(
    modal(
      ratios.map((r, i) => ({ hz: baseHz * r, amp: [1, 0.55, 0.3, 0.12][i] ?? 0.1, tauMs: tauMs / (1 + i * 0.7) })),
      durationMs,
      sampleRate,
      next() * Math.PI,
    ),
    sampleRate,
    1,
    durationMs,
  );
}

const hits = (sampleRate: number, next: () => number, at: readonly number[], ms: number, one: Render) => {
  const out = new Float32Array(samplesOf(ms, sampleRate));
  at.forEach((t, i) => mixInto(out, one(sampleRate, next), Math.round((t / 1000) * sampleRate), 0.6 + (0.4 * i) / at.length));
  return out;
};

// Material colours for a draw: stone knocks, paper slaps, steel rings.
const MATERIAL: Record<'rock' | 'paper' | 'scissors', Render> = {
  rock: (sr, next) => {
    const knock = woodTap(sr, next, { bodyHz: 190, grainHz: 760, tauMs: 30 });
    return mixInto(knock, onePoleLowpass(contact(sr, next, { ms: 6, hz: 1400, q: 0.8 }), sr, 2500), 0, 0.8);
  },
  paper: (sr, next) => mixInto(contact(sr, next, { ms: 14, hz: 1200, q: 0.7 }), rustle(sr, next, { ms: 80, hz: 2600 }), 0, 0.5),
  scissors: (sr, next) => metal(sr, next, [880, 1660, 2490], 80, 300),
};

function deflect(material: keyof typeof MATERIAL): Layer[] {
  return [
    { name: `${material} hit, left`, atMs: 0, pan: -0.4, render: MATERIAL[material] },
    { name: `${material} hit, right`, atMs: 15, pan: 0.4, render: MATERIAL[material] },
    { name: 'push back', atMs: 40, gainDb: -8, render: (sr, next) => swell(sweptNoise(sr, next, { durationMs: 200, fromHz: 2000, toHz: 600, q: 0.9 }), sr, 0.5) },
  ];
}

// ---- The cues (doc 04 section 4, rows 1-20) ----

export const CUES: Record<CueId, CueRecipe> = {
  'ui-hover': {
    id: 'ui-hover',
    event: 'Hover on a gameplay control (mouse only, at most every 70 ms)',
    durationMs: 60,
    levelDb: -26,
    seeds: [31, 32, 33],
    detuneCents: 35,
    gainJitterDb: 1.5,
    layers: [
      { name: 'tick', atMs: 0, render: (sr, next) => contact(sr, next, { ms: 2, hz: 2200, q: 2 }) },
      { name: 'body', atMs: 0, render: (sr, next) => attackDecay(modal([{ hz: 880, amp: 1, tauMs: 12 }], 60, sr), sr, 0.5, 12) },
    ],
  },
  'ui-click': {
    id: 'ui-click',
    event: 'Click on a button',
    durationMs: 120,
    levelDb: -20,
    seeds: [11, 12, 13],
    detuneCents: 35,
    gainJitterDb: 1.5,
    layers: [
      { name: 'contact', atMs: 0, render: (sr, next) => contact(sr, next, { ms: 3, hz: 2600, q: 1.2 }) },
      { name: 'wood body', atMs: 0, render: (sr, next) => woodTap(sr, next, { bodyHz: 420, grainHz: 1200, tauMs: 18 }) },
    ],
  },
  'hyoshigi-double': {
    id: 'hyoshigi-double',
    event: 'Match found, a round starts; softer (-16 dB) at the clash faceoff',
    durationMs: 300,
    levelDb: -12,
    roomDb: -20,
    seeds: [21, 22],
    detuneCents: 20,
    gainJitterDb: 1,
    duck: { db: -4, ms: 300 },
    layers: [
      { name: 'first clack', atMs: 0, render: (sr, next) => clack(sr, next, 1) },
      { name: 'second clack', atMs: 140, render: (sr, next) => clack(sr, next, 1.06) },
    ],
  },
  'move-lock': {
    id: 'move-lock',
    event: 'Your move is locked in',
    durationMs: 150,
    levelDb: -16,
    seeds: [41, 42],
    detuneCents: 30,
    gainJitterDb: 1,
    layers: [
      { name: 'low wood', atMs: 0, render: (sr, next) => woodTap(sr, next, { bodyHz: 300, grainHz: 900, tauMs: 22 }) },
      { name: 'metal latch', atMs: 12, gainDb: -8, render: (sr, next) => metal(sr, next, [2400, 3900], 20, 120) },
    ],
  },
  'opponent-ready': {
    id: 'opponent-ready',
    event: 'The opponent has chosen',
    durationMs: 90,
    levelDb: -20,
    seeds: [51, 52],
    detuneCents: 25,
    gainJitterDb: 1,
    layers: [
      { name: 'rim (ka)', atMs: 0, render: (sr, next) => contact(sr, next, { ms: 8, hz: 3000, q: 2 }) },
      { name: 'body', atMs: 0, render: (sr, next) => attackDecay(modal([{ hz: 600, amp: 1, tauMs: 16 }], 90, sr, next()), sr, 0.4, 16) },
    ],
  },
  'card-flip': {
    id: 'card-flip',
    event: 'Clash reveal: each card turns over',
    durationMs: 80,
    levelDb: -18,
    seeds: [61, 62, 63],
    detuneCents: 30,
    gainJitterDb: 1.5,
    layers: [
      { name: 'swish', atMs: 0, render: (sr, next) => attackDecay(rustle(sr, next, { ms: 80, hz: 3500, grainMs: [3, 6] }), sr, 5, 22) },
      { name: 'snap', atMs: 52, gainDb: -6, render: (sr, next) => contact(sr, next, { ms: 2, hz: 5000, q: 1.5 }) },
    ],
  },
  'taiko-riser': {
    id: 'taiko-riser',
    event: 'Tension before the result (reveal, stops at 600 ms so the pause is silent)',
    durationMs: 320,
    levelDb: -14,
    roomDb: -16,
    seeds: [71],
    detuneCents: 0,
    gainJitterDb: 0,
    layers: [
      // Gaps 80, 65, 55, 45, 40, 35 ms: the hits close in.
      { name: 'six hits closing in', atMs: 0, render: (sr, next) => hits(sr, next, [0, 80, 145, 200, 245, 285], 320, (s, n) => mixInto(ka(s, n), don(s, n, 1.3), 0, 0.5)) },
      { name: 'rising noise', atMs: 0, gainDb: -10, render: (sr, next) => swell(sweptNoise(sr, next, { durationMs: 320, fromHz: 400, toHz: 2500, kind: 'lowpass', q: 0.8 }), sr, 2) },
    ],
  },
  'charge-whoosh': {
    id: 'charge-whoosh',
    event: 'Clash charge (the "seal" variant is softer, for a paper win)',
    durationMs: 240,
    levelDb: -16,
    seeds: [81, 82],
    detuneCents: 20,
    gainJitterDb: 1,
    layers: [
      { name: 'air', atMs: 0, render: (sr, next) => swell(sweptNoise(sr, next, { durationMs: 240, fromHz: 600, toHz: 3000, q: 1.2 }), sr, 1.6) },
      { name: 'low push', atMs: 0, gainDb: -6, render: (sr, next) => swell(sweptNoise(sr, next, { durationMs: 240, fromHz: 200, toHz: 800, kind: 'lowpass', q: 0.7 }), sr, 1.2) },
    ],
    named: {
      seal: [
        { name: 'soft air', atMs: 0, render: (sr, next) => swell(onePoleLowpass(sweptNoise(sr, next, { durationMs: 240, fromHz: 400, toHz: 1500, q: 0.9 }), sr, 1500), sr, 1.4) },
        { name: 'paper lift', atMs: 60, gainDb: -10, render: (sr, next) => swell(rustle(sr, next, { ms: 180, hz: 2500 }), sr, 1) },
      ],
    },
  },
  'impact-core': {
    id: 'impact-core',
    event: 'Clash impact (the hit-stop)',
    durationMs: 300,
    levelDb: -8,
    roomDb: -12,
    seeds: [91, 92],
    detuneCents: 15,
    gainJitterDb: 1,
    layers: [
      { name: 'sub thump', atMs: 0, render: (sr, next) => saturate(drum(sr, next, { startHz: 110, endHz: 45, sweepMs: 60, tauMs: 90, durationMs: 300, skinHz: 300, skinMs: 6, skin: 0.2 }), 1.5) },
      { name: 'crack', atMs: 0, gainDb: -4, render: (sr, next) => onePoleLowpass(attackDecay(whiteNoise(samplesOf(80, sr), next), sr, 0.2, 14), sr, 1200) },
    ],
  },
  'slash-shing': {
    id: 'slash-shing',
    event: 'Scissors cut paper',
    durationMs: 500,
    levelDb: -10,
    roomDb: -16,
    seeds: [101, 102],
    detuneCents: 20,
    gainJitterDb: 1,
    layers: [
      { name: 'blade sweep', atMs: 0, render: (sr, next) => attackDecay(sweptNoise(sr, next, { durationMs: 140, fromHz: 9000, toHz: 2500, q: 2 }), sr, 2, 60) },
      { name: 'steel ring', atMs: 10, gainDb: -6, render: (sr, next) => metal(sr, next, [1900, 3400, 5100], 110, 480) },
      { name: 'paper tear', atMs: 40, gainDb: -4, render: (sr, next) => rustle(sr, next, { ms: 200, hz: 2500 }) },
    ],
  },
  'smash-clang': {
    id: 'smash-clang',
    event: 'Rock smashes scissors',
    durationMs: 700,
    levelDb: -8,
    roomDb: -12,
    seeds: [111, 112],
    detuneCents: 15,
    gainJitterDb: 1,
    layers: [
      { name: 'taiko don', atMs: 0, render: (sr, next) => drum(sr, next, { startHz: 70, endHz: 52, sweepMs: 80, tauMs: 150, durationMs: 650, skinHz: 700, skinMs: 10, skin: 0.4 }) },
      { name: 'metal clang', atMs: 5, gainDb: -4, render: (sr, next) => metal(sr, next, [520, 1280, 2130, 3010], 160, 600) },
      {
        name: 'debris',
        atMs: 60,
        gainDb: -8,
        render: (sr, next) => {
          const out = new Float32Array(samplesOf(320, sr));
          for (let i = 0; i < 6; i++) mixInto(out, contact(sr, next, { ms: 5, hz: 2000 + next() * 4000, q: 3 }), Math.round(next() * 0.3 * sr), 0.5 + next() * 0.5);
          return out;
        },
      },
    ],
  },
  'seal-wrap': {
    id: 'seal-wrap',
    event: 'Paper seals rock',
    durationMs: 800,
    levelDb: -12,
    roomDb: -14,
    seeds: [121, 122],
    detuneCents: 10,
    gainJitterDb: 1,
    layers: [
      { name: 'wrapping air', atMs: 0, render: (sr, next) => swell(sweptNoise(sr, next, { durationMs: 300, fromHz: 300, toHz: 1500, q: 1 }), sr, 0.8, 60) },
      { name: 'paper', atMs: 100, gainDb: -4, render: (sr, next) => rustle(sr, next, { ms: 200, hz: 2500 }) },
      // At 340 ms after the effect starts, when ROCK_SEALED appears (doc 03 section 6.3).
      { name: 'seal tap', atMs: 340, render: (sr, next) => onePoleLowpass(woodTap(sr, next, { bodyHz: 160, grainHz: 480, tauMs: 40 }), sr, 800) },
      { name: 'faint rin', atMs: 340, gainDb: -18, render: (sr, next) => rin(sr, next, hzOf('A5'), 300, 440) },
    ],
  },
  'clash-deflect': {
    id: 'clash-deflect',
    event: 'Draw: both blows land and bounce back (variant per material)',
    durationMs: 450,
    levelDb: -10,
    roomDb: -14,
    seeds: [131],
    detuneCents: 15,
    gainJitterDb: 1,
    layers: deflect('scissors'),
    named: { rock: deflect('rock'), paper: deflect('paper'), scissors: deflect('scissors') },
  },
  'win-stinger': {
    id: 'win-stinger',
    event: 'Verdict: you win',
    durationMs: 1200,
    levelDb: -10,
    roomDb: -12,
    seeds: [141],
    detuneCents: 0,
    gainJitterDb: 0,
    duck: { db: -12, ms: 1200 },
    layers: [
      // The motif squeezed into 0.9 s, then D5 rings.
      { name: 'koto motif + D5', atMs: 0, render: (sr, next) => phrase(sr, next, [...motifNotes(900), ['D5', 900, 300, 1.1]], 0.65, 1200) },
      { name: 'taiko don', atMs: 900, gainDb: -6, render: (sr, next) => don(sr, next) },
      {
        name: 'soft shaker',
        atMs: 0,
        gainDb: -20,
        render: (sr, next) => {
          const out = new Float32Array(samplesOf(900, sr));
          for (let i = 0; i < 8; i++) mixInto(out, biquad(attackDecay(whiteNoise(samplesOf(60, sr), next), sr, 4, 14), sr, 'highpass', 6000, 0.7), Math.round(i * 0.1125 * sr), i % 2 ? 0.6 : 1);
          return out;
        },
      },
    ],
  },
  'lose-stinger': {
    id: 'lose-stinger',
    event: 'Verdict: you lose (gentle, never mocking)',
    durationMs: 1200,
    levelDb: -12,
    roomDb: -12,
    seeds: [151],
    detuneCents: 0,
    gainJitterDb: 0,
    duck: { db: -12, ms: 1200 },
    layers: [
      // The in scale, falling: A4, G4, Eb4, D4, softer plucks.
      { name: 'koto falling (in scale)', atMs: 0, render: (sr, next) => phrase(sr, next, [['A4', 0, 700], ['G4', 220, 700], ['Eb4', 440, 700], ['D4', 660, 540]], 0.4, 1200) },
      { name: 'muffled don', atMs: 880, gainDb: -8, render: (sr, next) => onePoleLowpass(don(sr, next, 0.9), sr, 500) },
    ],
  },
  'draw-stinger': {
    id: 'draw-stinger',
    event: 'Verdict: draw',
    durationMs: 900,
    levelDb: -12,
    roomDb: -12,
    seeds: [161],
    detuneCents: 0,
    gainJitterDb: 0,
    duck: { db: -12, ms: 900 },
    layers: [
      // An open fifth left ringing: neither side won.
      { name: 'koto D4 + A4', atMs: 0, render: (sr, next) => phrase(sr, next, [['D4', 0, 900], ['A4', 0, 900, 0.8]], 0.55, 900) },
      { name: 'one clack', atMs: 0, gainDb: -6, render: (sr, next) => clack(sr, next, 1) },
    ],
  },
  'coin-chime': {
    id: 'coin-chime',
    event: 'Reward received',
    durationMs: 500,
    levelDb: -16,
    roomDb: -18,
    seeds: [171, 172],
    detuneCents: 20,
    gainJitterDb: 1,
    layers: [
      { name: 'bell D6', atMs: 0, render: (sr, next) => attackDecay(modal([{ hz: hzOf('D6'), amp: 1, tauMs: 130 }, { hz: hzOf('D6') * 2.76, amp: 0.2, tauMs: 50 }], 500, sr, next()), sr, 0.5, 500) },
      { name: 'bell A6', atMs: 60, gainDb: -3, render: (sr, next) => attackDecay(modal([{ hz: hzOf('A6'), amp: 1, tauMs: 120 }, { hz: hzOf('A6') * 2.76, amp: 0.2, tauMs: 40 }], 440, sr, next()), sr, 0.5, 440) },
    ],
  },
  'rematch-rin': {
    id: 'rematch-rin',
    event: 'A rematch offer arrives (heard from a background tab too)',
    durationMs: 1800,
    levelDb: -12,
    roomDb: -10,
    seeds: [181],
    detuneCents: 0,
    gainJitterDb: 0,
    duck: { db: -6, ms: 400 },
    layers: [
      { name: 'rin bell (A5)', atMs: 0, render: (sr, next) => rin(sr, next, hzOf('A5'), 520, 1800) },
      // The motif's first two notes, very soft, under the bell.
      { name: 'koto D4, E4', atMs: 120, gainDb: -12, render: (sr, next) => phrase(sr, next, [['D4', 0, 700], ['E4', 260, 700]], 0.5, 1100) },
    ],
  },
  'rematch-closed': {
    id: 'rematch-closed',
    event: 'Rematch declined, expired, or the opponent left (informative, not a penalty)',
    durationMs: 900,
    levelDb: -20,
    roomDb: -14,
    seeds: [191],
    detuneCents: 0,
    gainJitterDb: 0,
    layers: [
      { name: 'low bell D3', atMs: 0, render: (sr, next) => attackDecay(modal([{ hz: hzOf('D3'), amp: 1, tauMs: 260 }, { hz: hzOf('D3') * 2.02, amp: 0.4, tauMs: 160 }, { hz: hzOf('D3') * 2.76, amp: 0.2, tauMs: 90 }], 900, sr, next()), sr, 2, 900) },
      { name: 'soft wood', atMs: 0, gainDb: -10, render: (sr, next) => onePoleLowpass(woodTap(sr, next, { bodyHz: 220, grainHz: 660, tauMs: 25 }), sr, 1200) },
    ],
  },
};

export const CUE_IDS = Object.keys(CUES) as CueId[];

// Every layer set of a cue: the round-robin layers and each named variant.
export const layerSets = (recipe: CueRecipe): (readonly Layer[])[] => [recipe.layers, ...Object.values(recipe.named ?? {})];

// A pure function of (recipe, sample rate, seed, variant): the same in every browser and in Vitest. Returns one
// channel, or two when a layer is panned.
export function renderCue(recipe: CueRecipe, sampleRate: number, seed: number, variant?: string): Float32Array[] {
  const layers = (variant ? recipe.named?.[variant] : undefined) ?? recipe.layers;
  const stereo = layers.some((l) => l.pan !== undefined);
  const length = samplesOf(recipe.durationMs, sampleRate);
  const out = stereo ? [new Float32Array(length), new Float32Array(length)] : [new Float32Array(length)];
  layers.forEach((layer, i) => {
    // Each layer draws from its own stream, so adding a layer does not change the others.
    const next = mulberry32(seed * 31 + i);
    const signal = layer.render(sampleRate, next);
    const offset = Math.round((layer.atMs / 1000) * sampleRate);
    const gain = fromDb(layer.gainDb ?? 0);
    if (!stereo) {
      mixInto(out[0] as Float32Array, signal, offset, gain);
      return;
    }
    // Equal-power pan.
    const angle = (((layer.pan ?? 0) + 1) * Math.PI) / 4;
    mixInto(out[0] as Float32Array, signal, offset, gain * Math.cos(angle));
    mixInto(out[1] as Float32Array, signal, offset, gain * Math.sin(angle));
  });
  for (const channel of out) {
    biquad(channel, sampleRate, 'highpass', 40, 0.7);
    fadeOut(channel, sampleRate, 10);
  }
  // One gain for both channels, so the pan survives normalising.
  const joined = new Float32Array(length * out.length);
  out.forEach((c, i) => joined.set(c, i * length));
  normalize(joined, CUE_PEAK_DB);
  return out.map((_, i) => joined.slice(i * length, (i + 1) * length));
}
