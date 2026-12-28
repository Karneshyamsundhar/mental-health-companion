import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { createCompanion } from './llm.ts';
import { Store } from './store.ts';

const config = loadConfig();
const store = new Store(config.databasePath, config.encryptionKey);
const companion = createCompanion(config);
const app = createApp({
  store,
  companion,
  secureCookies: config.production,
  trustProxy: config.trustProxy,
});

const server = app.listen(config.port, () => {
  console.log(`Listening on http://localhost:${config.port}`);
  if (companion.demo) console.log('LLM_API_KEY is not set: chat uses fixed demo replies.');
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(() => {
      store.close();
      process.exit(0);
    });
    server.closeIdleConnections();
  });
}
