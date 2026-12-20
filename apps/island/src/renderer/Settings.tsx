import { useEffect, useState, type FormEvent } from 'react';
import type { AgentSetup } from '../shared/agent.ts';
import type { HusshApi, Startup } from '../shared/types.ts';

function AgentGuard({ api }: { api: HusshApi }) {
  const [setup, setSetup] = useState<AgentSetup>();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => void api.agentSetup().then(setSetup), [api]);

  const change = async (action: () => Promise<AgentSetup>) => {
    setError('');
    setAsking(false);
    try {
      setSetup(await action());
    } catch {
      setError('Hussh could not change the file. Is it open in another program, or read-only?');
    }
  };

  if (!setup) return null;
  return (
    <section aria-labelledby="agent-guard">
      <h2 id="agent-guard">Agent Guard</h2>
      <p className="small">Claude Code asks Hussh before it reads files or runs commands, and Hussh holds those that would show a secret.</p>
      {setup.problem && <p className="small bad" role="alert">{setup.problem}</p>}
      {!setup.problem && setup.installed && (
        <>
          <p className="small good">Installed for Claude Code.</p>
          <button type="button" className="secondary press" onClick={() => void change(api.removeAgent)}>Remove Agent Guard</button>
        </>
      )}
      {!setup.problem && !setup.installed && !asking && (
        <button type="button" className="primary press" onClick={() => setAsking(true)}>Install Agent Guard for Claude Code</button>
      )}
      {!setup.installed && asking && (
        <>
          <p className="small">
            This entry is added to <span className="path">{setup.settingsPath}</span>. Nothing else in it changes, and a copy of
            the file is saved first as <span className="path">{setup.backupPath}</span>.
          </p>
          <pre data-testid="addition">{setup.addition}</pre>
          <div className="buttons">
            <button type="button" className="primary press" onClick={() => void change(api.installAgent)}>Add to Claude Code</button>
            <button type="button" className="secondary press" onClick={() => setAsking(false)}>Cancel</button>
          </div>
        </>
      )}
      {error && <p role="alert" className="small bad">{error}</p>}
      {!asking && !setup.installed && (
        <details>
          <summary className="small">Add it yourself instead</summary>
          <p className="small">Put this in <span className="path">{setup.settingsPath}</span>, beside what is already there.</p>
          <pre>{setup.addition}</pre>
        </details>
      )}
    </section>
  );
}

function StartAtSignIn({ api }: { api: HusshApi }) {
  const [startup, setStartup] = useState<Startup>();
  useEffect(() => void api.startup().then(setStartup), [api]);
  if (!startup?.available) return null;
  return (
    <section aria-label="Startup">
      <label className="check">
        <input type="checkbox" checked={startup.on} onChange={(e) => void api.setStartup(e.target.checked).then(setStartup)} />
        Start Hussh when I sign in
      </label>
    </section>
  );
}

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
    <div className="settings">
    <form onSubmit={(e) => void submit(e)}>
      <h1>Connect to your security server</h1>
      <p className="small">Hussh works without it. Connected, it sends masked text and hashes, never your values.</p>
      <label>Server address<input required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://hussh.your-company.com" /></label>
      <label>Enrolment code<input required type="password" value={code} onChange={(e) => setCode(e.target.value)} /></label>
      <button type="submit" className="primary press">Register this laptop</button>
      <p role="status" className="small">{message}</p>
    </form>
      <AgentGuard api={api} />
      <StartAtSignIn api={api} />
    </div>
  );
}
