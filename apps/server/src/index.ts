import { createServerTokenSource } from './ags/serverToken.js';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { remoteJwks } from './plugins/auth.js';

const config = loadConfig();
const app = buildApp({ logger: true }, { getKey: remoteJwks(config.baseUrl), namespace: config.namespace });
const serverToken = createServerTokenSource(config);

// AB_NAMESPACE is not a secret; logging it proves `--env-file` loaded the repo-root env file.
app.log.info({ namespace: config.namespace }, 'AGS namespace from env');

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
