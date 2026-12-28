import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseCookie } from 'cookie';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { z } from 'zod';
import { hashPassword, verifyPassword } from './crypto.ts';
import { CRISIS_REPLY, HELPLINES, detectCrisis } from './guardrails.ts';
import { CompanionUnavailableError, type Companion } from './llm.ts';
import { SESSION_MS, type Store, type User } from './store.ts';

const COOKIE = 'session';
const HISTORY_FOR_LLM = 20;
const CRISIS_WINDOW = 6;

const credentials = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.').max(200)),
  password: z.string().min(8, 'Use at least 8 characters for the password.').max(200),
});
const registration = credentials.extend({
  name: z.string().trim().min(1, 'Enter your name.').max(80),
});
const messageBody = z.object({
  content: z.string().trim().min(1, 'Write a message first.').max(4000),
});
const moodBody = z.object({
  score: z.int().min(1).max(5),
  note: z.string().trim().max(500).default(''),
});
const moodQuery = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
  offset: z.coerce.number().int().min(-840).max(840).default(0),
});

interface Options {
  store: Store;
  companion: Companion;
  secureCookies?: boolean;
  trustProxy?: number;
  authLimit?: number;
}

export function createApp(options: Options) {
  const { store, companion, secureCookies = false, trustProxy = 0, authLimit = 10 } = options;
  const app = express();
  app.set('trust proxy', trustProxy);
  app.use(helmet());
  app.use(express.json({ limit: '32kb' }));
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // SameSite=Strict keeps other sites from sending the cookie, which prevents CSRF.
  const cookieOptions = {
    httpOnly: true,
    sameSite: 'strict',
    secure: secureCookies,
    path: '/',
  } as const;

  const limiter = (limit: number, error: string) =>
    rateLimit({
      windowMs: 60_000,
      limit,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error },
    });
  const limitAuth = limiter(authLimit, 'Too many attempts. Wait a minute and try again.');
  const limitChat = limiter(30, 'You are sending messages very fast. Wait a moment.');

  const tokenOf = (req: Request): string => parseCookie(req.headers.cookie ?? '')[COOKIE] ?? '';

  function startSession(req: Request, res: Response, user: User): void {
    const token = store.createSession(user.id, req.get('user-agent') ?? 'Unknown device');
    res.cookie(COOKIE, token, { ...cookieOptions, maxAge: SESSION_MS });
    res.json({ name: user.name, email: user.email });
  }

  // Public routes

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', demo: companion.demo });
  });

  app.get('/api/helplines', (_req, res) => {
    res.json(HELPLINES);
  });

  app.post('/api/auth/register', limitAuth, async (req, res) => {
    const { name, email, password } = registration.parse(req.body);
    const user = store.createUser(name, email, await hashPassword(password));
    if (!user) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    res.status(201);
    startSession(req, res, user);
  });

  // Compared against when the email is unknown, so both failures take the same time.
  const dummyHash = hashPassword('dummy');

  app.post('/api/auth/login', limitAuth, async (req, res) => {
    const { email, password } = credentials.parse(req.body);
    const user = store.findUserByEmail(email);
    const valid = await verifyPassword(password, user?.passwordHash ?? (await dummyHash));
    if (!user || !valid) {
      res.status(401).json({ error: 'Wrong email or password.' });
      return;
    }
    startSession(req, res, user);
  });

  // Everything below needs a session

  app.use('/api', (req, res, next) => {
    const user = store.findUserByToken(tokenOf(req));
    if (!user) {
      res.status(401).json({ error: 'Sign in to continue.' });
      return;
    }
    res.locals.user = user;
    next();
  });
  const userOf = (res: Response): User => res.locals.user as User;

  app.get('/api/auth/me', (_req, res) => {
    const { name, email } = userOf(res);
    res.json({ name, email });
  });

  app.post('/api/auth/logout', (req, res) => {
    store.deleteSession(tokenOf(req));
    res.clearCookie(COOKIE, cookieOptions).status(204).end();
  });

  app.get('/api/auth/sessions', (req, res) => {
    res.json(store.listSessions(userOf(res).id, tokenOf(req)));
  });

  app.delete('/api/auth/sessions', (req, res) => {
    store.deleteOtherSessions(userOf(res).id, tokenOf(req));
    res.status(204).end();
  });

  app.delete('/api/account', (_req, res) => {
    store.deleteUser(userOf(res).id);
    res.clearCookie(COOKIE, cookieOptions).status(204).end();
  });

  app.get('/api/messages', (_req, res) => {
    res.json(store.listMessages(userOf(res).id, 200));
  });

  app.post('/api/messages', limitChat, async (req, res) => {
    const { content } = messageBody.parse(req.body);
    const user = userOf(res);

    // The crisis path never waits for, or depends on, the LLM.
    if (detectCrisis(content)) {
      res.status(201).json(store.addExchange(user.id, content, CRISIS_REPLY, true));
      return;
    }

    const history = store.listMessages(user.id, HISTORY_FOR_LLM);
    const recentCrisis = history.slice(-CRISIS_WINDOW).some((message) => message.crisis);
    const reply = await companion.reply(
      user.name,
      [...history.map(({ role, content }) => ({ role, content })), { role: 'user', content }],
      recentCrisis,
    );
    res.status(201).json(store.addExchange(user.id, content, reply.text, reply.crisis));
  });

  app.delete('/api/messages', (_req, res) => {
    store.deleteMessages(userOf(res).id);
    res.status(204).end();
  });

  app.get('/api/moods', (req, res) => {
    const { days, offset } = moodQuery.parse(req.query);
    const { id } = userOf(res);
    res.json({ trend: store.moodTrend(id, days, offset), entries: store.listMoods(id, days) });
  });

  app.post('/api/moods', (req, res) => {
    const { score, note } = moodBody.parse(req.body);
    const mood = store.addMood(userOf(res).id, score, note || null);
    // A note can also contain crisis language.
    res.status(201).json({ ...mood, crisis: detectCrisis(note) });
  });

  app.delete('/api/moods/:id', (req, res) => {
    const deleted = store.deleteMood(userOf(res).id, Number(req.params.id) || 0);
    res.status(deleted ? 204 : 404).end();
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  // The built frontend, in production
  const dist = resolve(import.meta.dirname, '../dist');
  if (existsSync(dist)) app.use(express.static(dist));

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof z.ZodError) {
      res.status(400).json({ error: error.issues[0]?.message ?? 'Invalid request.' });
    } else if (error instanceof CompanionUnavailableError) {
      // Log the cause only. Never log what the person wrote.
      console.error(error.message, error.cause instanceof Error ? error.cause.message : '');
      res.status(502).json({
        error: 'I could not reply just now, and your message was not saved. Please try again.',
      });
    } else if (isClientError(error)) {
      res.status(error.status).json({ error: 'Invalid request.' });
    } else {
      console.error(error);
      res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
  });

  return app;
}

/** For example malformed JSON or a body that is too large, raised by express.json(). */
function isClientError(error: unknown): error is { status: number } {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' && status >= 400 && status < 500;
}
