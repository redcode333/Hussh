import { useState } from 'react';
import { useLoad, useSession } from '../hooks.ts';
import { plural } from '../words.ts';
import { Failure, Loaded, Panel, Switch } from './ui.tsx';

export function NewTools() {
  const { api, refresh } = useSession();
  const tools = useLoad((a) => a.newTools());
  const policy = useLoad((a) => a.policy());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const on = policy.data?.holdUnknownTools ?? false;

  const toggle = async (next: boolean) => {
    setBusy(true);
    setError('');
    try {
      // Read again, so that a change made elsewhere is not overwritten.
      await api.savePolicy({ ...(await api.policy()), holdUnknownTools: next });
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel label="New AI tools" className="new-tools">
      <span className="label blue">New AI tools · first seen this week</span>
      <Loaded load={tools} empty={[(t) => t.length === 0, 'No new AI tools this week.']}>
        {(list) =>
          list.map((tool) => {
            const unchecked = tool.retention === 'unknown' && tool.trainsOnInputs === 'unknown';
            return (
              <div key={tool.match} className="tool">
                <span className={`badge badge-${unchecked ? 'red' : 'amber'}`} title={unchecked ? 'Terms not checked' : 'Highest paste risk'}>
                  {unchecked ? '?' : tool.topScore}
                </span>
                <span className="tool-name">
                  <span>{tool.name}</span>
                  <span className="muted">
                    {plural(tool.people, 'person', 'people')} · {tool.trainsOnInputs === 'yes' ? 'trains on inputs' : `retention ${tool.retention}`}
                  </span>
                </span>
                <span className="muted">{plural(tool.pastes, 'paste')}</span>
              </div>
            );
          })
        }
      </Loaded>
      <div className="hold">
        <div>
          <span>Hold pastes to unknown AI tools</span>
          <span className="muted">
            {on ? 'On. A sensitive paste to an unknown tool is held on the laptop.' : 'Off. The usual risk bands apply to unknown tools.'}
          </span>
        </div>
        <Switch label="Hold pastes to unknown AI tools" on={on} disabled={busy || !policy.data} onChange={(next) => void toggle(next)} />
      </div>
      {policy.error && <Failure message={policy.error} retry={policy.retry} />}
      {error && <Failure message={error} />}
    </Panel>
  );
}
