import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { TestContext } from 'node:test';
import { createApp } from '../server/app.ts';
import type { ChatTurn, Companion, Reply } from '../server/llm.ts';
import { Store } from '../server/store.ts';

export class FakeCompanion implements Companion {
  demo = false;
  calls: { history: ChatTurn[]; recentCrisis: boolean }[] = [];
  next: () => Promise<Reply> = async () => ({ text: 'Tell me more.', crisis: false });

  reply(_name: string, history: ChatTurn[], recentCrisis: boolean): Promise<Reply> {
    this.calls.push({ history, recentCrisis });
    return this.next();
  }
}

/** A minimal browser: it remembers the session cookie. */
export class Client {
  cookie = '';
  setCookie = '';
  private readonly base: string;

  constructor(base: string) {
    this.base = base;
  }

  async request(method: string, path: string, body?: unknown) {
    const response = await fetch(this.base + path, {
      method,
      headers: { 'Content-Type': 'application/json', Cookie: this.cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) {
      this.setCookie = setCookie;
      this.cookie = setCookie.split(';')[0]!;
    }
    const text = await response.text();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: response.status, body: (text ? JSON.parse(text) : null) as any };
  }

  get = (path: string) => this.request('GET', path);
  post = (path: string, body: unknown = {}) => this.request('POST', path, body);
  delete = (path: string) => this.request('DELETE', path);
}

export const PASSWORD = 'correct horse battery';

export async function startApp(t: TestContext, options: { authLimit?: number } = {}) {
  const store = new Store(':memory:', randomBytes(32));
  const companion = new FakeCompanion();
  const server = createApp({ store, companion, authLimit: 1000, ...options }).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
    store.close();
  });

  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const newClient = () => new Client(base);
  const register = async (email = 'asha@example.com') => {
    const client = newClient();
    await client.post('/api/auth/register', { name: 'Asha', email, password: PASSWORD });
    return client;
  };
  return { store, companion, newClient, register };
}
