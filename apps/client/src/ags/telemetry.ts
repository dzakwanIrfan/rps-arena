import { TELEMETRY_SCHEMA_VERSION } from '@rps-arena/shared/telemetry-events';
import { currentAccessToken } from './auth';
import { sdk } from './sdk';

interface TelemetryBody {
  EventNamespace: string;
  EventName: string;
  Payload: Record<string, unknown>;
  ClientTimestamp: string;
}

const FLUSH_EVERY_MS = 15_000;
const MAX_BATCH = 10;
const queue: TelemetryBody[] = [];

// AGS: Game Telemetry wants batches, not one request per click; no PII or tokens go into a payload.
export function track(name: string, payload: Record<string, unknown>): void {
  const { namespace } = sdk.assembly().coreConfig;
  queue.push({ EventNamespace: namespace, EventName: name, Payload: { schema_version: TELEMETRY_SCHEMA_VERSION, ...payload }, ClientTimestamp: new Date().toISOString() });
  if (queue.length >= MAX_BATCH) void flush();
}

// Plain fetch instead of the SDK: only fetch with `keepalive` can still deliver the last batch while the page unloads.
export async function flush({ keepalive = false } = {}): Promise<void> {
  const token = currentAccessToken();
  if (!queue.length || !token) return;
  const batch = queue.splice(0, queue.length);
  const { baseURL } = sdk.assembly().coreConfig;
  try {
    const res = await fetch(`${baseURL}/game-telemetry/v1/protected/events`, {
      method: 'POST',
      keepalive,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(batch),
    });
    if (!res.ok && !keepalive) queue.unshift(...batch);
  } catch {
    if (!keepalive) queue.unshift(...batch);
  }
}

if (typeof window !== 'undefined') {
  setInterval(() => void flush(), FLUSH_EVERY_MS);
  window.addEventListener('pagehide', () => void flush({ keepalive: true }));
}
