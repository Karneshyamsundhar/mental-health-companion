import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startApp } from './helpers.ts';

test('moods are saved, listed and deleted', async (t) => {
  const { register } = await startApp(t);
  const client = await register();
  const created = await client.post('/api/moods', { score: 4, note: 'Good walk' });
  assert.equal(created.status, 201);
  assert.equal(created.body.crisis, false);

  const { body } = await client.get('/api/moods?days=7');
  assert.equal(body.entries[0].note, 'Good walk');
  assert.equal(body.trend[0].average, 4);

  assert.equal((await client.delete(`/api/moods/${created.body.id}`)).status, 204);
  assert.deepEqual((await client.get('/api/moods')).body, { trend: [], entries: [] });
});

test('scores outside 1 to 5 are rejected', async (t) => {
  const { register } = await startApp(t);
  const client = await register();
  for (const score of [0, 6, 2.5, '3', null]) {
    assert.equal((await client.post('/api/moods', { score })).status, 400, String(score));
  }
  assert.equal((await client.get('/api/moods?days=9999')).status, 400);
});

test('a note with crisis language is flagged', async (t) => {
  const { register } = await startApp(t);
  const client = await register();
  const { body } = await client.post('/api/moods', { score: 1, note: 'I want to die' });
  assert.equal(body.crisis, true);
});

test("users cannot delete each other's moods", async (t) => {
  const { register } = await startApp(t);
  const asha = await register('asha@example.com');
  const ravi = await register('ravi@example.com');
  const { body } = await asha.post('/api/moods', { score: 5 });
  assert.equal((await ravi.delete(`/api/moods/${body.id}`)).status, 404);
  assert.equal((await asha.get('/api/moods')).body.entries.length, 1);
});

test("the trend averages per day in the user's time zone", async (t) => {
  const { store } = await startApp(t);
  const user = store.createUser('Asha', 'asha@example.com', 'x')!;
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 10, 12) });
  store.addMood(user.id, 2, null, Date.UTC(2026, 0, 8, 10));
  store.addMood(user.id, 5, null, Date.UTC(2026, 0, 8, 11));
  store.addMood(user.id, 4, null, Date.UTC(2026, 0, 8, 20)); // 01:30 on 9 January in India

  assert.deepEqual(
    store.moodTrend(user.id, 7, 330).map((day) => ({ ...day })),
    [
      { day: '2026-01-08', average: 3.5, entries: 2 },
      { day: '2026-01-09', average: 4, entries: 1 },
    ],
  );
  assert.equal(store.moodTrend(user.id, 7, 0).length, 1);
  assert.equal(store.moodTrend(user.id, 1, 0).length, 0);
});
