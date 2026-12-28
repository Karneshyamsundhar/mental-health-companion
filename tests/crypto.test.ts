import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadConfig } from '../server/config.ts';
import { decrypt, encrypt, hashPassword, verifyPassword } from '../server/crypto.ts';
import { Store } from '../server/store.ts';

const key = randomBytes(32);

test('encryption round-trips and never repeats itself', () => {
  const first = encrypt('héllo 🙂', key, 'message:1');
  assert.equal(decrypt(first, key, 'message:1'), 'héllo 🙂');
  assert.notEqual(first, encrypt('héllo 🙂', key, 'message:1'));
});

test('decryption fails for a wrong key, another user, or changed data', () => {
  const sealed = encrypt('secret', key, 'message:1');
  const changed = Buffer.from(sealed, 'base64');
  changed[changed.length - 1]! ^= 1;
  assert.throws(() => decrypt(sealed, randomBytes(32), 'message:1'));
  assert.throws(() => decrypt(sealed, key, 'message:2'));
  assert.throws(() => decrypt(changed.toString('base64'), key, 'message:1'));
});

test('passwords are salted and verified', async () => {
  const hash = await hashPassword('password one');
  assert.notEqual(hash, await hashPassword('password one'));
  assert.equal(await verifyPassword('password one', hash), true);
  assert.equal(await verifyPassword('password two', hash), false);
});

test('messages, notes and tokens are unreadable in the database file', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'companion-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const store = new Store(join(dir, 'app.db'), key);
  const user = store.createUser('Asha', 'asha@example.com', 'hash')!;
  store.addExchange(user.id, 'PLAINTEXT-MESSAGE', 'PLAINTEXT-REPLY', false);
  store.addMood(user.id, 2, 'PLAINTEXT-NOTE');
  const token = store.createSession(user.id, 'test');

  const files = readdirSync(dir).map((name) => readFileSync(join(dir, name), 'latin1'));
  store.close();
  assert.ok(files.some((content) => content.includes('asha@example.com')));
  assert.ok(files.every((content) => !content.includes('PLAINTEXT')));
  assert.ok(files.every((content) => !content.includes(token)));
});

test('production refuses to start without a valid encryption key', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'companion-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const env = { NODE_ENV: 'production', DATABASE_PATH: join(dir, 'app.db') };
  assert.throws(() => loadConfig(env), /required/);
  assert.throws(() => loadConfig({ ...env, ENCRYPTION_KEY: 'too-short' }), /32 bytes/);
  assert.doesNotThrow(() => loadConfig({ ...env, ENCRYPTION_KEY: key.toString('base64') }));
});
