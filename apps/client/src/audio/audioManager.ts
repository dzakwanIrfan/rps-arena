import { createBank, type Bank, type CueStats } from './bank';
import { createBgm, type Bgm } from './bgm';
import { CUES, type CueId } from './cues';
import { BARS, createLayerRender, MUSIC_LAYERS, MUSIC_SAMPLE_RATE, type LayerRender, type MusicLayer } from './music';
import { clampLevel, loadSettings, saveSettings, type AudioSettings, type SettingsStorage } from './settings';
import { fromDb, toDb } from './synth/measure';
import { roomImpulse } from './synth/room';

// ADR 014: the one place that owns the AudioContext (doc 04 section 3). No context exists before the player's first
// activation (click, tap, or key), so Chrome never logs its autoplay warning and the E2E scripts, which fail on any
// console warning, stay green. Components never hold audio objects: they read snapshot() through useAudio().

export type AudioState = 'locked' | 'unlocking' | 'running' | 'suspended' | 'interrupted' | 'closed';

export interface AudioSnapshot {
  state: AudioState;
  muted: boolean;
  music: number;
  effects: number;
  // Sets of music sources playing: 0 or 1 (doc 04 section 3.4).
  bgmInstances: number;
  layers: Record<MusicLayer, boolean>;
  // Bars of music baked so far, of 32 (two layers of 16).
  musicBars: number;
  lastCue: CueId | null;
  bakeMs: Partial<Record<CueId, number>>;
  // Measured on the baked samples (Sound board, doc 04 section 7).
  stats: AudioStats;
}

export interface MusicStats {
  rmsDb: number;
  peakDb: number;
  // The jump at the loop point, and the largest jump in the 100 ms before it, as amplitudes.
  seamJump: number;
  neighbourJump: number;
  bakeMs: number;
  // The slowest single idle slice (one bar); doc 04 section 5.3 moves baking to a Worker above 50 ms.
  longestSliceMs: number;
  bytes: number;
}

export interface AudioStats {
  cues: Partial<Record<CueId, CueStats>>;
  music: Partial<Record<MusicLayer, MusicStats>>;
}

export interface PlayOptions {
  // A named variant (the material of a draw, the seal charge).
  variant?: string;
  // A specific round-robin variant (the Sound board); otherwise they are taken in turn.
  index?: number;
  // Overrides the recipe's level (the softer hyoshigi at the clash faceoff).
  levelDb?: number;
}

type Listener = () => void;

interface EventTargetLike {
  addEventListener(type: string, listener: (event: Event) => void, options?: AddEventListenerOptions | boolean): void;
  removeEventListener(type: string, listener: (event: Event) => void, options?: EventListenerOptions | boolean): void;
}

export interface AudioEnv {
  createContext: () => AudioContext;
  // Where activation events are heard (window), and the document for visibility. Null outside a browser.
  target: EventTargetLike | null;
  doc: (EventTargetLike & { visibilityState: DocumentVisibilityState }) | null;
  storage: SettingsStorage | undefined;
  now: () => number;
  random: () => number;
  idle: (task: () => void) => void;
  setTimer: (task: () => void, ms: number) => unknown;
  // True when the browser already allows audio without a new gesture: sticky activation after a hot reload, or an
  // autoplay policy of "allowed". Both APIs are only used when present.
  canStartWithoutGesture: () => boolean;
  // Sticky activation, when the browser exposes it (navigator.userActivation.hasBeenActive).
  hasBeenActive: () => boolean | null;
}

// MDN, user activation: keydown (not Escape), mousedown, pointerdown with a mouse, pointerup other than a mouse,
// touchend. click comes after one of those, so the activation is already sticky by then.
const ACTIVATION_EVENTS = ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click'] as const;
const MAX_VOICES = 12;
const REPEAT_WINDOW_MS = 40;
const MUSIC_BAR_TOTAL = BARS * MUSIC_LAYERS.length;

function isActivation(event: Event): boolean {
  if (event.type === 'keydown') return (event as KeyboardEvent).key !== 'Escape';
  if (event.type === 'pointerdown') return (event as PointerEvent).pointerType === 'mouse';
  if (event.type === 'pointerup') return (event as PointerEvent).pointerType !== 'mouse';
  return true;
}

