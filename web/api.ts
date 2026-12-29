import type { Helpline } from '../server/guardrails.ts';
import type { Message, Mood, MoodDay, SessionInfo } from '../server/store.ts';
import { serverReady } from './server-status.ts';

export type { Helpline, Message, Mood, MoodDay, SessionInfo };

export interface Account {
  name: string;
  email: string;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

let onSignedOut = () => {};
export function setSignedOutHandler(handler: () => void): void {
  onSignedOut = handler;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  await serverReady;
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0);
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/')) onSignedOut();
    throw new ApiError(data?.error ?? 'Something went wrong. Please try again.', response.status);
  }
  return data as T;
}

export const api = {
  health: () => request<{ demo: boolean }>('GET', '/health'),
  helplines: () => request<Helpline[]>('GET', '/helplines'),
  me: () => request<Account>('GET', '/auth/me'),
  register: (body: object) => request<Account>('POST', '/auth/register', body),
  login: (body: object) => request<Account>('POST', '/auth/login', body),
  logout: () => request<void>('POST', '/auth/logout'),
  sessions: () => request<SessionInfo[]>('GET', '/auth/sessions'),
  signOutOthers: () => request<void>('DELETE', '/auth/sessions'),
  deleteAccount: () => request<void>('DELETE', '/account'),
  messages: () => request<Message[]>('GET', '/messages'),
  send: (content: string) => request<Message[]>('POST', '/messages', { content }),
  clearMessages: () => request<void>('DELETE', '/messages'),
  moods: (days: number) =>
    request<{ trend: MoodDay[]; entries: Mood[] }>(
      'GET',
      `/moods?days=${days}&offset=${-new Date().getTimezoneOffset()}`,
    ),
  addMood: (score: number, note: string) =>
    request<Mood & { crisis: boolean }>('POST', '/moods', { score, note }),
  deleteMood: (id: number) => request<void>('DELETE', `/moods/${id}`),
};

export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'Something went wrong. Please try again.';
