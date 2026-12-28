import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface Config {
  port: number;
  production: boolean;
  trustProxy: number;
  databasePath: string;
  encryptionKey: Buffer;
  llm: { apiKey: string; baseUrl: string; model: string };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === 'production';
  const databasePath = env.DATABASE_PATH || 'data/app.db';
  mkdirSync(dirname(databasePath), { recursive: true });
  return {
    port: Number(env.PORT || 3000),
    production,
    trustProxy: Number(env.TRUST_PROXY || 0),
    databasePath,
    encryptionKey: loadKey(env.ENCRYPTION_KEY, production, dirname(databasePath)),
    llm: {
      apiKey: env.LLM_API_KEY || '',
      baseUrl: env.LLM_BASE_URL || 'https://api.openai.com/v1',
      model: env.LLM_MODEL || 'gpt-4o-mini',
    },
  };
}

function loadKey(value: string | undefined, production: boolean, dataDir: string): Buffer {
  if (value) return parseKey(value);
  if (production) throw new Error('ENCRYPTION_KEY is required in production.');

  // Development only: create a key once and reuse it, so saved data stays readable.
  const file = join(dataDir, 'dev.key');
  if (!existsSync(file)) {
    writeFileSync(file, randomBytes(32).toString('base64'), { mode: 0o600 });
  }
  return parseKey(readFileSync(file, 'utf8'));
}

function parseKey(value: string): Buffer {
  const key = Buffer.from(value.trim(), 'base64');
  if (key.length !== 32) throw new Error('ENCRYPTION_KEY must be 32 bytes, base64-encoded.');
  return key;
}
