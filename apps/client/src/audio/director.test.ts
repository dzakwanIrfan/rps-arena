import { describe, expect, it } from 'vitest';
import { DEFAULT_DURATIONS, REDUCED_DURATIONS } from '../lib/motion';
import { clashScript, type ClashBeat, type ClashKind, type ClashWinner } from '../match/clashScript';
import type { ClashCue } from '../match/clashSequencer';
import type { PlayOptions } from './audioManager';
import type { CueId } from './cues';
import { createDirector, type ClashView, type MatchView } from './director';

// A tiny observable value, standing in for each store.
function store<T>(value: T) {
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: Partial<T> | T) {
      value = typeof value === 'object' && value !== null && typeof next === 'object' && next !== null ? { ...value, ...next } : (next as T);
      for (const l of listeners) l();
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

class FakeDoc {
  listeners = new Map<string, (e: Event) => void>();
  addEventListener(type: string, fn: (e: Event) => void) {
    this.listeners.set(type, fn);
  }
  removeEventListener(type: string) {
    this.listeners.delete(type);
  }
  fire(type: string, target: unknown, extra: Record<string, unknown> = {}) {
    this.listeners.get(type)?.({ type, target, ...extra } as unknown as Event);
  }
}

// An element with closest() over a fixed ancestry: [itself, parent, ...] as selectors it matches.
function el(matches: string[][]) {
  const chain = matches.map((m) => ({
    m,
    closest(sel: string): unknown {
      const i = chain.indexOf(this as never);
      for (const node of chain.slice(i)) if (sel.split(',').some((s) => node.m.includes(s.trim()))) return node;
      return null;
    },
    contains: (other: unknown) => other === chain[0],
  }));
  return chain[0];
}

const IDLE_MATCH: MatchView = { phase: 'idle', key: null, myMove: null, opponentMoved: false, rematch: 'none' };

function setup({ signedIn = true, musicReady = true } = {}) {
  const played: { id: CueId; options?: PlayOptions }[] = [];
  const ducks: [number, number][] = [];
  const layers: [string, boolean][] = [];
  const music = { starts: 0, stops: 0 };
  const audioStore = store({ ready: musicReady });
  const timers: (() => void)[] = [];
  const match = store<MatchView>(IDLE_MATCH);
  const clashStage = store<ClashView>({ beat: null, displayed: null, blocked: false });
  let cue: ClashCue | null = null;
  const reward = store<{ matchKey: string; status: string } | null>(null);
  const auth = store({ signedIn });
  const doc = new FakeDoc();
  let now = 0;
  const stop = createDirector({
    audio: {
      play: (id, options) => {
        played.push({ id, options });
        return true;
      },
      duck: (db, ms) => void ducks.push([db, ms]),
      startMusic: () => {
        music.starts++;
        return true;
      },
      setLayer: (layer, on) => void layers.push([layer, on]),
      stopMusic: () => void music.stops++,
      musicReady: () => audioStore.get().ready,
      subscribe: audioStore.subscribe,
    },
    match,
    clash: { stage: clashStage.get, cue: () => cue, subscribe: clashStage.subscribe },
    reward: { get: reward.get, subscribe: reward.subscribe },
    signedIn: { get: () => auth.get().signedIn, subscribe: auth.subscribe },
    doc,
    now: () => now,
    setTimer: (task) => timers.push(task),
  });
  const ids = () => played.map((p) => p.id);
  // Plays a whole clash through the stage the way the sequencer announces it: only beats longer than 0 ms show.
  const clash = (kind: ClashKind, winner: ClashWinner, { reduced = false, skipAt, material = null }: { reduced?: boolean; skipAt?: string; material?: ClashCue['material'] } = {}) => {
    const script = clashScript({ kind, winner, durations: reduced ? REDUCED_DURATIONS : DEFAULT_DURATIONS });
    cue = { key: 's#1', kind, winner, material, script, skipped: false };
    for (const beat of script.beats) {
      if (beat.ms === 0) continue;
      clashStage.set({ beat: beat as ClashBeat, displayed: beat.kind, blocked: beat.blocking ?? false });
      if (beat.kind === skipAt) break;
    }
    clashStage.set({ beat: null, displayed: 'done', blocked: false });
  };
  return {
    played,
    ids,
    ducks,
    layers,
    music,
    timers,
    match,
    clashStage,
    reward,
    auth,
    audioStore,
    doc,
    stop,
    clash,
    setCue: (c: ClashCue | null) => (cue = c),
    tick: (ms: number) => (now += ms),
    clear: () => played.splice(0),
  };
}

describe('director: the match (doc 04 section 4 rows 3-5)', () => {
  it('opens each round with the hyoshigi and brings the duel layer in, then out at the result', () => {
    const t = setup();
    t.match.set({ phase: 'in_session', key: 's#1' });
    expect(t.ids()).toEqual(['hyoshigi-double']);
    expect(t.layers).toEqual([['duel', true]]);
    t.match.set({ phase: 'resolved' });
    expect(t.layers).toEqual([
      ['duel', true],
      ['duel', false],
    ]);
    // Play Again: round 2 of the same session is a new round.
    t.match.set({ phase: 'in_session', key: 's#2' });
    expect(t.ids()).toEqual(['hyoshigi-double', 'hyoshigi-double']);
  });

  it('locks your move once, and hears the opponent once', () => {
    const t = setup();
    t.match.set({ phase: 'in_session', key: 's#1' });
    t.clear();
    t.match.set({ myMove: 'rock' });
    t.match.set({ myMove: 'rock' });
    t.match.set({ opponentMoved: true });
    t.match.set({ opponentMoved: true });
    expect(t.ids()).toEqual(['move-lock', 'opponent-ready']);
  });

  it('does not replay a round the page was already in when it loaded', () => {
    const t = setup();
    expect(t.ids()).toEqual([]);
  });
});

describe('director: the clash (rows 6-17)', () => {
  it('plays each beat when it shows, in order, with the soft faceoff and the clash duck', () => {
    const t = setup();
    t.clash('smash', 'you');
    expect(t.ids()).toEqual(['hyoshigi-double', 'card-flip', 'taiko-riser', 'charge-whoosh', 'impact-core', 'smash-clang', 'win-stinger']);
    expect(t.played[0]?.options).toEqual({ levelDb: -16 });
    // From the reveal (280 ms) to 600 ms into the verdict (1860 + 600).
    expect(t.ducks).toEqual([[-9, 2180]]);
    // The second card turns a stagger later.
    t.timers.forEach((f) => f());
    expect(t.ids().filter((id) => id === 'card-flip')).toHaveLength(2);
  });

  it('uses the soft seal charge for a paper win and the material of a draw', () => {
    const seal = setup();
    seal.clash('seal', 'them');
    expect(seal.played.find((p) => p.id === 'charge-whoosh')?.options).toEqual({ variant: 'seal' });
    expect(seal.ids()).toContain('seal-wrap');
    expect(seal.ids().at(-1)).toBe('lose-stinger');
    const draw = setup();
    draw.clash('recoil', 'none', { material: 'paper' });
    expect(draw.played.find((p) => p.id === 'clash-deflect')?.options).toEqual({ variant: 'paper' });
    expect(draw.ids().at(-1)).toBe('draw-stinger');
  });

  it('with reduced motion plays only the blow and the verdict, catching up the zero-length beats', () => {
    const t = setup();
    t.clash('slash', 'you', { reduced: true });
    expect(t.ids()).toEqual(['impact-core', 'win-stinger']);
  });

  it('Skip drops what has not played yet and plays the stinger once', () => {
    const t = setup();
    t.clash('slash', 'you', { skipAt: 'charge' });
    expect(t.ids()).toEqual(['hyoshigi-double', 'card-flip', 'taiko-riser', 'charge-whoosh', 'win-stinger']);
  });

  it('a clash nobody watched (hidden Arena, background tab) only gets its stinger', () => {
    const t = setup();
    t.setCue({ key: 's#1', kind: 'smash', winner: 'them', material: null, script: null, skipped: true });
    t.clashStage.set({ beat: null, displayed: 'done', blocked: false });
    t.clashStage.set({ beat: null, displayed: 'done', blocked: false });
    expect(t.ids()).toEqual(['lose-stinger']);
  });
});

describe('director: reward and rematch (rows 18-20)', () => {
  it('chimes once per received reward', () => {
    const t = setup();
    t.reward.set({ matchKey: 's#1', status: 'pending' });
    t.reward.set({ matchKey: 's#1', status: 'received' });
    t.reward.set({ matchKey: 's#1', status: 'received' });
    t.reward.set({ matchKey: 's#2', status: 'received' });
    expect(t.ids()).toEqual(['coin-chime', 'coin-chime']);
  });

  it('rings the rematch offer only once the clash has stopped blocking', () => {
    const t = setup();
    t.match.set({ phase: 'resolved', key: 's#1' });
    t.clashStage.set({ beat: null, displayed: 'effect', blocked: true });
    t.match.set({ rematch: 'incoming' });
    expect(t.ids()).not.toContain('rematch-rin');
    t.clashStage.set({ beat: null, displayed: 'done', blocked: false });
    expect(t.ids().filter((id) => id === 'rematch-rin')).toHaveLength(1);
  });

  it('a gentle bell when the rematch closes: declined, expired, or the opponent left', () => {
    const t = setup();
    for (const kind of ['declined', 'idle', 'expired', 'idle', 'left'] as const) t.match.set({ rematch: kind });
    expect(t.ids()).toEqual(['rematch-closed', 'rematch-closed', 'rematch-closed']);
  });
});

describe('director: music', () => {
  it('starts once after sign-in when baked, never on the title screen, and stops at sign-out', () => {
    const t = setup({ signedIn: false, musicReady: false });
    expect(t.music.starts).toBe(0);
    t.audioStore.set({ ready: true });
    expect(t.music.starts).toBe(0);
    t.auth.set({ signedIn: true });
    t.audioStore.set({ ready: true });
    t.auth.set({ signedIn: true });
    expect(t.music.starts).toBe(1);
    t.auth.set({ signedIn: false });
    expect(t.music.stops).toBe(1);
  });
});

describe('director: clicks and hovers (rows 1-2)', () => {
  it('clicks a button, but not one marked data-sfx="none"', () => {
    const t = setup();
    t.doc.fire('click', el([['.px-btn']]));
    t.doc.fire('click', el([['.px-btn'], ['[data-sfx="none"]']]));
    t.doc.fire('click', el([['p']]));
    expect(t.ids()).toEqual(['ui-click']);
  });

  it('hovers gameplay controls with a mouse only, at most every 70 ms', () => {
    const t = setup();
    const button = el([['[data-sfx="hover"]']]);
    t.doc.fire('pointerover', button, { pointerType: 'touch' });
    t.doc.fire('pointerover', button, { pointerType: 'mouse' });
    t.tick(30);
    t.doc.fire('pointerover', button, { pointerType: 'mouse' });
    t.tick(50);
    t.doc.fire('pointerover', button, { pointerType: 'mouse' });
    expect(t.ids()).toEqual(['ui-hover', 'ui-hover']);
  });

  it('stops listening when removed', () => {
    const t = setup();
    t.stop();
    expect(t.doc.listeners.size).toBe(0);
  });
});
