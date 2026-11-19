import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClaimWatcher } from './claim.js';

describe('claim watcher', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('polls by pod name until Session reports a claim, then stops', async () => {
    const answers = [null, null, { sessionId: 's-1', template: 'rps-duel-ams' }];
    const lookup = vi.fn(async () => answers.shift() ?? null);
    const onClaimed = vi.fn();
    createClaimWatcher({ lookup, podName: 'ds_abc', onClaimed, onError: () => undefined, intervalMs: 2_000 }).start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(lookup).toHaveBeenCalledTimes(3);
    expect(lookup).toHaveBeenCalledWith('ds_abc');
    expect(onClaimed).toHaveBeenCalledExactlyOnceWith({ sessionId: 's-1', template: 'rps-duel-ams' });
  });

  it('keeps polling after a failed lookup', async () => {
    let calls = 0;
    const lookup = vi.fn(async () => {
      calls += 1;
      if (calls === 1) throw new Error('503');
      return { sessionId: 's-2', template: 'rps-duel-ams' };
    });
    const onError = vi.fn();
    const onClaimed = vi.fn();
    createClaimWatcher({ lookup, podName: 'ds_abc', onClaimed, onError }).start();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(onError).toHaveBeenCalledOnce();
    expect(onClaimed).toHaveBeenCalledOnce();
  });

  it('checkNow asks Session at once, between polls, and reports the claim once', async () => {
    const answers: Array<{ sessionId: string; template: string } | null> = [null, { sessionId: 's-3', template: 'rps-duel-ams' }];
    const lookup = vi.fn(async () => answers.shift() ?? null);
    const onClaimed = vi.fn();
    const watcher = createClaimWatcher({ lookup, podName: 'ds_abc', onClaimed, onError: () => undefined, intervalMs: 2_000 });
    watcher.start();
    await vi.advanceTimersByTimeAsync(100);
    await watcher.checkNow();
    expect(onClaimed).toHaveBeenCalledExactlyOnceWith({ sessionId: 's-3', template: 'rps-duel-ams' });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(onClaimed).toHaveBeenCalledOnce();
  });

  it('does nothing more once stopped', async () => {
    const lookup = vi.fn(async () => null);
    const watcher = createClaimWatcher({ lookup, podName: 'ds_abc', onClaimed: () => undefined, onError: () => undefined });
    watcher.start();
    await vi.advanceTimersByTimeAsync(0);
    watcher.stop();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(lookup).toHaveBeenCalledOnce();
  });
});
