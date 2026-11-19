import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWatchdog, type ConnectSocket, type SocketHandlers } from './watchdog.js';

// A fake watchdog: records what the server sends and lets the test open, close, and message the socket.
function fakeWatchdog() {
  const sent: unknown[] = [];
  const dials: { url: string; headers: Record<string, string>; handlers: SocketHandlers }[] = [];
  const connect: ConnectSocket = (url, headers, handlers) => {
    dials.push({ url, headers, handlers });
    return { send: (data) => sent.push(JSON.parse(data)), close: () => undefined };
  };
  const last = () => dials[dials.length - 1]!.handlers;
  return { sent, dials, connect, last };
}

describe('AMS watchdog client', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup(extra: { onDrain?: () => void; onLost?: () => void } = {}) {
    const fake = fakeWatchdog();
    const watchdog = createWatchdog({
      url: 'ws://localhost:5555/watchdog',
      dsid: 'ds_test',
      heartbeatMs: 15_000,
      onDrain: extra.onDrain ?? (() => undefined),
      onLost: extra.onLost ?? (() => undefined),
      log: () => undefined,
      connect: fake.connect,
      maxDisconnectMs: 60_000,
      now: () => Date.now(),
    });
    return { fake, watchdog };
  }

  it('identifies itself with the ams-dsid header', async () => {
    const { fake, watchdog } = setup();
    const opened = watchdog.connect();
    fake.last().onOpen();
    await opened;
    expect(fake.dials[0]).toMatchObject({ url: 'ws://localhost:5555/watchdog', headers: { 'ams-dsid': 'ds_test' } });
  });

  it('sends ready once, then a heartbeat every 15 s, and nothing before ready', async () => {
    const { fake, watchdog } = setup();
    const opened = watchdog.connect();
    fake.last().onOpen();
    await opened;
    vi.advanceTimersByTime(30_000);
    expect(fake.sent).toEqual([]);
    watchdog.sendReady();
    watchdog.sendReady();
    vi.advanceTimersByTime(45_000);
    expect(fake.sent).toEqual([{ ready: { dsid: 'ds_test' } }, { heartbeat: {} }, { heartbeat: {} }, { heartbeat: {} }]);
  });

  it('reports drain and ignores other or malformed messages', async () => {
    const onDrain = vi.fn();
    const { fake, watchdog } = setup({ onDrain });
    const opened = watchdog.connect();
    fake.last().onOpen();
    await opened;
    fake.last().onMessage('not json');
    fake.last().onMessage('{"something":{}}');
    expect(onDrain).not.toHaveBeenCalled();
    fake.last().onMessage('{"drain":{}}');
    expect(onDrain).toHaveBeenCalledOnce();
  });

  it('reconnects with backoff and delivers a ready asked for while disconnected', async () => {
    const { fake, watchdog } = setup();
    const opened = watchdog.connect();
    fake.last().onOpen();
    await opened;
    fake.last().onClose();
    watchdog.sendReady();
    expect(fake.sent).toEqual([]);
    vi.advanceTimersByTime(1_000);
    expect(fake.dials).toHaveLength(2);
    fake.last().onOpen();
    expect(fake.sent).toEqual([{ ready: { dsid: 'ds_test' } }]);
  });

  it('gives up after the watchdog stays unreachable, so the server can exit', async () => {
    const onLost = vi.fn();
    const { fake, watchdog } = setup({ onLost });
    const opened = watchdog.connect().catch((err: Error) => err.message);
    for (let i = 0; i < 20 && !onLost.mock.calls.length; i += 1) {
      fake.last().onClose();
      vi.advanceTimersByTime(8_000);
    }
    expect(onLost).toHaveBeenCalledOnce();
    expect(await opened).toBe('watchdog unreachable');
  });
});
