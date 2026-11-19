// AMS: the watchdog is a local process on every AMS VM (and `amssim` on a dev machine). The dedicated server talks
// to it over a WebSocket with the header ams-dsid. Messages (AMS watchdog protocol):
//   out {"ready":{"dsid":"<dsid>"}}  once, when the server can do its job; AMS then lets Session claim it
//   out {"heartbeat":{}}             every 15 s after ready; a server that stops is marked Unresponsive and replaced
//   in  {"drain":{}}                 AMS wants the VM back: leave when idle, or after the current match
// The socket is injected, so tests drive the protocol without a watchdog.

export interface WatchdogSocket {
  send(data: string): void;
  close(): void;
}

export interface SocketHandlers {
  onOpen(): void;
  onMessage(data: string): void;
  onClose(): void;
}

export type ConnectSocket = (url: string, headers: Record<string, string>, handlers: SocketHandlers) => WatchdogSocket;

// Node 22's built-in WebSocket (undici) sends custom handshake headers; verified 2026-11-19 against a local server.
export const nodeSocket: ConnectSocket = (url, headers, handlers) => {
  const ws = new WebSocket(url, { headers } as unknown as string[]);
  ws.addEventListener('open', () => handlers.onOpen());
  ws.addEventListener('message', (event) => handlers.onMessage(typeof event.data === 'string' ? event.data : String(event.data)));
  ws.addEventListener('close', () => handlers.onClose());
  // An error is always followed by close; reconnecting is handled there.
  ws.addEventListener('error', () => undefined);
  // 1000 = normal closure, so the watchdog logs a clean goodbye instead of an abnormal close.
  return { send: (data) => ws.send(data), close: () => ws.close(1000, 'dedicated server exiting') };
};

export interface WatchdogOptions {
  url: string;
  dsid: string;
  heartbeatMs: number;
  onDrain: () => void;
  // Called when the watchdog stays unreachable for maxDisconnectMs: the server cannot be managed, so it should exit.
  onLost: () => void;
  log: (msg: string) => void;
  connect?: ConnectSocket;
  maxDisconnectMs?: number;
  timers?: Pick<typeof globalThis, 'setTimeout' | 'clearTimeout' | 'setInterval' | 'clearInterval'>;
  now?: () => number;
}

export interface Watchdog {
  // Resolves once the first connection is open; rejects if it never opens within maxDisconnectMs.
  connect(): Promise<void>;
  sendReady(): void;
  close(): void;
}

const RECONNECT_DELAYS_MS = [1_000, 2_000, 4_000, 8_000];

export function createWatchdog(options: WatchdogOptions): Watchdog {
  const { url, dsid, heartbeatMs, onDrain, onLost, log, connect: open = nodeSocket, maxDisconnectMs = 60_000, timers = globalThis, now = Date.now } = options;
  let socket: WatchdogSocket | null = null;
  let connected = false;
  let readySent = false;
  // Ready asked for while the socket was down is delivered on the next open, never dropped.
  let readyDelivered = false;
  let closing = false;
  let attempt = 0;
  let disconnectedSince = now();
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let firstOpen: { resolve: () => void; reject: (err: Error) => void } | null = null;

  const send = (message: object) => {
    if (socket && connected) socket.send(JSON.stringify(message));
  };

  function startHeartbeat() {
    if (heartbeat) return;
    heartbeat = timers.setInterval(() => send({ heartbeat: {} }), heartbeatMs);
  }

  function deliverReady() {
    send({ ready: { dsid } });
    readyDelivered = true;
  }

  function dial() {
    socket = open(url, { 'ams-dsid': dsid }, {
      onOpen() {
        connected = true;
        attempt = 0;
        log(readyDelivered ? 'watchdog reconnected; heartbeat continues' : 'watchdog connected');
        if (readySent && !readyDelivered) deliverReady();
        firstOpen?.resolve();
        firstOpen = null;
      },
      onMessage(data) {
        let message: unknown;
        try {
          message = JSON.parse(data);
        } catch {
          return log('watchdog sent a message that is not JSON; ignored');
        }
        if (message && typeof message === 'object' && 'drain' in message) {
          log('watchdog: drain');
          onDrain();
        } else if (message && typeof message === 'object') {
          log(`watchdog message ignored: ${Object.keys(message).join(',') || '(empty)'}`);
        }
      },
      onClose() {
        if (connected) disconnectedSince = now();
        connected = false;
        if (closing) return;
        if (now() - disconnectedSince >= maxDisconnectMs) {
          log('watchdog unreachable for too long');
          firstOpen?.reject(new Error('watchdog unreachable'));
          firstOpen = null;
          return onLost();
        }
        const delay = RECONNECT_DELAYS_MS[Math.min(attempt, RECONNECT_DELAYS_MS.length - 1)] ?? 8_000;
        attempt += 1;
        log(`watchdog connection closed; retrying in ${delay / 1000} s`);
        timers.setTimeout(dial, delay);
      },
    });
  }

  return {
    connect() {
      return new Promise<void>((resolve, reject) => {
        firstOpen = { resolve, reject };
        disconnectedSince = now();
        dial();
      });
    },
    sendReady() {
      // AMS: ready means "claimable". It is sent once; after a reconnect only the heartbeat resumes.
      if (readySent) return;
      readySent = true;
      if (connected) deliverReady();
      startHeartbeat();
    },
    close() {
      closing = true;
      if (heartbeat) timers.clearInterval(heartbeat);
      heartbeat = null;
      socket?.close();
    },
  };
}
