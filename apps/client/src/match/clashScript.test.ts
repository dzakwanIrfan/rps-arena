import type { MatchResult } from '@rps-arena/shared/types';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DURATIONS, INSTANT_DURATIONS, REDUCED_DURATIONS } from '../lib/motion';
import { CLASH_BEATS, clashKind, clashScript, clashWinner } from './clashScript';

describe('clashKind', () => {
  it('names what the winning move does, whichever side played it', () => {
    expect([clashKind('scissors', 'paper'), clashKind('paper', 'scissors')]).toEqual(['slash', 'slash']);
    expect([clashKind('rock', 'scissors'), clashKind('scissors', 'rock')]).toEqual(['smash', 'smash']);
    expect([clashKind('paper', 'rock'), clashKind('rock', 'paper')]).toEqual(['seal', 'seal']);
    expect(['rock', 'paper', 'scissors'].map((m) => clashKind(m as 'rock', m as 'rock'))).toEqual(['recoil', 'recoil', 'recoil']);
  });
});

describe('clashWinner', () => {
  const result = (winnerUserId: string | null): MatchResult => ({ sessionId: 's', round: 1, moves: {}, winnerUserId, resolvedAt: '' });
  it('says who attacks from this screen', () => {
    expect(clashWinner(result('me'), 'me')).toBe('you');
    expect(clashWinner(result('them'), 'me')).toBe('them');
    expect(clashWinner(result(null), 'me')).toBe('none');
  });
});

describe('clashScript (docs/rematch-clash-audio/03 §5)', () => {
  it('plays the documented timeline in normal motion: controls back at 2180 ms, done at 2420 ms', () => {
    const script = clashScript({ kind: 'smash', winner: 'you', durations: DEFAULT_DURATIONS });
    expect(script.beats.map((b) => [b.kind, b.atMs, b.ms])).toEqual([
      ['faceoff', 0, 280],
      ['reveal', 280, 320],
      ['ma', 600, 120],
      ['charge', 720, 240],
      ['impact', 960, 100],
      ['effect', 1060, 560],
      ['settle', 1620, 240],
      ['verdict', 1860, 320],
      ['reward', 2180, 240],
    ]);
    expect(script.controlsAtMs).toBe(2180);
    expect(script.totalMs).toBe(2420);
  });

  it('keeps the same budget for a draw, with a longer hit-stop', () => {
    const script = clashScript({ kind: 'recoil', winner: 'none', durations: DEFAULT_DURATIONS });
    expect(script.beats.find((b) => b.kind === 'impact')?.ms).toBe(120);
    expect(script.totalMs).toBe(2420);
  });

  it('keeps the beat order in every mode; reduced only holds 300 ms, instant is 0', () => {
    for (const durations of [DEFAULT_DURATIONS, REDUCED_DURATIONS, INSTANT_DURATIONS]) {
      expect(clashScript({ kind: 'seal', winner: 'them', durations }).beats.map((b) => b.kind)).toEqual([...CLASH_BEATS]);
    }
    expect(clashScript({ kind: 'seal', winner: 'them', durations: REDUCED_DURATIONS }).totalMs).toBe(300);
    expect(clashScript({ kind: 'recoil', winner: 'none', durations: INSTANT_DURATIONS }).totalMs).toBe(0);
  });

  it('blocks the controls until the reward beat', () => {
    const beats = clashScript({ kind: 'slash', winner: 'you', durations: DEFAULT_DURATIONS }).beats;
    expect(beats.filter((b) => !b.blocking).map((b) => b.kind)).toEqual(['reward']);
  });

  it('lists the cues of each beat, and only the blow and the verdict without motion', () => {
    const cues = (durations = DEFAULT_DURATIONS, winner: 'you' | 'them' | 'none' = 'you') =>
      clashScript({ kind: 'slash', winner, durations }).cues.map((c) => `${c.cue}@${c.atMs}`);
    expect(cues()).toEqual(['hyoshigi-double@0', 'card-flip@280', 'taiko-riser@280', 'charge-whoosh@720', 'impact-core@960', 'slash-shing@1060', 'win-stinger@1860']);
    expect(cues(REDUCED_DURATIONS, 'them')).toEqual(['impact-core@0', 'lose-stinger@300']);
  });
});

describe('clashParticles', () => {
  it('gives the same burst for the same round and another for another round', async () => {
    const { clashParticles, seedFrom } = await import('./clashScript');
    const a = clashParticles('smash', 'scissors', seedFrom('5c1e#1'));
    expect(clashParticles('smash', 'scissors', seedFrom('5c1e#1'))).toEqual(a);
    expect(clashParticles('smash', 'scissors', seedFrom('5c1e#2'))).not.toEqual(a);
  });

  it('throws what each blow is made of, at most 10 pieces, on whole pixels', async () => {
    const { clashParticles } = await import('./clashScript');
    const pieces = (kind: 'slash' | 'smash' | 'seal' | 'recoil', defender: 'rock' | 'paper' | 'scissors') => clashParticles(kind, defender, 7).map((p) => p.piece);
    expect(pieces('slash', 'paper')).toEqual(Array(6).fill('paper-fleck'));
    expect(pieces('smash', 'scissors').filter((p) => p === 'shard')).toHaveLength(4);
    expect(pieces('seal', 'rock')).toEqual([]);
    expect(new Set(pieces('recoil', 'rock'))).toEqual(new Set(['shard']));
    expect(new Set(pieces('recoil', 'scissors'))).toEqual(new Set(['spark-s']));
    for (const kind of ['slash', 'smash', 'seal', 'recoil'] as const) {
      const all = clashParticles(kind, 'paper', 99);
      expect(all.length).toBeLessThanOrEqual(10);
      expect(all.every((p) => Number.isInteger(p.dx) && Number.isInteger(p.dy) && p.dy <= 0)).toBe(true);
    }
  });
});
