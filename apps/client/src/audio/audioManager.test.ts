import { describe, expect, it } from 'vitest';
import { createAudioManager, type AudioEnv } from './audioManager';
import { fromDb } from './synth/measure';

// A fake Web Audio graph: enough surface for the manager, and a log of every scheduled AudioParam change.
type Log = [string, number, number?][];

class FakeParam {
  constructor(
    public value: number,
    private log: Log,
  ) {}
  cancelScheduledValues(t: number) {
    this.log.push(['cancel', t]);
  }
  setValueAtTime(v: number) {
    this.log.push(['set', v]);
  }
  setTargetAtTime(v: number, _t: number, tau: number) {
    this.log.push(['target', v, tau]);
    this.value = v;
  }
}

class FakeNode {
  connect() {}
  disconnect() {}
}

class FakeSource extends FakeNode {
  buffer: unknown = null;
  detune: FakeParam;
  started = false;
  stopped = false;
  private ended: (() => void)[] = [];
  constructor(log: Log) {
    super();
    this.detune = new FakeParam(0, log);
  }
  addEventListener(_type: string, fn: () => void) {
    this.ended.push(fn);
  }
  start() {
    this.started = true;
  }
  stop() {
    this.stopped = true;
    for (const fn of this.ended) fn();
  }
}

class FakeContext {
  state: 'suspended' | 'running' | 'closed' = 'suspended';
  sampleRate = 8_000;
  currentTime = 0;
  destination = new FakeNode();
  sources: FakeSource[] = [];
  closed = false;
  log: Log = [];
  private onState: (() => void)[] = [];
  private release: (() => void) | null = null;
  // When false, resume() waits for finishResume(): the context is still starting inside the gesture.
  constructor(private resumeNow = true) {}
  createGain = () => Object.assign(new FakeNode(), { gain: new FakeParam(1, this.log) });
  createBiquadFilter = () => Object.assign(new FakeNode(), { type: '', frequency: new FakeParam(0, this.log) });
  createDynamicsCompressor = () =>
    Object.assign(new FakeNode(), {
      threshold: new FakeParam(0, this.log),
      knee: new FakeParam(0, this.log),
      ratio: new FakeParam(0, this.log),
      attack: new FakeParam(0, this.log),
      release: new FakeParam(0, this.log),
    });
  createConvolver = () => new FakeNode();
  createBufferSource = () => {
    const s = new FakeSource(this.log);
    this.sources.push(s);
    return s;
  };
  createBuffer = (_c: number, length: number) => {
    const data = new Float32Array(length);
    return { length, getChannelData: () => data };
  };
  addEventListener(_type: string, fn: () => void) {
    this.onState.push(fn);
  }
  resume() {
    if (!this.resumeNow) return new Promise<void>((resolve) => (this.release = resolve));
    this.state = 'running';
    for (const fn of this.onState) fn();
    return Promise.resolve();
  }
  finishResume() {
    this.state = 'running';
    for (const fn of this.onState) fn();
    this.release?.();
  }
  suspendFromOutside() {
    this.state = 'suspended';
    for (const fn of this.onState) fn();
  }
  close() {
    this.closed = true;
    this.state = 'closed';
    return Promise.resolve();
  }
}

class FakeTarget {
  listeners = new Map<string, (e: Event) => void>();
  visibilityState: DocumentVisibilityState = 'visible';
  addEventListener(type: string, fn: (e: Event) => void) {
    this.listeners.set(type, fn);
  }
  removeEventListener(type: string) {
    this.listeners.delete(type);
  }
  fire(type: string, init: { isTrusted?: boolean; key?: string; pointerType?: string } = {}) {
    this.listeners.get(type)?.({ type, isTrusted: true, ...init } as unknown as Event);
  }
}

function setup({ startWithoutGesture = false, resumeNow = true, hasBeenActive = null as boolean | null } = {}) {
  const contexts: FakeContext[] = [];
  const target = new FakeTarget();
  const doc = new FakeTarget();
  const storage = new Map<string, string>();
  const timers: (() => void)[] = [];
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
    idle: (task) => task(),
    setTimer: (task) => timers.push(task),
    canStartWithoutGesture: () => startWithoutGesture,
    hasBeenActive: () => hasBeenActive,
  };
  const manager = createAudioManager(deps);
  return { manager, contexts, target, doc, storage, timers, tick: (ms: number) => (now += ms) };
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

  it('records the measured bake time per cue', () => {
    const t = running();
    expect(Object.keys(t.manager.snapshot().bakeMs).sort()).toEqual(['hyoshigi-double', 'ui-click']);
  });
});
