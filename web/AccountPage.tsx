import { useCallback, useEffect, useState } from 'react';
import { type Account, type SessionInfo, api, messageOf } from './api.ts';

interface Props {
  account: Account;
  onSignedOut: () => void;
}

export function AccountPage({ account, onSignedOut }: Props) {
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [status, setStatus] = useState('');

  const loadSessions = useCallback(async () => setSessions(await api.sessions()), []);

  async function run(action: () => Promise<unknown>, done = '') {
    try {
      await action();
      setStatus(done);
    } catch (error) {
      setStatus(messageOf(error));
    }
  }

  useEffect(() => {
    void run(loadSessions);
  }, [loadSessions]);

  return (
    <div className="account">
      <section className="panel">
        <h2>{account.name}</h2>
        <p>{account.email}</p>
        <button
          className="secondary"
          onClick={() => run(() => api.logout().then(onSignedOut))}
        >
          Sign out
        </button>
      </section>

      <section className="panel">
        <h2>Where you are signed in</h2>
        <ul className="entries">
          {sessions.map((session, index) => (
            <li key={index}>
              <div>
                <strong>{session.current ? 'This device' : 'Another device'}</strong>
                <small>
                  {session.userAgent}. Signed in {new Date(session.createdAt).toLocaleString()}
                </small>
              </div>
            </li>
          ))}
        </ul>
        {sessions.length > 1 && (
          <button
            className="secondary"
            onClick={() =>
              run(() => api.signOutOthers().then(loadSessions), 'Other devices are signed out.')
            }
          >
            Sign out other devices
          </button>
        )}
      </section>

      <section className="panel">
        <h2>Your data</h2>
        <p>
          Messages and mood notes are encrypted before they are stored. To write replies, the server
          sends recent messages to the AI provider.
        </p>
        <div className="actions">
          <ConfirmButton
            label="Delete chat history"
            onConfirm={() => run(api.clearMessages, 'Chat history deleted.')}
          />
          <ConfirmButton
            label="Delete account and all data"
            onConfirm={() => run(() => api.deleteAccount().then(onSignedOut))}
          />
        </div>
      </section>
      <p role="status">{status}</p>
    </div>
  );
}

function ConfirmButton({ label, onConfirm }: { label: string; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button className="secondary" onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  }
  return (
    <span className="actions">
      <button
        className="danger"
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        {label} permanently
      </button>
      <button className="link" onClick={() => setAsking(false)}>
        Cancel
      </button>
    </span>
  );
}
