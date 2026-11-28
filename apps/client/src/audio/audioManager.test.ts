import { describe, expect, it } from 'vitest';
import { createAudioManager, type AudioEnv } from './audioManager';
import { fromDb } from './synth/measure';
import { FakeContext, FakeTarget, type ParamLog } from './testing/fakeAudio';

type Log = ParamLog;

function setup({ startWithoutGesture = false, resumeNow = true, hasBeenActive = null as boolean | null } = {}) {
  const contexts: FakeContext[] = [];
  const target = new FakeTarget();
  const doc = new FakeTarget();
  const storage = new Map<string, string>();
  const timers: (() => void)[] = [];
  const idleQueue: (() => void)[] = [];
  let now = 1_000;
  const deps: AudioEnv = {
    createContext: () => {
      const c = new FakeContext(resumeNow);
      contexts.push(c);
      return c as unknown as AudioContext;
    },
    target,
    doc,
    storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => void storage.set(k, v) },
    now: () => now,
    random: () => 0.5,
    idle: (task) => idleQueue.push(task),
    setTimer: (task) => timers.push(task),
    canStartWithoutGesture: () => startWithoutGesture,
    hasBeenActive: () => hasBeenActive,
  };
  const manager = createAudioManager(deps);
  // Idle work (baking) runs only when a test asks for it.
  const flush = () => {
    while (idleQueue.length) idleQueue.shift()?.();
  };
  return { manager, contexts, target, doc, storage, timers, flush, tick: (ms: number) => (now += ms) };
}

const lastTarget = (log: Log) => log.filter((e) => e[0] === 'target').at(-1)?.[1];

describe('AudioManager unlock (doc 04 section 3.3)', () => {
  it('creates no AudioContext before a real activation', () => {
    const t = setup();
    expect(t.contexts).toHaveLength(0);
    expect(t.manager.snapshot().state).toBe('locked');
    t.target.fire('click', { isTrusted: false });
    t.target.fire('keydown', { key: 'Escape' });
    t.target.fire('pointerdown', { pointerType: 'touch' });
    expect(t.contexts).toHaveLength(0);
    expect(t.manager.play('ui-click')).toBe(false);
  });

  it('unlocks once from the first trusted gesture and stops listening', () => {
    const t = setup();
    t.target.fire('pointerdown', { pointerType: 'mouse' });
    t.target.fire('click');
    expect(t.contexts).toHaveLength(1);
    expect(t.manager.snapshot().state).toBe('running');
    expect(t.target.listeners.size).toBe(0);
  });

  it('trusts sticky activation when the browser reports it', () => {
    const t = setup({ hasBeenActive: true });
    t.target.fire('pointerdown', { pointerType: 'touch' });
    expect(t.contexts).toHaveLength(1);
  });

  it('starts at once when the browser already allows audio (hot reload after a click)', () => {
    const t = setup({ startWithoutGesture: true });
    expect(t.contexts).toHaveLength(1);
    expect(t.manager.snapshot().state).toBe('running');
  });

  it('plays the cue asked for by the unlocking click once the context runs', () => {
    const t = setup({ resumeNow: false });
    t.target.fire('click');
    expect(t.manager.snapshot().state).toBe('unlocking');
    expect(t.manager.play('hyoshigi-double')).toBe(false);
    t.contexts[0]?.finishResume();
    expect(t.manager.snapshot().lastCue).toBe('hyoshigi-double');
    expect(t.contexts[0]?.sources[0]?.started).toBe(true);
  });

  it('listens again when the browser suspends the context, and resumes on the next gesture', () => {
    const t = setup();
    t.target.fire('click');
    t.contexts[0]?.suspendFromOutside();
    expect(t.manager.snapshot().state).toBe('suspended');
    expect(t.target.listeners.size).toBeGreaterThan(0);
    t.target.fire('keydown', { key: 'a' });
    expect(t.manager.snapshot().state).toBe('running');
    expect(t.contexts).toHaveLength(1);
  });
});

