import { useState } from 'react';
import type { Api } from '../api.ts';
import { Failure, Owl } from '../components/ui.tsx';

export function Login({ api, onSignedIn }: { api: Api; onSignedIn: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await api.login(password);
      onSignedIn();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <main className="login">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Owl size={56} />
        <h1>Hussh Watchtower</h1>
        <label>
          Admin password
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        </label>
        <button type="submit" className="button" disabled={busy || !password}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        {error && <Failure message={error} />}
      </form>
    </main>
  );
}