interface Graph {
  master: GainNode;
  sfx: GainNode;
  room: GainNode;
  music: GainNode;
  musicVisible: GainNode;
  duck: GainNode;
  meter: AnalyserNode;
}

// ADR 015 (docs/threejs-immersion/03 section 9.1): where the music is, for the 3D stage to react to it without
// analysing a single sample. level is the music's effective gain: 0 when muted or with the Music slider at 0.
export interface MusicClock {
  playing: boolean;
  startedAt: number;
  now: number;
  layers: Record<MusicLayer, boolean>;
  level: number;
}

export interface AudioManager {
  snapshot(): AudioSnapshot;
  subscribe(listener: Listener): () => void;
  // Plays a cue now; returns false when it did not (locked, muted, or a repeat within 40 ms).
  play(id: CueId, options?: PlayOptions): boolean;
  // The music (bgm.ts). startMusic returns false while it is still baking.
  startMusic(): boolean;
  setLayer(layer: MusicLayer, on: boolean): void;
  stopMusic(): void;
  // Null while no music plays (locked, still baking, stopped, or the context is not running).
  musicClock(): MusicClock | null;
  // The loudest sample at the output over the analyser's window, in dBFS (Sound board meter).
  peakDb(): number;
  // Lowers the music by `db` for `ms`; overlapping ducks keep the deepest (doc 04 section 6).
  duck(db: number, ms: number): void;
  setMuted(muted: boolean): void;
  setMusic(level: number): void;
  setEffects(level: number): void;
  close(): void;
}