describe('AudioManager playback', () => {
  const running = () => {
    const t = setup();
    t.target.fire('click');
    return t;
  };

  it('drops the same cue repeated within 40 ms, and takes the variants in turn', () => {
    const t = running();
    expect(t.manager.play('ui-click')).toBe(true);
    t.tick(20);
    expect(t.manager.play('ui-click')).toBe(false);
    t.tick(30);
    expect(t.manager.play('ui-click')).toBe(true);
    const [a, b] = t.contexts[0]?.sources ?? [];
    expect(a?.buffer).not.toBe(b?.buffer);
  });

  it('keeps at most 12 voices: the oldest gives way', () => {
    const t = running();
    for (let i = 0; i < 13; i++) {
      t.tick(50);
      t.manager.play('ui-click');
    }
    const sources = t.contexts[0]?.sources ?? [];
    expect(sources).toHaveLength(13);
    expect(sources[0]?.stopped).toBe(true);
    expect(sources.slice(1).every((s) => !s.stopped)).toBe(true);
  });

  it('ducks the music for a hyoshigi and lets it back after the duck time', () => {
    const t = running();
    const log = t.contexts[0]?.log ?? [];
    t.manager.play('hyoshigi-double');
    expect(lastTarget(log)).toBeCloseTo(fromDb(-4));
    t.timers.shift()?.();
    expect(lastTarget(log)).toBe(1);
  });

  it('keeps the deepest of two overlapping ducks', () => {
    const t = running();
    const log = t.contexts[0]?.log ?? [];
    t.manager.duck(-12, 600);
    t.manager.duck(-4, 300);
    expect(lastTarget(log)).toBeCloseTo(fromDb(-12));
    t.timers[1]?.();
    expect(lastTarget(log)).toBeCloseTo(fromDb(-12));
    t.timers[0]?.();
    expect(lastTarget(log)).toBe(1);
  });

  it('mutes through the master gain, keeps the context, saves the choice, and confirms an unmute with a click', () => {
    const t = running();
    t.manager.setMuted(true);
    expect(t.manager.play('ui-click')).toBe(false);
    expect(t.contexts[0]?.closed).toBe(false);
    expect(JSON.parse(t.storage.get('rps:audio') ?? '{}')).toMatchObject({ muted: true });
    t.manager.setMuted(false);
    expect(t.manager.snapshot().lastCue).toBe('ui-click');
  });

  it('fades the music out when the tab is hidden and back when it is visible', () => {
    const t = running();
    const log = t.contexts[0]?.log ?? [];
    t.doc.visibilityState = 'hidden';
    t.doc.fire('visibilitychange');
    expect(log.at(-1)).toEqual(['target', 0, 0.1]);
    t.doc.visibilityState = 'visible';
    t.doc.fire('visibilitychange');
    expect(log.at(-1)).toEqual(['target', 1, 0.2]);
  });

  it('clamps and saves the levels', () => {
    const t = running();
    t.manager.setMusic(1.4);
    t.manager.setEffects(0.3);
    expect(t.manager.snapshot()).toMatchObject({ music: 1, effects: 0.3 });
    expect(JSON.parse(t.storage.get('rps:audio') ?? '{}')).toMatchObject({ music: 1, effects: 0.3 });
  });

  it('closes the context on dispose (hot reload) and stops listening', () => {
    const t = running();
    t.manager.close();
    expect(t.contexts[0]?.closed).toBe(true);
    expect(t.manager.snapshot().state).toBe('closed');
    expect(t.doc.listeners.size).toBe(0);
    expect(t.manager.play('ui-click')).toBe(false);
  });

  it('bakes every cue, then the music bar by bar, and measures both', () => {
    const t = running();
    t.flush();
    const snap = t.manager.snapshot();
    expect(Object.keys(snap.bakeMs)).toHaveLength(19);
    expect(snap.musicBars).toBe(32);
    expect(snap.stats.music.menu?.longestSliceMs).toBeGreaterThanOrEqual(0);
  });

  it('plays a named variant and a level override, and sends room cues to the room', () => {
    const t = running();
    t.manager.play('clash-deflect', { variant: 'rock' });
    t.tick(50);
    t.manager.play('hyoshigi-double', { levelDb: -16 });
    expect(t.manager.snapshot().lastCue).toBe('hyoshigi-double');
    expect(t.contexts[0]?.sources.filter((s) => s.started)).toHaveLength(2);
  });

  it('starts one set of music sources however often it is asked, and stops it', () => {
    const t = running();
    expect(t.manager.startMusic()).toBe(false);
    t.flush();
    for (let i = 0; i < 5; i++) t.manager.startMusic();
    const loops = t.contexts[0]?.sources.filter((s) => s.loop) ?? [];
    expect(loops).toHaveLength(2);
    expect(new Set(loops.map((s) => s.startedAt)).size).toBe(1);
    expect(t.manager.snapshot().bgmInstances).toBe(1);
    t.manager.setLayer('duel', true);
    expect(t.manager.snapshot().layers).toEqual({ menu: true, duel: true });
    t.manager.stopMusic();
    expect(t.manager.snapshot().bgmInstances).toBe(0);
  });

  it('tells the 3D stage where the music is, with level 0 when muted (docs/threejs-immersion/03 section 9.1)', () => {
    const t = running();
    expect(t.manager.musicClock()).toBeNull();
    t.flush();
    t.manager.startMusic();
    const loops = t.contexts[0]?.sources.filter((s) => s.loop) ?? [];
    const clock = t.manager.musicClock();
    expect(clock).toMatchObject({ playing: true, startedAt: loops[0]?.startedAt, level: 0.5, layers: { menu: true, duel: false } });
    t.manager.setMuted(true);
    expect(t.manager.musicClock()?.level).toBe(0);
    t.manager.stopMusic();
    expect(t.manager.musicClock()).toBeNull();
  });
});
