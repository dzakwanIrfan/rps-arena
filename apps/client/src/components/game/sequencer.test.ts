import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSequencer, type Beat } from './sequencer';

type B = Beat<string>;
const beat = (kind: string, ms: number, blocking = false): B => ({ kind, ms, blocking, snapshot: `after ${kind}` });

describe('sequencer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('plays beats in order, one at a time, then shows the final snapshot', () => {
    const seq = createSequencer<string, B>('start');
    const seen: (string | null)[] = [];
    seq.subscribe(() => seen.push(seq.getState().beat?.kind ?? null));
    seq.push([beat('a', 100), beat('b', 200)], 'final');
    expect(seq.getState()).toMatchObject({ displayed: 'after a', playing: true, queued: 1 });
    vi.advanceTimersByTime(100);
    expect(seq.getState().displayed).toBe('after b');
    vi.advanceTimersByTime(199);
    expect(seq.getState().playing).toBe(true);
    vi.advanceTimersByTime(1);
    expect(seq.getState()).toMatchObject({ displayed: 'final', playing: false, beat: null, queued: 0 });
    expect(seen).toEqual(['a', 'b', null]);
  });

  it('shows the final snapshot at once when there is nothing to play', () => {
    const seq = createSequencer<string, B>('start');
    seq.push([], 'now');
    expect(seq.getState()).toMatchObject({ displayed: 'now', playing: false });
  });

  it('appends to a running queue and updates the final snapshot', () => {
    const seq = createSequencer<string, B>('start');
    seq.push([beat('a', 100)], 'one');
    seq.push([beat('b', 100)], 'two');
    expect(seq.getState().queued).toBe(1);
    vi.advanceTimersByTime(200);
    expect(seq.getState().displayed).toBe('two');
  });

  it('applies zero-length beats in the same tick with one notification', () => {
    const seq = createSequencer<string, B>('start');
    const listener = vi.fn();
    seq.subscribe(listener);
    seq.push([beat('a', 0), beat('b', 0), beat('c', 0)], 'final');
    expect(seq.getState()).toMatchObject({ displayed: 'final', playing: false });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('reports blocked while a blocking beat is current or queued', () => {
    const seq = createSequencer<string, B>('start');
    seq.push([beat('cue', 100), beat('banner', 100, true)], 'final');
    expect(seq.getState().blocked).toBe(true);
    vi.advanceTimersByTime(100);
    expect(seq.getState()).toMatchObject({ blocked: true, beat: { kind: 'banner' } });
    vi.advanceTimersByTime(100);
    expect(seq.getState().blocked).toBe(false);
  });

  it('skip jumps to the final snapshot and cancels the timer', () => {
    const seq = createSequencer<string, B>('start');
    seq.push([beat('a', 100), beat('b', 100)], 'final');
    seq.skip();
    expect(seq.getState()).toMatchObject({ displayed: 'final', playing: false, queued: 0 });
    vi.advanceTimersByTime(1_000);
    expect(seq.getState().displayed).toBe('final');
  });

  it('reset drops the queue and shows the new snapshot', () => {
    const seq = createSequencer<string, B>('start');
    seq.push([beat('a', 100), beat('b', 100)], 'old');
    seq.reset('other table');
    vi.advanceTimersByTime(1_000);
    expect(seq.getState()).toMatchObject({ displayed: 'other table', playing: false, queued: 0 });
  });

  it('flushes when shouldFlush says so before the next beat', () => {
    let late = false;
    const seq = createSequencer<string, B>('start', { shouldFlush: () => late });
    seq.push([beat('a', 100), beat('b', 100)], 'final');
    expect(seq.getState().beat?.kind).toBe('a');
    late = true;
    vi.advanceTimersByTime(100);
    expect(seq.getState()).toMatchObject({ displayed: 'final', playing: false });
  });
});