export function createAudioManager(env: AudioEnv): AudioManager {
  let settings: AudioSettings = loadSettings(env.storage);
  let state: AudioState = 'locked';
  let ctx: AudioContext | null = null;
  let graph: Graph | null = null;
  let bank: Bank | null = null;
  let bgm: Bgm | null = null;
  let musicBars = 0;
  // The layers the game wants, kept while there is no player yet (before the first click) and applied when it exists.
  const wantLayers: Record<MusicLayer, boolean> = { menu: true, duel: false };
  const musicStats: Partial<Record<MusicLayer, MusicStats>> = {};
  let lastCue: CueId | null = null;
  let listening = false;
  // A cue asked for by the very click that unlocks audio (Test sound, unmute) plays once the context runs.
  let pending: CueId | null = null;
  const listeners = new Set<Listener>();
  const voices: { source: AudioBufferSourceNode; gain: GainNode }[] = [];
  const lastPlayed = new Map<CueId, number>();
  const turn = new Map<CueId, number>();
  const ducks = new Set<{ db: number }>();

  const build = (): AudioSnapshot => ({
    state,
    muted: settings.muted,
    music: settings.music,
    effects: settings.effects,
    bgmInstances: bgm?.instances() ?? 0,
    layers: bgm?.layers() ?? { ...wantLayers },
    musicBars,
    lastCue,
    bakeMs: Object.fromEntries(Object.entries(bank?.stats() ?? {}).map(([id, st]) => [id, st.bakeMs])),
    stats: { cues: bank?.stats() ?? {}, music: { ...musicStats } },
  });
  let snap = build();
  const emit = () => {
    snap = build();
    for (const listener of listeners) listener();
  };

  // Every level change is scheduled on the AudioParam (MDN Web Audio best practices), never set directly while
  // sound plays: setTargetAtTime glides without a click.
  const glide = (param: AudioParam, value: number, tauSeconds: number) => {
    if (!ctx) return;
    const t = ctx.currentTime;
    param.cancelScheduledValues(t);
    param.setValueAtTime(param.value, t);
    param.setTargetAtTime(value, t, tauSeconds);
  };

  const createGraph = (c: AudioContext): Graph => {
    const gain = (value: number) => {
      const node = c.createGain();
      node.gain.value = value;
      return node;
    };
    const master = gain(settings.muted ? 0 : 1);
    const warm = c.createBiquadFilter();
    warm.type = 'lowpass';
    warm.frequency.value = 7000;
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 0;
    limiter.ratio.value = 4;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.25;
    master.connect(warm);
    warm.connect(limiter);
    limiter.connect(c.destination);
    const meter = c.createAnalyser();
    meter.fftSize = 2048;
    limiter.connect(meter);

    const sfx = gain(settings.effects);
    sfx.connect(master);
    // The shared room (doc 04 section 3.2): each cue sends to it at its own level (roomDb), so every sound sits in
    // the same space.
    const room = gain(1);
    const convolver = c.createConvolver();
    const [left, right] = roomImpulse(c.sampleRate);
    const ir = c.createBuffer(2, left.length, c.sampleRate);
    ir.getChannelData(0).set(left);
    ir.getChannelData(1).set(right);
    convolver.normalize = false;
    convolver.buffer = ir;
    room.connect(convolver);
    convolver.connect(sfx);

    const music = gain(settings.music);
    const musicLowpass = c.createBiquadFilter();
    musicLowpass.type = 'lowpass';
    musicLowpass.frequency.value = 6500;
    const musicVisible = gain(env.doc?.visibilityState === 'hidden' ? 0 : 1);
    const duck = gain(1);
    music.connect(musicLowpass);
    musicLowpass.connect(musicVisible);
    musicVisible.connect(duck);
    duck.connect(master);
    return { master, sfx, room, music, musicVisible, duck, meter };
  };

  const listen = (on: boolean) => {
    if (!env.target || listening === on) return;
    listening = on;
    for (const type of ACTIVATION_EVENTS) {
      if (on) env.target.addEventListener(type, onActivation, { capture: true });
      else env.target.removeEventListener(type, onActivation, { capture: true });
    }
  };

  const sync = () => {
    if (!ctx || state === 'closed') return;
    const next = ctx.state as string;
    if (next === 'running') {
      if (state !== 'running') {
        state = 'running';
        listen(false);
        emit();
        const queued = pending;
        pending = null;
        if (queued) manager.play(queued);
        // Effects first, then the music one bar per idle slot (doc 04 section 3.3 rule 6).
        bank?.bakeAll(env.idle, emit, bakeMusic);
      }
    } else if (next === 'suspended' || next === 'interrupted') {
      // Stopped by the browser or the OS: the next activation resumes it.
      state = next;
      listen(true);
      emit();
    }
  };

  const unlock = () => {
    if (state === 'running' || state === 'closed' || state === 'unlocking') return;
    if (!ctx) {
      ctx = env.createContext();
      graph = createGraph(ctx);
      bank = createBank(ctx, env.now);
      bgm = createBgm(ctx, graph.music, env.setTimer);
      for (const layer of MUSIC_LAYERS) bgm.setLayer(layer, wantLayers[layer]);
      ctx.addEventListener('statechange', sync);
    }
    state = 'unlocking';
    emit();
    if ((ctx.state as string) === 'running') sync();
    else
      ctx.resume().then(sync, () => {
        state = 'suspended';
        listen(true);
        emit();
      });
  };

  function onActivation(event: Event) {
    // SECURITY-adjacent: a script-made event is not a gesture, and creating the context from one is exactly what
    // logs the autoplay warning.
    if (!event.isTrusted) return;
    // Sticky activation, when the browser reports it, settles the question; otherwise only the event types that grant
    // activation may create the context.
    if (env.hasBeenActive() !== true && !isActivation(event)) return;
    unlock();
  }

  // One bar per idle slot, measured, so baking never holds the main thread for long (doc 04 section 5.3).
  const bakeMusic = () => {
    const c = ctx;
    if (!c || musicBars > 0) return;
    const baked = {} as Record<MusicLayer, AudioBuffer>;
    const queue: [MusicLayer, number][] = MUSIC_LAYERS.flatMap((layer) => Array.from({ length: BARS }, (_, bar) => [layer, bar] as [MusicLayer, number]));
    const renders = new Map<MusicLayer, LayerRender>();
    const spent = new Map<MusicLayer, { ms: number; longest: number }>();
    const step = () => {
      const job = queue.shift();
      if (!job || state === 'closed') return;
      const [layer, bar] = job;
      const started = env.now();
      const render = renders.get(layer) ?? createLayerRender(layer, MUSIC_SAMPLE_RATE);
      renders.set(layer, render);
      render.renderBar(bar);
      if (bar === BARS - 1) {
        const done = render.finish();
        const buffer = c.createBuffer(1, done.samples.length, MUSIC_SAMPLE_RATE);
        buffer.getChannelData(0).set(done.samples);
        baked[layer] = buffer;
        renders.delete(layer);
        const took = env.now() - started;
        const t = spent.get(layer) ?? { ms: 0, longest: 0 };
        musicStats[layer] = {
          rmsDb: done.rmsDb,
          peakDb: done.peakDb,
          seamJump: done.seamJump,
          neighbourJump: done.neighbourJump,
          bakeMs: Math.round((t.ms + took) * 10) / 10,
          longestSliceMs: Math.round(Math.max(t.longest, took) * 10) / 10,
          bytes: done.samples.length * 4,
        };
      } else {
        const took = env.now() - started;
        const t = spent.get(layer) ?? { ms: 0, longest: 0 };
        spent.set(layer, { ms: t.ms + took, longest: Math.max(t.longest, took) });
      }
      musicBars += 1;
      if (musicBars === MUSIC_BAR_TOTAL) bgm?.setBuffers(baked);
      emit();
      env.idle(step);
    };
    env.idle(step);
  };

  const onVisibility = () => {
    if (!graph || !env.doc) return;
    // Music fades out in about 300 ms and back in about 600 ms; the sources keep running silently so the layers stay
    // in phase (doc 04 section 3.3 rule 7). Effects keep playing, so a rematch offer is heard from a background tab.
    if (env.doc.visibilityState === 'hidden') glide(graph.musicVisible.gain, 0, 0.1);
    else glide(graph.musicVisible.gain, 1, 0.2);
  };

  const applyDucks = (releaseSeconds: number) => {
    if (!graph) return;
    const deepest = Math.min(0, ...[...ducks].map((d) => d.db));
    glide(graph.duck.gain, fromDb(deepest), deepest < 0 ? 0.01 : releaseSeconds / 3);
  };

  const store = (next: AudioSettings) => {
    settings = next;
    saveSettings(env.storage, settings);
  };

  const manager: AudioManager = {
    snapshot: () => snap,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    play(id, options = {}) {
      if (settings.muted) return false;
      if (state === 'unlocking') pending = id;
      if (state !== 'running' || !ctx || !graph || !bank) return false;
      const now = env.now();
      const previous = lastPlayed.get(id);
      if (previous !== undefined && now - previous < REPEAT_WINDOW_MS) return false;
      lastPlayed.set(id, now);

      const recipe = CUES[id];
      let index = options.index;
      if (index === undefined && !options.variant) {
        index = turn.get(id) ?? 0;
        turn.set(id, index + 1);
      }
      const buffer = bank.buffer(id, { index, variant: options.variant });
      if (!buffer) return false;

      // The oldest voice gives way, so a burst of sounds never piles up past 12.
      while (voices.length >= MAX_VOICES) {
        const oldest = voices.shift();
        oldest?.source.stop();
      }
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.detune.value = (env.random() * 2 - 1) * recipe.detuneCents;
      const gain = ctx.createGain();
      gain.gain.value = fromDb((options.levelDb ?? recipe.levelDb) + (env.random() * 2 - 1) * recipe.gainJitterDb);
      source.connect(gain);
      gain.connect(graph.sfx);
      let send: GainNode | null = null;
      if (recipe.roomDb !== undefined) {
        send = ctx.createGain();
        send.gain.value = fromDb(recipe.roomDb);
        gain.connect(send);
        send.connect(graph.room);
      }
      const voice = { source, gain };
      voices.push(voice);
      source.addEventListener('ended', () => {
        const at = voices.indexOf(voice);
        if (at !== -1) voices.splice(at, 1);
        gain.disconnect();
        send?.disconnect();
      });
      source.start();
      lastCue = id;
      if (recipe.duck) manager.duck(recipe.duck.db, recipe.duck.ms);
      emit();
      return true;
    },
    startMusic() {
      if (state !== 'running' || !bgm) return false;
      const started = bgm.ensurePlaying();
      emit();
      return started;
    },
    setLayer(layer, on) {
      wantLayers[layer] = on;
      bgm?.setLayer(layer, on);
      emit();
    },
    stopMusic() {
      bgm?.stop();
      emit();
    },
    musicClock() {
      const clock = bgm?.clock();
      if (!clock || !ctx || state !== 'running') return null;
      return { playing: true, startedAt: clock.startedAt, now: ctx.currentTime, layers: bgm!.layers(), level: settings.muted ? 0 : settings.music };
    },
    peakDb() {
      if (!graph) return -Infinity;
      const data = new Float32Array(graph.meter.fftSize);
      graph.meter.getFloatTimeDomainData(data);
      let max = 0;
      for (const v of data) max = Math.max(max, Math.abs(v));
      return Math.round(toDb(max) * 10) / 10;
    },
    duck(db, ms) {
      if (!graph) return;
      const entry = { db };
      ducks.add(entry);
      applyDucks(0.2);
      env.setTimer(() => {
        ducks.delete(entry);
        applyDucks(0.6);
      }, ms);
    },
    setMuted(muted) {
      if (muted === settings.muted) return;
      store({ ...settings, muted });
      if (graph) glide(graph.master.gain, muted ? 0 : 1, 0.01);
      emit();
      // Unmuting confirms itself with one click (doc 04 section 3.5).
      if (!muted) manager.play('ui-click');
    },
    setMusic(level) {
      store({ ...settings, music: clampLevel(level) });
      if (graph) glide(graph.music.gain, settings.music, 0.03);
      emit();
    },
    setEffects(level) {
      store({ ...settings, effects: clampLevel(level) });
      if (graph) glide(graph.sfx.gain, settings.effects, 0.03);
      emit();
    },
    close() {
      if (state === 'closed') return;
      listen(false);
      env.doc?.removeEventListener('visibilitychange', onVisibility);
      state = 'closed';
      void ctx?.close().catch(() => undefined);
      emit();
    },
  };

  env.doc?.addEventListener('visibilitychange', onVisibility);
  if (env.target && env.canStartWithoutGesture()) unlock();
  else listen(true);
  return manager;
}

