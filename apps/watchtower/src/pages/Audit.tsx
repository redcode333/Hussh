import { useState } from 'react';
import type { Verification } from '../api.ts';
import { Failure, Loaded, PageTitle, Panel } from '../components/ui.tsx';
import { useLoad, useSession } from '../hooks.ts';
import { describeItem, plural, when } from '../words.ts';

export function Audit() {
  const { api } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Verification>();
  const anchors = useLoad((a) => a.anchors());
  const log = useLoad((a) => a.log());

  const verify = async () => {
    setBusy(true);
    setError('');
    setResult(undefined);
    try {
      setResult(await api.verify());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageTitle title="Audit log">Every entry carries the hash of the one before it, so a change or a removal shows.</PageTitle>
      <Panel label="Verify">
        <div className="buttons">
          <button type="button" className="button" disabled={busy} onClick={() => void verify()}>
            {busy ? 'Verifying…' : 'Verify chain'}
          </button>
        </div>
        {result && (
          <p className={`result ${result.ok ? '' : 'red'}`} role="status">
            {result.ok ? 'Chain intact.' : 'Chain broken.'} {plural(result.count, 'entry', 'entries')} checked.{' '}
            {result.firstBrokenId ? `First broken entry: ${result.firstBrokenId}.` : 'No broken entry.'}
            {result.brokenAnchor ? ` It no longer matches the anchor of ${result.brokenAnchor}.` : ''}
          </p>
        )}
        {error && <Failure message={error} />}
      </Panel>
      <Panel label="Anchors">
        <h2>Latest anchors</h2>
        <p className="muted">Once a day the newest hash is copied to a file outside the database.</p>
        <Loaded load={anchors} empty={[(a) => a.length === 0, 'No anchor has been written yet.']}>
          {(list) => (
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Entries</th>
                  <th>Hash</th>
                </tr>
              </thead>
              <tbody>
                {list.slice(-7).reverse().map((a, i) => (
                  <tr key={a?.date ?? i}>
                    <td>{a?.date ?? 'Unreadable line'}</td>
                    <td>{a?.count}</td>
                    <td><code>{a?.hash}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Loaded>
      </Panel>
      <Panel label="Recent entries">
        <h2>Recent entries</h2>
        <Loaded load={log} empty={[(l) => l.length === 0, 'Nothing has been recorded yet.']}>
          {(rows) => (
            <table>
              <thead>
                <tr>
                  <th>No.</th>
                  <th>When</th>
                  <th>What</th>
                  <th>Who</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.seq}</td>
                    <td>{when(row.receivedAt)}</td>
                    <td>{describeItem(row).text}</td>
                    <td>{row.data.pseudonymousUser ?? (row.type === 'event' || row.type === 'refused' ? 'laptop' : 'admin')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Loaded>
      </Panel>
    </>
  );
}
