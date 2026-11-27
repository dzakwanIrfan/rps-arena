import { useSyncExternalStore } from 'react';

// Visual Sequencer (ADR 010): plays presentation beats one at a time, apart from the authoritative game state. It
// never writes to a store; it only decides what the board shows now. Generic: Liar's Table and the classic duel feed
// it their own beats.

export interface Beat<S> {
  kind: string;
  // How long the board stays on this beat before the next one. 0 moves on at once.
  ms: number;
  // A blocking beat holds back new controls (a phase banner, a reveal); the player can still skip it.
  blocking?: boolean;
  // What the board shows during and after this beat.
  snapshot: S;
}

export interface SequencerState<S, B extends Beat<S>> {
  displayed: S;
  beat: B | null;
  playing: boolean;
  // Beats waiting after the current one.
  queued: number;
  // True while the current or a queued beat is blocking: controls for the new step wait.
  blocked: boolean;
}

export interface SequencerOptions {
  // Checked before each beat; true flushes the queue (Liar's Table: less than 5 s left in the phase).
  shouldFlush?: () => boolean;
  schedule?: (run: () => void, ms: number) => () => void;
}

export interface Sequencer<S, B extends Beat<S>> {
  getState(): SequencerState<S, B>;
  subscribe(listener: () => void): () => void;
  // Queue beats, then show `final` once they have played (at once when there are none and nothing is playing).
  push(beats: readonly B[], final: S): void;
  // Jump to the end: the last snapshot of everything queued.
  skip(): void;
  // Drop everything and show `snapshot` (a new session, the first view of a table).
  reset(snapshot: S): void;
}

const defaultSchedule = (run: () => void, ms: number): (() => void) => {
  const id = setTimeout(run, ms);
  return () => clearTimeout(id);
};

export function createSequencer<S, B extends Beat<S>>(initial: S, options: SequencerOptions = {}): Sequencer<S, B> {
  const schedule = options.schedule ?? defaultSchedule;
  const listeners = new Set<() => void>();
  let queue: B[] = [];
  let current: B | null = null;
  let displayed = initial;
  let target = initial;
  let cancel: (() => void) | null = null;
  let state = snapshot();

  function snapshot(): SequencerState<S, B> {
    return {
      displayed,
      beat: current,
      playing: current !== null,
      queued: queue.length,
      blocked: Boolean(current?.blocking) || queue.some((b) => b.blocking),
    };
  }

  function emit(): void {
    state = snapshot();
    for (const listener of listeners) listener();
  }

  function stopTimer(): void {
    cancel?.();
    cancel = null;
  }

  // Plays the next beat; zero-length beats are applied in the same tick and announced once.
  function advance(): void {
    stopTimer();
    for (;;) {
      if (queue.length > 0 && options.shouldFlush?.()) {
        finish();
        return;
      }
      const next = queue.shift();
      if (!next) {
        current = null;
        displayed = target;
        emit();
        return;
      }
      current = next;
      displayed = next.snapshot;
      if (next.ms > 0) {
        emit();
        cancel = schedule(advance, next.ms);
        return;
      }
    }
  }

  function finish(): void {
    stopTimer();
    queue = [];
    current = null;
    displayed = target;
    emit();
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    push(beats, final) {
      target = final;
      queue.push(...beats);
      // Idle: start playing. Playing: the queue length and `blocked` changed, so readers must see it now.
      if (current === null) advance();
      else emit();
    },
    skip() {
      if (current === null && queue.length === 0) return;
      finish();
    },
    reset(next) {
      stopTimer();
      queue = [];
      current = null;
      displayed = next;
      target = next;
      emit();
    },
  };
}

export function useSequencer<S, B extends Beat<S>>(sequencer: Sequencer<S, B>): SequencerState<S, B> {
  return useSyncExternalStore(sequencer.subscribe, sequencer.getState, sequencer.getState);
}
