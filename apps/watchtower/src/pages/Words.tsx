import { useState } from 'react';
import type { CompanyWords, TermCategory, WordInput } from '../api.ts';
import { Failure, Loaded, PageTitle, Panel } from '../components/ui.tsx';
import { useLoad, useSession } from '../hooks.ts';
import { parseTerms } from '../terms.ts';
import { plural } from '../words.ts';

const CATEGORIES: [TermCategory, string][] = [['customer', 'Customer'], ['project', 'Project'], ['codename', 'Codename'], ['person', 'Person']];
const NAMES = Object.fromEntries(CATEGORIES) as Record<TermCategory, string>;

function Adder() {
  const { api, refresh } = useSession();
  const [text, setText] = useState('');
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ added?: string; error?: string }>({});

  const add = async (terms: WordInput[]): Promise<boolean> => {
    if (terms.length === 0) return false;
    setBusy(true);
    setNote({});
    try {
      const { added, skipped } = await api.addWords(terms);
      const left = skipped.length ? ` Not added (needs 3 letters or more, at most 3 words): ${skipped.join(', ')}` : '';
      setNote({ added: `Added ${added}.${left}` });
      refresh();
      return true;
    } catch (e) {
      setNote({ error: (e as Error).message });
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void add(parseTerms(text, (category || null) as TermCategory | null)).then((done) => done && setText(''));
      }}
    >
      <div className="fields">
        <label className="wide">
          Terms, one per line
          <textarea rows={5} value={text} placeholder={'Northwind Labs, customer\nProject Falcon'} onChange={(e) => setText(e.target.value)} />
        </label>
        <label>
          Category for these
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">None</option>
            {CATEGORIES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label>
          Add from a CSV file
          <input
            type="file" accept=".csv,.txt,text/csv,text/plain" disabled={busy}
            onChange={(e) => {
              const input = e.target;
              const file = input.files?.[0];
              if (file) void file.text().then((content) => add(parseTerms(content, (category || null) as TermCategory | null))).then(() => (input.value = ''));
            }}
          />
        </label>
      </div>
      <p className="muted">A line can name its own category after a comma: customer, project, codename or person.</p>
      <div className="buttons">
        <button type="submit" className="button" disabled={busy || !text.trim()}>{busy ? 'Adding…' : 'Add terms'}</button>
      </div>
      {note.added && <p className="result" role="status">{note.added}</p>}
      {note.error && <Failure message={note.error} />}
    </form>
  );
}

function List({ words }: { words: CompanyWords }) {
  const { api, refresh } = useSession();
  const [error, setError] = useState('');
  if (words.terms.length === 0) return <p className="muted">No company words yet.</p>;
  return (
    <>
      <p className="muted">
        {plural(words.terms.length, 'term')}. Last updated {new Date(words.updatedAt!).toLocaleString()}. Laptops pick up a change within 5 minutes.
      </p>
      {error && <Failure message={error} />}
      <table>
        <thead>
          <tr><th>Term</th><th>Category</th><th><span className="sr-only">Remove</span></th></tr>
        </thead>
        <tbody>
          {words.terms.map((t) => (
            <tr key={t.term}>
              <td>{t.term}</td>
              <td>{t.category ? NAMES[t.category] : '—'}</td>
              <td>
                <button
                  type="button" className="button quiet" aria-label={`Remove ${t.term}`}
                  onClick={() => void api.removeWords([t.term]).then(refresh, (e: Error) => setError(e.message))}
                >
                  Remove
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export function Words() {
  const load = useLoad((api) => api.words());
  return (
    <>
      <PageTitle title="Company words">
        Names that must not reach an AI tool. Laptops get only salted hashes of them, never the words.
      </PageTitle>
      <Panel label="Add company words"><Adder /></Panel>
      <Panel label="Company words"><Loaded load={load}>{(words) => <List words={words} />}</Loaded></Panel>
    </>
  );
}