// ---- The app's one manager ----

interface NavigatorAudio {
  userActivation?: { hasBeenActive: boolean };
  // Experimental (MDN); only used when present.
  getAutoplayPolicy?: (kind: 'audiocontext') => 'allowed' | 'allowed-muted' | 'disallowed';
}

function browserEnv(): AudioEnv {
  const inBrowser = typeof window !== 'undefined';
  const nav: NavigatorAudio | undefined = typeof navigator !== 'undefined' ? (navigator as NavigatorAudio) : undefined;
  return {
    createContext: () => new AudioContext({ latencyHint: 'interactive' }),
    target: inBrowser ? window : null,
    doc: inBrowser ? document : null,
    storage: inBrowser ? (() => {
      try {
        return window.localStorage;
      } catch {
        return undefined;
      }
    })() : undefined,
    now: () => performance.now(),
    random: Math.random,
    idle: (task) => {
      if (inBrowser && 'requestIdleCallback' in window) window.requestIdleCallback(() => task(), { timeout: 500 });
      else setTimeout(task, 16);
    },
    setTimer: (task, ms) => setTimeout(task, ms),
    canStartWithoutGesture: () => nav?.userActivation?.hasBeenActive === true || nav?.getAutoplayPolicy?.('audiocontext') === 'allowed',
    hasBeenActive: () => (nav?.userActivation ? nav.userActivation.hasBeenActive : null),
  };
}

export const audio: AudioManager = createAudioManager(browserEnv());

// A hot reload makes a new manager; close the old one, or its context would keep playing next to the new one.
if (import.meta.hot) import.meta.hot.dispose(() => audio.close());
