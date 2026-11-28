import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGS_CONFIG } from '@rps-arena/shared/ags-config';
import { createAgsClient } from '../ags/agsClient.js';
import { createAgsFetch } from '../ags/agsFetch.js';
import { createRevocationList } from '../ags/revocationList.js';
import { createServerTokenSource } from '../ags/serverToken.js';
import { buildApp } from '../app.js';
import { remoteJwks } from '../plugins/auth.js';
import { createAfterMatch, createRematchEffects } from '../services/afterMatch.js';
import { createEconomy } from '../services/economy.js';
import { createMatchService } from '../services/match.js';
import { createProgression } from '../services/progression.js';
import { parseDsArgs } from './args.js';
import { createClaimWatcher } from './claim.js';
import { loadDsConfig } from './config.js';
import { INITIAL_DS_STATE, nextDsState, type DsEvent, type DsExit } from './lifecycle.js';
import { createWatchdog } from './watchdog.js';

// AMS dedicated server (ADR 007): the same referee as the local backend, for one game session (its rounds, ADR 012), with the AMS
// lifecycle around it. Started by AMS as: start.sh -dsid=<id> -port=<port> -watchdog_url=<url>.

setDefaultAutoSelectFamilyAttemptTimeout(2_000);

const args = parseDsArgs(process.argv.slice(2));
const config = loadDsConfig(dirname(fileURLToPath(import.meta.url)));
const serverToken = createServerTokenSource(config);
const ags = createAgsClient(createAgsFetch(config, serverToken), config.namespace);
const progression = createProgression(ags);
const economy = createEconomy(ags);
const revocation = createRevocationList(config, {
  refreshMs: config.revocationRefreshMs,
  onRefreshError: (err) => app.log.warn({ err }, 'revocation list refresh failed; keeping the last good list'),
});

let state = INITIAL_DS_STATE;
// Post-match writes (stats, coins, notifications) still running; the server waits for them before it exits.
const pending: Promise<void>[] = [];

function dispatch(event: DsEvent): void {
  const before = state.phase;
  state = nextDsState(state, event);
  if (state.phase !== before) app.log.info({ from: before, to: state.phase, sessionId: state.sessionId, round: state.round }, 'dedicated server phase');
  if (state.exit) void shutdown(state.exit);
}

const afterMatch = createAfterMatch({ ags, progression, economy, warn: (err, msg) => app.log.warn({ err }, msg) });
const rematchEffects = createRematchEffects({ ags, warn: (err, msg) => app.log.warn({ err }, msg) });

const app = buildApp(
  { logger: true },
  {
    getKey: remoteJwks(config.baseUrl),
    namespace: config.namespace,
    revocation,
    allowedOrigins: config.allowedOrigins,
    matches: createMatchService({
      ags,
      // SECURITY: only the game session that claimed this server, and only once it has. Players learn the address
      // from Session the moment it claims, while this server polls every 2 s; so a request that arrives first makes
      // it ask Session right away instead of refusing a legitimate player (race seen in the 2026-11-19 amssim run).
      acceptSession: async (sessionId) => {
        if (state.sessionId === null && state.phase === 'ready') await claims.checkNow();
        return state.sessionId !== null && sessionId === state.sessionId;
      },
      onResolved: (result, durationMs) => {
        pending.push(afterMatch(result, durationMs));
        dispatch({ type: 'resolved', at: Date.now() });
      },
      verifyEquippedSkin: (userId, sku) => economy.assertOwnsSkin(userId, sku),
      onRejected: (userId, code) => void progression.recordRejection(userId, code).catch((err: unknown) => app.log.warn({ err }, 'integrity record failed')),
      // ADR 012: a rematch is the next round of this session on this same server. A draining or leaving server
      // takes no new offers (withdrawals are still answered), and every change keeps the lifecycle informed.
      allowRematch: () => !state.draining && !state.exit,
      onRematchEvent: (effect) => {
        rematchEffects(effect);
        if (effect.outcome === 'started') dispatch({ type: 'round_started', round: effect.round, at: Date.now() });
        else dispatch({ type: 'rematch_activity', at: Date.now() });
      },
    }),
  },
);

const watchdog = createWatchdog({
  url: args.watchdogUrl,
  dsid: args.dsid,
  heartbeatMs: args.heartbeatSeconds * 1000,
  onDrain: () => dispatch({ type: 'drain' }),
  onLost: () => dispatch({ type: 'fatal', reason: 'watchdog unreachable' }),
  log: (msg) => app.log.info(msg),
});

const claims = createClaimWatcher({
  lookup: (podName) => ags.gameSessionByServer(podName),
  podName: args.dsid,
  onClaimed: ({ sessionId, template }) => {
    if (template !== AGS_CONFIG.sessionTemplates.duelAms) app.log.warn({ template }, 'claimed by an unexpected session template; the referee will refuse non-duel sessions');
    dispatch({ type: 'claimed', sessionId, at: Date.now() });
  },
  onError: (err) => app.log.warn({ err }, 'claim lookup failed; retrying'),
});

const ticker = setInterval(() => dispatch({ type: 'tick', at: Date.now() }), 1_000);

let shuttingDown = false;
async function shutdown(exit: DsExit): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ code: exit.code, reason: exit.reason }, 'dedicated server exiting');
  clearInterval(ticker);
  claims.stop();
  revocation.stop();
  // Results are already decided; give the post-match writes up to 10 s so a win is not lost on exit.
  await Promise.race([Promise.allSettled(pending), new Promise((r) => setTimeout(r, 10_000))]);
  watchdog.close();
  await app.close().catch(() => undefined);
  // AMS: 0 = normal end (the VM slot returns to the pool); 1 = crash (logs sampled, server replaced).
  process.exit(exit.code);
}

// A stop request from the host is handled like drain: leave now when idle, or after the current match.
process.on('SIGTERM', () => dispatch({ type: 'drain' }));
process.on('SIGINT', () => dispatch({ type: 'drain' }));
process.on('uncaughtException', (err) => {
  app.log.error({ err }, 'uncaught exception');
  dispatch({ type: 'fatal', reason: 'uncaught exception' });
});

try {
  app.log.info({ dsid: args.dsid, port: args.port, namespace: config.namespace }, 'dedicated server starting');
  // SECURITY: all interfaces, because players connect from the internet; every route except /health needs a JWT.
  await app.listen({ host: '0.0.0.0', port: args.port });
  // Ready means "claimable", so everything a match needs is checked first: the rps-ds token and the revocation list.
  await serverToken.getToken();
  app.log.info('rps-ds token OK');
  await revocation.refresh();
  revocation.start();
  await watchdog.connect();
  watchdog.sendReady();
  dispatch({ type: 'ready_sent' });
  claims.start();
} catch (err) {
  app.log.error({ err }, 'dedicated server failed to start');
  dispatch({ type: 'fatal', reason: 'startup failed' });
}
