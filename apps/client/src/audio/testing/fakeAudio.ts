// A fake Web Audio graph for Vitest (Node has no AudioContext): enough surface for the manager and the music player,
// and a log of every scheduled AudioParam change.

export type ParamLog = [string, number, number?][];

export class FakeParam {
  constructor(
    public value: number,
    private log: ParamLog,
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

export class FakeNode {
  connections: unknown[] = [];
  connect(to: unknown) {
    this.connections.push(to);
  }
  disconnect() {}
}

export class FakeSource extends FakeNode {
  buffer: unknown = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  detune: FakeParam;
  started = false;
  startedAt: number | null = null;
  stopped = false;
  private ended: (() => void)[] = [];
  constructor(log: ParamLog) {
    super();
    this.detune = new FakeParam(0, log);
  }
  addEventListener(_type: string, fn: () => void) {
    this.ended.push(fn);
  }
  start(when = 0) {
    this.started = true;
    this.startedAt = when;
  }
  stop() {
    this.stopped = true;
    for (const fn of this.ended) fn();
  }
}

export class FakeBuffer {
  private data: Float32Array[];
  constructor(
    public numberOfChannels: number,
    public length: number,
    public sampleRate: number,
  ) {
    this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  get duration() {
    return this.length / this.sampleRate;
  }
  getChannelData(i: number) {
    return this.data[i] as Float32Array;
  }
}

export class FakeContext {
  state: 'suspended' | 'running' | 'closed' = 'suspended';
  sampleRate = 8_000;
  currentTime = 0;
  destination = new FakeNode();
  sources: FakeSource[] = [];
  closed = false;
  log: ParamLog = [];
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
  createConvolver = () => Object.assign(new FakeNode(), { buffer: null as unknown, normalize: true });
  createAnalyser = () => Object.assign(new FakeNode(), { fftSize: 2048, getFloatTimeDomainData: (a: Float32Array) => a.fill(0.25) });
  createBufferSource = () => {
    const s = new FakeSource(this.log);
    this.sources.push(s);
    return s;
  };
  createBuffer = (channels: number, length: number, sampleRate: number) => new FakeBuffer(channels, length, sampleRate);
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

export class FakeTarget {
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
