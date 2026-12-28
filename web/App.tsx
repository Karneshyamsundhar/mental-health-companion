import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { type Account, type Helpline, api, setSignedOutHandler } from './api.ts';
import { AccountPage } from './AccountPage.tsx';
import { AuthForm } from './AuthForm.tsx';
import { Chat } from './Chat.tsx';
import { Helplines } from './Helplines.tsx';

// The chart library is large, so it loads only when the dashboard opens.
const MoodDashboard = lazy(() => import('./MoodDashboard.tsx'));

const TABS = ['Chat', 'Mood', 'Account'] as const;
type Tab = (typeof TABS)[number];

export function App() {
  const [account, setAccount] = useState<Account | null>();
  const [helplines, setHelplines] = useState<Helpline[]>([]);
  const [tab, setTab] = useState<Tab>('Chat');
  const help = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    setSignedOutHandler(() => setAccount(null));
    api.me().then(setAccount, () => setAccount(null));
    api.helplines().then(setHelplines, () => {});
  }, []);

  const signedIn = (next: Account) => {
    setTab('Chat');
    setAccount(next);
  };

  return (
    <>
      <header className="topbar">
        <strong>Companion</strong>
        {account && (
          <nav aria-label="Main">
            {TABS.map((name) => (
              <button
                key={name}
                className="tab"
                aria-current={tab === name ? 'page' : undefined}
                onClick={() => setTab(name)}
              >
                {name}
              </button>
            ))}
          </nav>
        )}
        <button className="help" onClick={() => help.current?.showModal()}>
          Get help now
        </button>
      </header>

      <main>
        {account === undefined && <p>Loading…</p>}
        {account === null && <AuthForm onSignedIn={signedIn} />}
        {account && tab === 'Chat' && <Chat name={account.name} helplines={helplines} />}
        {account && tab === 'Mood' && (
          <Suspense fallback={<p>Loading…</p>}>
            <MoodDashboard helplines={helplines} />
          </Suspense>
        )}
        {account && tab === 'Account' && (
          <AccountPage account={account} onSignedOut={() => setAccount(null)} />
        )}
      </main>

      <dialog ref={help} aria-labelledby="help-title">
        <h2 id="help-title">Talk to someone now</h2>
        <p>If you or someone else is in danger, call your local emergency number.</p>
        <Helplines items={helplines} />
        <form method="dialog">
          <button className="secondary">Close</button>
        </form>
      </dialog>
    </>
  );
}
