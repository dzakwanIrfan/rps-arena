// AGS (ADR 007): after ready, Session may claim this server for a game session at any moment. The Unreal SDK learns
// that through a DSHub WebSocket push ("serverClaimed"); this server asks Session instead, by its own pod name,
// through the documented REST endpoint GET /gamesessions/servers/{podName}. Two seconds of delay is invisible in a
// turn-based duel, and one or two idle servers polling cost Session almost nothing.

export interface ClaimLookup {
  (podName: string): Promise<{ sessionId: string; template: string } | null>;
}

export interface ClaimWatcherOptions {
  lookup: ClaimLookup;
  podName: string;
  onClaimed: (claim: { sessionId: string; template: string }) => void;
  onError: (err: unknown) => void;
  intervalMs?: number;
  timers?: Pick<typeof globalThis, 'setTimeout' | 'clearTimeout'>;
}

export interface ClaimWatcher {
  start(): void;
  stop(): void;
  // Asks Session right now instead of at the next poll; resolves after onClaimed ran, if there was a claim.
  checkNow(): Promise<void>;
}

export function createClaimWatcher({ lookup, podName, onClaimed, onError, intervalMs = 2_000, timers = globalThis }: ClaimWatcherOptions): ClaimWatcher {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  // One lookup at a time, shared by the poll and checkNow(), so a claim is reported exactly once.
  let inFlight: Promise<void> | null = null;

  function lookupOnce(): Promise<void> {
    inFlight ??= (async () => {
      try {
        const claim = await lookup(podName);
        if (claim && !stopped) {
          stopped = true;
          if (timer) timers.clearTimeout(timer);
          timer = null;
          onClaimed(claim);
        }
      } catch (err) {
        // A failed lookup is retried: AGS hiccups must not kill a server that is still claimable.
        if (!stopped) onError(err);
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  }

  async function poll() {
    timer = null;
    await lookupOnce();
    if (!stopped) timer = timers.setTimeout(() => void poll(), intervalMs);
  }

  return {
    start() {
      stopped = false;
      void poll();
    },
    stop() {
      stopped = true;
      if (timer) timers.clearTimeout(timer);
      timer = null;
    },
    checkNow() {
      return stopped ? Promise.resolve() : lookupOnce();
    },
  };
}
