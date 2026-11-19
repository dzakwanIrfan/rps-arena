// AMS: the fleet's command line is a template ("-dsid=${dsid} -port=${default_port} -watchdog_url=${watchdog_url}");
// AMS substitutes the values and starts the process. Nothing is injected beyond what that template names, so the
// server accepts both "-name value" and "-name=value", and the Unreal spelling -WatchdogUrl.

export const DEFAULT_WATCHDOG_URL = 'ws://localhost:5555/watchdog';
export const DEFAULT_HEARTBEAT_SECONDS = 15;

export interface DsArgs {
  dsid: string;
  port: number;
  watchdogUrl: string;
  heartbeatSeconds: number;
}

const ALIASES: Record<string, keyof DsArgs> = {
  dsid: 'dsid',
  port: 'port',
  watchdog_url: 'watchdogUrl',
  watchdogurl: 'watchdogUrl',
  heartbeat: 'heartbeatSeconds',
};

export function parseDsArgs(argv: readonly string[]): DsArgs {
  const raw: Partial<Record<keyof DsArgs, string>> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (!arg.startsWith('-')) continue;
    const [name, inline] = arg.replace(/^-+/, '').split(/=(.*)/s, 2) as [string, string | undefined];
    const key = ALIASES[name.toLowerCase()];
    if (!key) continue;
    const value = inline ?? argv[i + 1];
    if (inline === undefined) i += 1;
    if (value !== undefined) raw[key] = value;
  }

  // A server without a dsid cannot tell the watchdog who it is; failing at start shows up as a crash, not a silent hang.
  if (!raw.dsid) throw new Error('missing -dsid (AMS passes it through the fleet command line: -dsid=${dsid})');
  const port = Number(raw.port);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('missing or invalid -port (fleet command line: -port=${default_port})');
  const heartbeatSeconds = raw.heartbeatSeconds === undefined ? DEFAULT_HEARTBEAT_SECONDS : Number(raw.heartbeatSeconds);
  if (!Number.isFinite(heartbeatSeconds) || heartbeatSeconds <= 0) throw new Error('invalid -heartbeat (seconds)');

  return { dsid: raw.dsid, port, watchdogUrl: raw.watchdogUrl || DEFAULT_WATCHDOG_URL, heartbeatSeconds };
}
