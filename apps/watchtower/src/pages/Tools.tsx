import { useState } from 'react';
import type { TrustEntry } from '../api.ts';
import { Failure, Loaded, PageTitle, Panel } from '../components/ui.tsx';
import { useLoad, useSession } from '../hooks.ts';

const BLANK: TrustEntry = {
  match: '', name: '', trainsOnInputs: 'unknown', retention: 'unknown', enterpriseTier: 'unknown',
  accountType: 'unknown', exposure: 1, source: 'unknown', checkedAt: 'unknown',
};

const TEXT: [keyof TrustEntry, string][] = [
  ['match', 'Site or app name'], ['name', 'Name'], ['retention', 'Retention'], ['enterpriseTier', 'Enterprise plan'],
  ['source', 'Where this was checked'], ['checkedAt', 'Checked on'],
];
const CHOICES: [keyof TrustEntry, string, [string, string][]][] = [
  ['trainsOnInputs', 'Trains on inputs', [['unknown', 'Unknown'], ['yes', 'Yes'], ['no', 'No']]],
  ['accountType', 'Account', [['unknown', 'Unknown'], ['company', 'Company'], ['consumer', 'Consumer'], ['personal', 'Personal']]],
  ['exposure', 'Exposure', [['1', '1.0 · personal or unknown'], ['0.7', '0.7 · consumer with opt-out'], ['0.4', '0.4 · company, no training']]],
];

/** A row keeps its own key, so that adding or removing one does not move what is typed. */
interface Row {
  key: number;
  entry: TrustEntry;
}
const rows = (entries: TrustEntry[]): Row[] => entries.map((entry, key) => ({ key, entry }));

function Editor({ saved }: { saved: TrustEntry[] }) {
  const { api, refresh } = useSession();
  const [draft, setDraft] = useState<Row[]>();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ error?: string; saved?: boolean }>({});
  const list = draft ?? rows(saved);

  const change = (next: Row[]) => {
    setDraft(next);
    setNote({});
  };
  const edit = (key: number, field: keyof TrustEntry, value: string) =>
    change(list.map((row) => (row.key === key ? { key, entry: { ...row.entry, [field]: field === 'exposure' ? Number(value) : value } } : row)));
  const add = () => change([{ key: Math.max(-1, ...list.map((r) => r.key)) + 1, entry: { ...BLANK } }, ...list]);

  const save = async () => {
    setBusy(true);
    setNote({});
    try {
      await api.saveTrust(list.map((r) => r.entry));
      setDraft(undefined);
      setNote({ saved: true });
      refresh();
    } catch (e) {
      setNote({ error: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {list.length === 0 && <p className="muted">The registry is empty.</p>}
      {list.map(({ key, entry }) => (
        <fieldset key={key} aria-label={entry.match || 'New tool'}>
          <legend>{entry.match || 'New tool'}</legend>
          <div className="fields">
            {TEXT.map(([field, label]) => (
              <label key={field}>
                {label}
                <input value={entry[field]} onChange={(e) => edit(key, field, e.target.value)} />
              </label>
            ))}
            {CHOICES.map(([field, label, options]) => (
              <label key={field}>
                {label}
                <select value={String(entry[field])} onChange={(e) => edit(key, field, e.target.value)}>
                  {options.map(([value, name]) => (
                    <option key={value} value={value}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <button type="button" className="button quiet" onClick={() => change(list.filter((r) => r.key !== key))}>
              Remove
            </button>
          </div>
        </fieldset>
      ))}
      <div className="buttons sticky">
        <button type="submit" className="button" disabled={busy || list.some((r) => !r.entry.match.trim() || !r.entry.name.trim())}>
          {busy ? 'Saving…' : 'Save registry'}
        </button>
        <button type="button" className="button secondary" onClick={add}>
          Add a tool
        </button>
        {note.saved && <span className="result" role="status">Saved. Laptops pick it up within 5 minutes.</span>}
      </div>
      {note.error && <Failure message={note.error} />}
    </form>
  );
}

export function Tools() {
  const load = useLoad((api) => api.trust());
  return (
    <>
      <PageTitle title="AI tools">
        What each tool does with what it is sent. Nothing here is checked for you: leave a field unknown until you have checked it.
      </PageTitle>
      <Panel label="Trust registry">
        <Loaded load={load}>{(entries) => <Editor saved={entries} />}</Loaded>
      </Panel>
    </>
  );
}
