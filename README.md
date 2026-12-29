# AI-Powered Mental Health Companion

A web app for talking things through with an AI companion and tracking your mood, with guardrails that notice crisis language and show helplines.

> This is a portfolio project, not a medical product. It is not a substitute for professional care. If you need help now, in India call Tele MANAS on **14416**, or find a helpline in your country at [findahelpline.com](https://findahelpline.com).

**Live demo:** https://mental-health-companion-app-nwqe.onrender.com

The page opens at once. Its free server sleeps when idle, so the first action can take up to a minute. Its data is cleared on restart, so use a throwaway account and do not enter anything personal.

**Stack:** React, TypeScript, Node.js, Express, SQL (SQLite), LLM API, Recharts, Docker, GitHub Actions

## Screenshots

| Chat (demo mode) | Crisis guardrail |
|---|---|
| ![A chat conversation](docs/chat.png) | ![A crisis message answered with a safety reply and helplines](docs/crisis.png) |

| Mood dashboard | Sign in |
|---|---|
| ![A 30-day mood trend chart, with sample data](docs/mood.png) | ![The sign-in page](docs/welcome.png) |

## Features

- **AI conversations** through any OpenAI-compatible API
- **Crisis guardrails** that work even when the LLM is down
- **Mood dashboard** with a trend chart over 7, 30 or 90 days
- **Secure accounts**: hashed passwords, sessions you can review and revoke, full data deletion
- **Encrypted storage** for messages and mood notes

## Run it

You need Node.js 22.18 or later.

```bash
npm install
npm run dev
```

Open the address that Vite prints. Without an API key the chat runs in demo mode with fixed replies. For AI replies, copy `.env.example` to `.env` and set `LLM_API_KEY`.

With Docker:

```bash
docker build -t companion .
docker run -p 3000:3000 -v companion-data:/app/data \
  -e ENCRYPTION_KEY="your-key-from-openssl-rand-base64-32" -e LLM_API_KEY=your-key companion
```

Then open port 3000 in your browser. In production the session cookie is only sent over HTTPS, so put the app behind an HTTPS host.

## How the guardrails work

```mermaid
flowchart TD
  A[Message] --> B{Crisis phrase?}
  B -- Yes --> C[Fixed safety reply and helplines]
  B -- No --> D[LLM with safety instructions]
  D --> E{Did the LLM flag risk?}
  E -- Yes --> F[Reply and helplines]
  E -- No --> G[Reply]
```

1. A phrase check in English, Hindi and Telugu runs first. A match skips the LLM, so the safety reply is instant and predictable.
2. The LLM is told to flag risk that the phrase check missed.
3. After a crisis message, the LLM is told to keep checking on the person's safety.
4. A "Get help now" button is on every page, signed in or not.

The check prefers false alarms to misses, but **phrase matching cannot catch everything**, and it has not been clinically reviewed. A real product would need that review.

## Security

| Area | Approach |
|---|---|
| Passwords | scrypt with a random salt |
| Sessions | Random token in an `HttpOnly`, `SameSite=Strict` cookie; only its hash is stored; expires after 7 days |
| Messages and notes | AES-256-GCM, tied to the user, so rows cannot be swapped between accounts |
| Abuse | Rate limits on sign-in and chat |
| Logs | Message text is never logged |

Mood scores, names and emails are **not** encrypted; SQL needs the scores to calculate averages. The server holds the encryption key, so this is not end-to-end encryption. Recent messages are sent to the LLM provider to write replies.

## Tests

```bash
npm test
```

The API and session tests start the real server on a temporary port with an in-memory database.

## Structure

```
db/schema.sql         Tables and indexes
server/app.ts         Routes, sessions, validation
server/guardrails.ts  Crisis detection and helplines
server/llm.ts         LLM client and safety prompt
server/store.ts       SQL queries and encryption
web/                  React frontend
tests/                API, session, guardrail and encryption tests
```
