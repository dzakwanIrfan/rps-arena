import { buildApp } from './app.js';

// `||` rather than `??`: an empty or invalid PORT must fall back to 3001, not to Fastify's random port 0.
const port = Number(process.env.PORT) || 3001;
const app = buildApp({ logger: true });

// AB_NAMESPACE is not a secret; logging it proves `--env-file` loaded the repo-root env file.
app.log.info({ namespace: process.env.AB_NAMESPACE ?? '(unset)' }, 'AGS namespace from env');

try {
  // SECURITY: loopback only, so other machines on the network cannot reach the dev backend.
  await app.listen({ port, host: 'localhost' });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
