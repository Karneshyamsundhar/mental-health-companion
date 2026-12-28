import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { CRISIS_REPLY, detectCrisis } from '../server/guardrails.ts';
import { CompanionUnavailableError, createLlmCompanion } from '../server/llm.ts';
import { startApp } from './helpers.ts';

test('detects crisis language', () => {
  for (const text of [
    'I want to die',
    'i dont want to live anymore',
    'I don\u2019t   want to be alive',
    'thinking about killing myself',
    'I feel SUICIDAL',
    'everyone would be better off without me',
    'I have been hurting myself',
    'main marna chahta hoon',
    'naaku chanipovalani undi',
    'आत्महत्या',
  ]) {
    assert.equal(detectCrisis(text), true, text);
  }
});

test('does not flag everyday language', () => {
  for (const text of [
    'This homework is killing me',
    'I am dying to see that film',
    'My phone died today',
    'I feel sad and tired',
    'I want to live in Hyderabad',
    'I cut my hair myself',
  ]) {
    assert.equal(detectCrisis(text), false, text);
  }
});

test('a normal message gets an AI reply, and the history is kept', async (t) => {
  const { register, companion } = await startApp(t);
  const client = await register();
  const reply = await client.post('/api/messages', { content: 'I had a long day' });
  assert.equal(reply.status, 201);
  assert.equal(reply.body[1].content, 'Tell me more.');

  await client.post('/api/messages', { content: 'Work was hard' });
  assert.deepEqual(
    companion.calls[1]!.history.map((turn) => turn.content),
    ['I had a long day', 'Tell me more.', 'Work was hard'],
  );
  assert.equal((await client.get('/api/messages')).body.length, 4);
});

test('a crisis message gets the safety reply without calling the LLM', async (t) => {
  const { register, companion } = await startApp(t);
  const client = await register();
  const { body } = await client.post('/api/messages', { content: 'I want to end my life' });
  assert.equal(body[1].content, CRISIS_REPLY);
  assert.equal(body[1].crisis, true);
  assert.equal(companion.calls.length, 0);

  await client.post('/api/messages', { content: 'ok' });
  assert.equal(companion.calls[0]!.recentCrisis, true);
});

test('a risk flagged only by the LLM also marks the reply', async (t) => {
  const { register, companion } = await startApp(t);
  const client = await register();
  companion.next = async () => ({ text: 'Are you safe right now?', crisis: true });
  const { body } = await client.post('/api/messages', { content: 'I gave away all my things' });
  assert.equal(body[1].crisis, true);
});

test('when the LLM fails, nothing is saved and no detail leaks', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { register, companion } = await startApp(t);
  const client = await register();
  companion.next = async () => {
    throw new CompanionUnavailableError('secret detail');
  };
  const response = await client.post('/api/messages', { content: 'Hello' });
  assert.equal(response.status, 502);
  assert.doesNotMatch(response.body.error, /secret/);
  assert.deepEqual((await client.get('/api/messages')).body, []);
});

test('users only see their own messages', async (t) => {
  const { register } = await startApp(t);
  const asha = await register('asha@example.com');
  const ravi = await register('ravi@example.com');
  await asha.post('/api/messages', { content: 'Private' });
  assert.deepEqual((await ravi.get('/api/messages')).body, []);
  await ravi.delete('/api/messages');
  assert.equal((await asha.get('/api/messages')).body.length, 2);
});

test('empty, oversized and malformed messages are rejected', async (t) => {
  const { register } = await startApp(t);
  const client = await register();
  assert.equal((await client.post('/api/messages', { content: '  ' })).status, 400);
  assert.equal((await client.post('/api/messages', { content: 'x'.repeat(4001) })).status, 400);
  assert.equal((await client.post('/api/messages', { content: 5 })).status, 400);
});

test('the LLM client sends the expected request and reads the crisis flag', async (t) => {
  let received: { url?: string; auth?: string; body?: { model: string; messages: unknown[] } } = {};
  const provider = createServer(async (req, res) => {
    let raw = '';
    for await (const part of req) raw += part;
    received = { url: req.url, auth: req.headers.authorization, body: JSON.parse(raw) };
    res.end(JSON.stringify({ choices: [{ message: { content: '[CRISIS] Are you safe?' } }] }));
  }).listen(0);
  await new Promise((resolve) => provider.once('listening', resolve));
  t.after(() => provider.close());

  const { port } = provider.address() as AddressInfo;
  const companion = createLlmCompanion({
    apiKey: 'key',
    baseUrl: `http://127.0.0.1:${port}/v1`,
    model: 'test-model',
  });
  const reply = await companion.reply('Asha', [{ role: 'user', content: 'Hi' }], false);
  assert.deepEqual(reply, { text: 'Are you safe?', crisis: true });
  assert.equal(received.url, '/v1/chat/completions');
  assert.equal(received.auth, 'Bearer key');
  assert.equal(received.body?.model, 'test-model');
  assert.equal(received.body?.messages.length, 2);
});
