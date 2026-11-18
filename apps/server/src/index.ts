import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { AGS_CONFIG } from '@rps-arena/shared/ags-config';
import { TELEMETRY_EVENTS, TELEMETRY_SCHEMA_VERSION, type MatchResolvedPayload } from '@rps-arena/shared/telemetry-events';
import type { MatchResult } from '@rps-arena/shared/types';
import { createAgsClient } from './ags/agsClient.js';
import { createAgsFetch } from './ags/agsFetch.js';
import { createRevocationList } from './ags/revocationList.js';
import { createServerTokenSource } from './ags/serverToken.js';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { remoteJwks } from './plugins/auth.js';
import { createMatchService } from './services/match.js';
import { createEconomy } from './services/economy.js';
import { createProgression } from './services/progression.js';

// Node gives each of AGS's addresses only 250 ms to connect; slower handshakes then fail with ETIMEDOUT
// (reproduced through the dev proxy, 2026-11-18). Applies to fetch, JWKS, and every AGS call from this process.
setDefaultAutoSelectFamilyAttemptTimeout(2_000);

const config = loadConfig();
const serverToken = createServerTokenSource(config);
const ags = createAgsClient(createAgsFetch(config, serverToken), config.namespace);
const progression = createProgression(ags);
// SECURITY: revoked player tokens are refused within one refresh interval (ADR 005).
const revocation = createRevocationList(config, {
  refreshMs: config.revocationRefreshMs,
  onRefreshError: (err) => app.log.warn({ err }, 'revocation list refresh failed; keeping the last good list'),
});
const economy = createEconomy(ags);

// Side effects after the referee decides. Each one is best-effort: a failed notification never undoes a result.
function afterMatch(result: MatchResult, durationMs: number): void {
  const telemetry: MatchResolvedPayload = {
    schema_version: TELEMETRY_SCHEMA_VERSION,
    sessionId: result.sessionId,
    result: result.winnerUserId ? 'decisive' : 'draw',
    durationMs,
  };
  const effects = [
    // AGS: tells both players over Lobby; clients then fetch the result from this backend (polling is the fallback).
    ...Object.keys(result.moves).map((userId) => ags.notifyUser(userId, AGS_CONFIG.lobbyTopics.matchResolved, JSON.stringify({ sessionId: result.sessionId }))),
    ags.sendTelemetry([{ name: TELEMETRY_EVENTS.matchResolved, payload: { ...telemetry } }]),
    // AGS: stats are the event source; the leaderboard and achievements react to them without our code.
    // The win reward follows the same once-per-match guarantee as the stats.
    progression.apply(result).then((counted) => economy.rewardWinner(result, counted)),
  ];
  void Promise.allSettled(effects).then((outcomes) => {
    for (const outcome of outcomes) if (outcome.status === 'rejected') app.log.warn({ err: outcome.reason }, 'post-match side effect failed');
  });
}

const app = buildApp(
  { logger: true },
  {
    getKey: remoteJwks(config.baseUrl),
    namespace: config.namespace,
    revocation,
    matches: createMatchService({
      ags,
      onResolved: afterMatch,
      verifyEquippedSkin: (userId, sku) => economy.assertOwnsSkin(userId, sku),
      onRejected: (userId, code) => void progression.recordRejection(userId, code).catch((err: unknown) => app.log.warn({ err }, 'integrity record failed')),
    }),
  },
);

// AB_NAMESPACE is not a secret; logging it proves `--env-file` loaded the repo-root env file.
app.log.info({ namespace: config.namespace }, 'AGS namespace from env');

// Load the first revocation list before serving; until then the auth hook answers 503 (fail closed).
await revocation.refresh().then(
  () => app.log.info('revocation list loaded'),
  (err: unknown) => app.log.warn({ err }, 'revocation list unavailable at startup; retrying every refresh interval'),
);
revocation.start();

try {
  // SECURITY: loopback only, so other machines on the network cannot reach the dev backend.
  await app.listen({ port: config.port, host: 'localhost' });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

// Startup probe for the rps-backend credentials; logs the outcome, never the token.
serverToken.getToken().then(
  () => app.log.info('rps-backend token OK'),
  (err: unknown) => app.log.warn({ err }, 'rps-backend token request failed'),
);
