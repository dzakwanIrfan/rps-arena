import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { createAgsClient } from './ags/agsClient.js';
import { createAgsFetch } from './ags/agsFetch.js';
import { createRevocationList } from './ags/revocationList.js';
import { createServerTokenSource } from './ags/serverToken.js';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { remoteJwks } from './plugins/auth.js';
import { createAfterMatch, createRematchEffects } from './services/afterMatch.js';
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

// Side effects after the referee decides (stats, reward, notifications, telemetry), shared with the AMS server.
const afterMatch = createAfterMatch({ ags, progression, economy, warn: (err, msg) => app.log.warn({ err }, msg) });
// ADR 012: Lobby notifications and telemetry for rematch offers.
const rematchEffects = createRematchEffects({ ags, warn: (err, msg) => app.log.warn({ err }, msg) });
const matches = createMatchService({
  ags,
  onResolved: (result, durationMs) => void afterMatch(result, durationMs),
  verifyEquippedSkin: (userId, sku) => economy.assertOwnsSkin(userId, sku),
  onRejected: (userId, code) => void progression.recordRejection(userId, code).catch((err: unknown) => app.log.warn({ err }, 'integrity record failed')),
  onRematchEvent: rematchEffects,
});
// Finished sessions leave memory once nobody has asked about them for 15 minutes.
const SWEEP_IDLE_MS = 15 * 60_000;
setInterval(() => matches.sweep(SWEEP_IDLE_MS), 60_000).unref();

const app = buildApp(
  { logger: true },
  {
    getKey: remoteJwks(config.baseUrl),
    namespace: config.namespace,
    revocation,
    matches,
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
