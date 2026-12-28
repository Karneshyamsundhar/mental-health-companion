import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { decrypt, encrypt, hashToken, newToken } from './crypto.ts';

export const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface User {
  id: number;
  name: string;
  email: string;
}

export interface Message {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  crisis: boolean;
  createdAt: number;
}

export interface Mood {
  id: number;
  score: number;
  note: string | null;
  createdAt: number;
}

export interface MoodDay {
  day: string;
  average: number;
  entries: number;
}

export interface SessionInfo {
  userAgent: string;
  createdAt: number;
  current: boolean;
}

/** All SQL lives here. Every query on personal data is scoped by user id. */
export class Store {
  private readonly db: DatabaseSync;
  private readonly key: Buffer;

  constructor(path: string, key: Buffer) {
    this.key = key;
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;');
    this.db.exec(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  }

  close(): void {
    this.db.close();
  }

  // Users

  /** Returns null when the email is already registered. */
  createUser(name: string, email: string, passwordHash: string): User | null {
    const row = this.db
      .prepare(
        `INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (email) DO NOTHING RETURNING id`,
      )
      .get(name, email, passwordHash, Date.now()) as { id: number } | undefined;
    return row ? { id: row.id, name, email } : null;
  }

  findUserByEmail(email: string): (User & { passwordHash: string }) | undefined {
    return this.db
      .prepare('SELECT id, name, email, password_hash AS passwordHash FROM users WHERE email = ?')
      .get(email) as (User & { passwordHash: string }) | undefined;
  }

  deleteUser(userId: number): void {
    this.db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  }

  // Sessions

  createSession(userId: number, userAgent: string): string {
    const now = Date.now();
    const token = newToken();
    this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
    this.db
      .prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?)')
      .run(hashToken(token), userId, userAgent.slice(0, 300), now, now + SESSION_MS);
    return token;
  }

  findUserByToken(token: string): User | undefined {
    return this.db
      .prepare(
        `SELECT u.id, u.name, u.email FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ?`,
      )
      .get(hashToken(token), Date.now()) as User | undefined;
  }

  listSessions(userId: number, currentToken: string): SessionInfo[] {
    const rows = this.db
      .prepare(
        `SELECT user_agent AS userAgent, created_at AS createdAt, token_hash = ? AS current
         FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC`,
      )
      .all(hashToken(currentToken), userId, Date.now()) as unknown as SessionInfo[];
    return rows.map((row) => ({ ...row, current: Boolean(row.current) }));
  }

  deleteSession(token: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }

  deleteOtherSessions(userId: number, currentToken: string): void {
    this.db
      .prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?')
      .run(userId, hashToken(currentToken));
  }

  // Messages

  listMessages(userId: number, limit: number): Message[] {
    const rows = this.db
      .prepare(
        `SELECT id, role, content_enc, crisis, created_at FROM messages
         WHERE user_id = ? ORDER BY id DESC LIMIT ?`,
      )
      .all(userId, limit) as unknown as {
      id: number;
      role: Message['role'];
      content_enc: string;
      crisis: number;
      created_at: number;
    }[];
    return rows.reverse().map((row) => ({
      id: row.id,
      role: row.role,
      content: decrypt(row.content_enc, this.key, `message:${userId}`),
      crisis: row.crisis === 1,
      createdAt: row.created_at,
    }));
  }

  /** Saves a message and its reply together, so the history never has one without the other. */
  addExchange(userId: number, question: string, reply: string, crisis: boolean): Message[] {
    const insert = this.db.prepare(
      `INSERT INTO messages (user_id, role, content_enc, crisis, created_at)
       VALUES (?, ?, ?, ?, ?) RETURNING id`,
    );
    const add = (role: Message['role'], content: string): Message => {
      const createdAt = Date.now();
      const sealed = encrypt(content, this.key, `message:${userId}`);
      const { id } = insert.get(userId, role, sealed, Number(crisis), createdAt) as { id: number };
      return { id, role, content, crisis, createdAt };
    };
    this.db.exec('BEGIN');
    try {
      const messages = [add('user', question), add('assistant', reply)];
      this.db.exec('COMMIT');
      return messages;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  deleteMessages(userId: number): void {
    this.db.prepare('DELETE FROM messages WHERE user_id = ?').run(userId);
  }

  // Moods

  addMood(userId: number, score: number, note: string | null, createdAt = Date.now()): Mood {
    const sealed = note ? encrypt(note, this.key, `mood:${userId}`) : null;
    const { id } = this.db
      .prepare(
        `INSERT INTO moods (user_id, score, note_enc, created_at) VALUES (?, ?, ?, ?) RETURNING id`,
      )
      .get(userId, score, sealed, createdAt) as { id: number };
    return { id, score, note, createdAt };
  }

  listMoods(userId: number, days: number): Mood[] {
    const rows = this.db
      .prepare(
        `SELECT id, score, note_enc, created_at FROM moods
         WHERE user_id = ? AND created_at > ? ORDER BY created_at DESC, id DESC`,
      )
      .all(userId, Date.now() - days * DAY_MS) as unknown as {
      id: number;
      score: number;
      note_enc: string | null;
      created_at: number;
    }[];
    return rows.map((row) => ({
      id: row.id,
      score: row.score,
      note: row.note_enc ? decrypt(row.note_enc, this.key, `mood:${userId}`) : null,
      createdAt: row.created_at,
    }));
  }

  /** Average score per calendar day in the user's time zone (minutes east of UTC). */
  moodTrend(userId: number, days: number, offsetMinutes: number): MoodDay[] {
    return this.db
      .prepare(
        `SELECT date(created_at / 1000 + ?, 'unixepoch') AS day,
                round(avg(score), 2) AS average,
                count(*) AS entries
         FROM moods WHERE user_id = ? AND created_at > ?
         GROUP BY day ORDER BY day`,
      )
      .all(offsetMinutes * 60, userId, Date.now() - days * DAY_MS) as unknown as MoodDay[];
  }

  deleteMood(userId: number, moodId: number): boolean {
    return (
      this.db.prepare('DELETE FROM moods WHERE id = ? AND user_id = ?').run(moodId, userId)
        .changes > 0
    );
  }
}
