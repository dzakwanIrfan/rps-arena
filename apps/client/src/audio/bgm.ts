import { MUSIC_LAYERS, type MusicLayer } from './music';

// The music player (doc 04 sections 3.4 and 4.1). Exactly one set of looping sources, one per layer, all started at
// the same `when`, so the layers stay in phase forever; Play Again and new rounds never touch a source, only a layer's
// gain. The loop itself is sample-accurate (AudioBufferSourceNode.loop), with no JavaScript timer.

export interface BgmContext {
  readonly currentTime: number;
  createBufferSource(): AudioBufferSourceNode;
  createGain(): GainNode;
}

export interface Bgm {
  // Hands over the baked layers; safe to call once both are ready.
  setBuffers(buffers: Record<MusicLayer, AudioBuffer>): void;
  ready(): boolean;
  // Idempotent: starts the loop once; returns false while the layers are still baking.
  ensurePlaying(): boolean;
  // Fades a layer in (1.2 s) or out (1.5 s).
  setLayer(layer: MusicLayer, on: boolean): void;
  layers(): Record<MusicLayer, boolean>;
  // Fades everything out and stops the sources.
  stop(): void;
  // How many sets of music sources play: 0 or 1 (doc 04 section 3.4).
  instances(): number;
  // ADR 015 (docs/threejs-immersion/03 section 9.1): when the loop started, in AudioContext seconds, while it plays.
  clock(): { startedAt: number } | null;
}

const FADE_IN_S = 1.2;
const FADE_OUT_S = 1.5;
const STOP_S = 0.6;

export function createBgm(ctx: BgmContext, output: AudioNode, setTimer: (task: () => void, ms: number) => unknown): Bgm {
  let buffers: Record<MusicLayer, AudioBuffer> | null = null;
  let sources: AudioBufferSourceNode[] = [];
  let startedAt = 0;
  const on: Record<MusicLayer, boolean> = { menu: true, duel: false };
  const gains = {} as Record<MusicLayer, GainNode>;
  for (const layer of MUSIC_LAYERS) {
    const g = ctx.createGain();
    g.gain.value = on[layer] ? 1 : 0;
    g.connect(output);
    gains[layer] = g;
  }

  // setTargetAtTime reaches ~95% after three time constants, so the fade length is tau * 3.
  const glide = (layer: MusicLayer, value: number, seconds: number) => {
    const param = gains[layer].gain;
    const t = ctx.currentTime;
    param.cancelScheduledValues(t);
    param.setValueAtTime(param.value, t);
    param.setTargetAtTime(value, t, seconds / 3);
  };

  return {
    setBuffers(next) {
      buffers = next;
    },
    ready: () => buffers !== null,
    ensurePlaying() {
      if (sources.length > 0) return true;
      if (!buffers) return false;
      const when = ctx.currentTime + 0.05;
      startedAt = when;
      for (const layer of MUSIC_LAYERS) {
        const source = ctx.createBufferSource();
        source.buffer = buffers[layer];
        source.loop = true;
        source.loopStart = 0;
        source.loopEnd = buffers[layer].duration;
        source.connect(gains[layer]);
        source.start(when);
        sources.push(source);
        // Starting from silence: the first entry fades in like a layer change.
        gains[layer].gain.value = 0;
        if (on[layer]) glide(layer, 1, FADE_IN_S);
      }
      return true;
    },
    setLayer(layer, value) {
      on[layer] = value;
      if (sources.length > 0) glide(layer, value ? 1 : 0, value ? FADE_IN_S : FADE_OUT_S);
      else gains[layer].gain.value = value ? 1 : 0;
    },
    layers: () => ({ ...on }),
    stop() {
      if (sources.length === 0) return;
      const stopping = sources;
      sources = [];
      for (const layer of MUSIC_LAYERS) glide(layer, 0, STOP_S);
      setTimer(() => {
        for (const s of stopping) {
          s.stop();
          s.disconnect();
        }
      }, STOP_S * 1000 + 100);
    },
    instances: () => (sources.length > 0 ? 1 : 0),
    clock: () => (sources.length > 0 ? { startedAt } : null),
  };
}
