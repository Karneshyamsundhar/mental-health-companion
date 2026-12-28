import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SESSION_MS } from '../server/store.ts';
import { PASSWORD, startApp } from './helpers.ts';

test('register signs in with a protected cookie', async (t) => {
  const { register } = await startApp(t);
  const client = await register();
  assert.match(client.setCookie, /HttpOnly/);
  assert.match(client.setCookie, /SameSite=Strict/);
  assert.deepEqual((await client.get('/api/auth/me')).body, {
    name: 'Asha',
    email: 'asha@example.com',
  });
});

test('registration is validated, and an email can be used once', async (t) => {
  const { register, newClient } = await startApp(t);
  await register();
  const attempt = (body: object) => newClient().post('/api/auth/register', body);
  const valid = { name: 'A', email: 'new@example.com', password: PASSWORD };
  assert.equal((await attempt({ ...valid, email: 'ASHA@example.com' })).status, 409);
  assert.equal((await attempt({ ...valid, password: 'short' })).status, 400);
  assert.equal((await attempt({ ...valid, email: 'nope' })).status, 400);
});

test('wrong password and unknown email get the same answer', async (t) => {
  const { register, newClient } = await startApp(t);
  await register();
  const wrong = await newClient().post('/api/auth/login', {
    email: 'asha@example.com',
    password: 'wrong password',
  });
  const unknown = await newClient().post('/api/auth/login', {
    email: 'nobody@example.com',
    password: PASSWORD,
  });
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong, unknown);
});

test('personal routes need a session', async (t) => {
  const { newClient } = await startApp(t);
  for (const path of ['/api/messages', '/api/moods', '/api/auth/me', '/api/auth/sessions']) {
    assert.equal((await newClient().get(path)).status, 401, path);
  }
});

test('logout ends the session on the server', async (t) => {
  const { register, newClient } = await startApp(t);
  const client = await register();
  const stolen = newClient();
  stolen.cookie = client.cookie;
  assert.equal((await client.post('/api/auth/logout')).status, 204);
  assert.equal((await stolen.get('/api/auth/me')).status, 401);
});

test('sessions expire', async (t) => {
  const { register } = await startApp(t);
  const client = await register();
  const start = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now: start + SESSION_MS - 60_000 });
  assert.equal((await client.get('/api/auth/me')).status, 200);
  t.mock.timers.setTime(start + SESSION_MS + 60_000);
  assert.equal((await client.get('/api/auth/me')).status, 401);
});

test('a user can list sessions and sign out other devices', async (t) => {
  const { register, newClient } = await startApp(t);
  const laptop = await register();
  const phone = newClient();
  await phone.post('/api/auth/login', { email: 'asha@example.com', password: PASSWORD });

  const sessions = (await phone.get('/api/auth/sessions')).body;
  assert.equal(sessions.length, 2);
  assert.equal(sessions.filter((s: { current: boolean }) => s.current).length, 1);

  await phone.delete('/api/auth/sessions');
  assert.equal((await laptop.get('/api/auth/me')).status, 401);
  assert.equal((await phone.get('/api/auth/me')).status, 200);
});

test('sign-in attempts are rate limited', async (t) => {
  const { newClient } = await startApp(t, { authLimit: 2 });
  const attempt = () =>
    newClient().post('/api/auth/login', { email: 'a@example.com', password: PASSWORD });
  assert.equal((await attempt()).status, 401);
  assert.equal((await attempt()).status, 401);
  assert.equal((await attempt()).status, 429);
});

test('deleting the account removes all its data', async (t) => {
  const { register, store } = await startApp(t);
  const client = await register();
  await client.post('/api/messages', { content: 'Hello' });
  await client.post('/api/moods', { score: 3 });
  assert.equal((await client.delete('/api/account')).status, 204);
  assert.equal((await client.get('/api/auth/me')).status, 401);
  assert.deepEqual(store.listMessages(1, 10), []);
  assert.deepEqual(store.listMoods(1, 365), []);
});
