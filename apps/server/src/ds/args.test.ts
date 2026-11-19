import { describe, expect, it } from 'vitest';
import { parseDsArgs } from './args.js';

describe('parseDsArgs', () => {
  it('reads the fleet command line in the -name=value form', () => {
    expect(parseDsArgs(['-dsid=ds_abc', '-port=7777', '-watchdog_url=ws://10.0.0.5:5555/watchdog'])).toEqual({
      dsid: 'ds_abc',
      port: 7777,
      watchdogUrl: 'ws://10.0.0.5:5555/watchdog',
      heartbeatSeconds: 15,
    });
  });

  it('reads the -name value form and the Unreal spelling, and ignores unknown flags', () => {
    expect(parseDsArgs(['-log', '-dsid', 'ds_local_1', '-port', '7777', '-WatchdogUrl', 'ws://localhost:5555/watchdog', '-heartbeat', '5'])).toEqual({
      dsid: 'ds_local_1',
      port: 7777,
      watchdogUrl: 'ws://localhost:5555/watchdog',
      heartbeatSeconds: 5,
    });
  });

  it('falls back to the local watchdog when the fleet does not pass one', () => {
    expect(parseDsArgs(['-dsid=ds_1', '-port=7777']).watchdogUrl).toBe('ws://localhost:5555/watchdog');
  });

  it('fails fast without a dsid or a valid port', () => {
    expect(() => parseDsArgs(['-port=7777'])).toThrow(/-dsid/);
    expect(() => parseDsArgs(['-dsid=ds_1'])).toThrow(/-port/);
    expect(() => parseDsArgs(['-dsid=ds_1', '-port=${default_port}'])).toThrow(/-port/);
  });
});
