import { useEffect, useState } from 'react';

/**
 * The hosted demo serves these pages from an always-on static site, but its free API server
 * sleeps when idle. The page opens at once, and API calls wait here until the server is up.
 */
const RETRY_MS = 2_000;
const GIVE_UP_MS = 180_000;

async function isUp(): Promise<boolean> {
  try {
    const response = await fetch('/api/health', {
      cache: 'no-store',
      signal: AbortSignal.timeout(60_000),
    });
    // While the server starts, the host can answer with a page of its own.
    return response.ok && (await response.json()).status === 'ok';
  } catch {
    return false;
  }
}

async function wait(): Promise<void> {
  const start = Date.now();
  while (!(await isUp()) && Date.now() - start < GIVE_UP_MS) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
  }
}

export const serverReady = wait();

/** True once the server has taken noticeably long to answer. */
export function useWaking(): boolean {
  const [waking, setWaking] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaking(true), 1_000);
    void serverReady.then(() => {
      clearTimeout(timer);
      setWaking(false);
    });
    return () => clearTimeout(timer);
  }, []);
  return waking;
}
