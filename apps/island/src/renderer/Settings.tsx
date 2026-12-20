import { useEffect, useState, type FormEvent } from 'react';
import type { HusshApi } from '../shared/types.ts';

export function Settings({ api }: { api: HusshApi }) {
  const [url, setUrl] = useState('');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    void api.settings().then(({ serverUrl, registered }) => {
      setUrl(serverUrl);
      if (registered) setMessage('This laptop is registered.');
    });
  }, [api]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setMessage('Registering…');
    const result = await api.register(url, code);
    setCode('');
    setMessage(result.ok ? 'This laptop is registered.' : result.error);
  };

  return (
    <form className="settings" onSubmit={(e) => void submit(e)}>
      <h1>Connect to your security server</h1>
      <p className="small">Hussh works without it. Connected, it sends masked text and hashes, never your values.</p>
      <label>Server address<input required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://hussh.your-company.com" /></label>
      <label>Enrolment code<input required type="password" value={code} onChange={(e) => setCode(e.target.value)} /></label>
      <button type="submit" className="primary press">Register this laptop</button>
      <p role="status" className="small">{message}</p>
    </form>
  );
}
