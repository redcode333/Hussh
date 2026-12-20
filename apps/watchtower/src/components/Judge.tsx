import { useState } from 'react';
import type { JudgeProvider, JudgeSettings, JudgeTest } from '../api.ts';
import { useLoad, useSession } from '../hooks.ts';
import { Failure, Loaded, Switch } from './ui.tsx';

const PROVIDERS: [JudgeProvider, string][] = [
  ['gemini', 'Google Gemini'],
  ['openai', 'OpenAI-compatible (Groq, OpenRouter, LM Studio)'],
  ['anthropic', 'Anthropic'],
  ['ollama', 'Ollama'],
];

type Draft = Pick<JudgeSettings, 'provider' | 'model' | 'baseUrl' | 'enabled'>;

function Form({ loaded }: { loaded: JudgeSettings }) {
  const { api } = useSession();
  const [saved, setSaved] = useState(loaded);
  const [draft, setDraft] = useState<Draft>();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState<'save' | 'test'>();
  const [note, setNote] = useState<{ saved?: boolean; error?: string; test?: JudgeTest }>({});
  const value: Draft = draft ?? saved;
  const defaults = saved.defaults[value.provider];
  const moved = value.provider !== saved.provider || value.baseUrl !== saved.baseUrl;
  const changed = key !== '' || moved || value.model !== saved.model || value.enabled !== saved.enabled;

  const change = (next: Partial<Draft>) => {
    setDraft({ ...value, ...next });
    setNote({});
  };

  async function run(what: 'save' | 'test', task: () => Promise<void>) {
    setBusy(what);
    setNote({});
    try {
      await task();
    } catch (e) {
      setNote({ error: (e as Error).message });
    } finally {
      setBusy(undefined);
    }
  }

  /** A key left empty is kept by the server; null removes it. */
  const save = (apiKey: string | null | undefined) =>
    run('save', async () => {
      const { provider, model, baseUrl, enabled } = value;
      setSaved(await api.saveJudge({ provider, model, baseUrl, enabled, ...(apiKey === undefined ? {} : { apiKey }) }));
      setDraft(undefined);
      setKey('');
      setNote({ saved: true });
    });

  const test = () => run('test', async () => setNote({ test: await api.testJudge() }));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save(key || undefined);
      }}
      noValidate
    >
      <div className="fields">
        <label>
          Provider
          <select value={value.provider} onChange={(e) => change({ provider: e.target.value as JudgeProvider })}>
            {PROVIDERS.map(([id, name]) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          Model
          <input value={value.model} placeholder={defaults.model} onChange={(e) => change({ model: e.target.value })} />
        </label>
        <label>
          Base URL
          <input type="url" value={value.baseUrl} placeholder={defaults.baseUrl} onChange={(e) => change({ baseUrl: e.target.value })} />
        </label>
        {value.provider !== 'ollama' && (
          <label>
            API key
            <input
              type="password" autoComplete="off" value={key}
              placeholder={saved.apiKey === 'set' ? `••••${saved.apiKeyLast4} (saved)` : 'Not set'}
              onChange={(e) => {
                setKey(e.target.value);
                setNote({});
              }}
            />
          </label>
        )}
      </div>
      {saved.apiKey === 'set' && moved && !key && (
        <p className="muted">A new provider or address needs its key typed again: a saved key is only sent where it was saved for.</p>
      )}
      <div className="hold">
        <span>Enabled</span>
        <Switch label="Enabled" on={value.enabled} onChange={(enabled) => change({ enabled })} />
      </div>
      <div className="buttons">
        <button type="submit" className="button" disabled={busy !== undefined}>
          {busy === 'save' ? 'Saving…' : 'Save judge'}
        </button>
        <button type="button" className="button secondary" disabled={busy !== undefined || changed} onClick={() => void test()}>
          {busy === 'test' ? 'Testing…' : 'Test connection'}
        </button>
        {saved.apiKey === 'set' && !changed && (
          <button type="button" className="button quiet" disabled={busy !== undefined} onClick={() => void save(null)}>
            Remove key
          </button>
        )}
        {changed && <span className="muted">Save before testing.</span>}
      </div>
      {note.saved && <p className="result" role="status">Saved.</p>}
      {note.test?.ok && <p className="result" role="status">Connected: {note.test.model} answered in {note.test.ms} ms.</p>}
      {note.test && !note.test.ok && <Failure message={note.test.error} />}
      {note.error && <Failure message={note.error} />}
    </form>
  );
}

export function Judge() {
  const load = useLoad((api) => api.judge());
  return <Loaded load={load}>{(settings) => <Form loaded={settings} />}</Loaded>;
}
