import { type FormEvent, useState } from 'react';
import { type Account, api, messageOf } from './api.ts';

export function AuthForm({ onSignedIn }: { onSignedIn: (account: Account) => void }) {
  const [registering, setRegistering] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      onSignedIn(await (registering ? api.register(values) : api.login(values)));
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  }

  return (
    <div className="welcome">
      <section>
        <h1>A quiet place to say how you are.</h1>
        <p>Talk things through with an AI companion, and see how your mood changes over time.</p>
        <p>
          It is not a therapist and cannot replace one. If you need help right now, use the button
          at the top of the page.
        </p>
      </section>
      <form className="panel" onSubmit={submit}>
        <h2>{registering ? 'Create an account' : 'Sign in'}</h2>
        {registering && (
          <label>
            Name
            <input name="name" autoComplete="given-name" maxLength={80} required />
          </label>
        )}
        <label>
          Email
          <input name="email" type="email" autoComplete="email" required />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete={registering ? 'new-password' : 'current-password'}
            minLength={8}
            required
          />
          {registering && <small>At least 8 characters</small>}
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button disabled={busy}>
          {busy ? 'One moment…' : registering ? 'Create account' : 'Sign in'}
        </button>
        <button
          type="button"
          className="link"
          onClick={() => {
            setRegistering(!registering);
            setError('');
          }}
        >
          {registering ? 'I already have an account' : 'Create an account'}
        </button>
      </form>
    </div>
  );
}
