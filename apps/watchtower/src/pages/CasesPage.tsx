import { useState } from 'react';
import { CaseRows } from '../components/Cases.tsx';
import { Loaded, PageTitle, Panel } from '../components/ui.tsx';
import { useLoad } from '../hooks.ts';
import { titleOf } from '../words.ts';

export function CasesPage() {
  const [filter, setFilter] = useState({ status: '', kind: '', team: '', text: '' });
  const [openId, setOpenId] = useState<string | null>(null);
  const load = useLoad(async (api) => ({ cases: await api.cases(), trust: await api.trust() }));
  const set = (key: keyof typeof filter, value: string) => setFilter((old) => ({ ...old, [key]: value }));
  const teams = [...new Set(load.data?.cases.map((c) => c.team).filter(Boolean))].sort();

  const select = (label: string, key: keyof typeof filter, options: [string, string][]) => (
    <label>
      {label}
      <select value={filter[key]} onChange={(e) => set(key, e.target.value)}>
        {options.map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <>
      <PageTitle title="Cases">What Hussh held, blocked or saw adding up. People are shown by pseudonym.</PageTitle>
      <Panel label="Cases">
        <div className="filters">
          {select('Status', 'status', [['', 'Any'], ['open', 'Open'], ['watching', 'Watching'], ['closed', 'Closed']])}
          {select('Kind', 'kind', [['', 'Any'], ['whispers', 'Whispers'], ['event', 'Single event']])}
          {select('Team', 'team', [['', 'Any'], ...teams.map((t): [string, string] => [t, t])])}
          <label>
            Search
            <input type="search" value={filter.text} placeholder="Pseudonym, tool or asset" onChange={(e) => set('text', e.target.value)} />
          </label>
        </div>
        <Loaded load={load} empty={[(d) => d.cases.length === 0, 'No cases yet.']}>
          {({ cases, trust }) => {
            const text = filter.text.trim().toLowerCase();
            const shown = cases
              .filter(
                (c) =>
                  c.id === openId ||
                  ((!filter.status || c.status === filter.status) &&
                    (!filter.kind || c.kind === filter.kind) &&
                    (!filter.team || c.team === filter.team) &&
                    (!text || [c.pseudonymousUser, c.destination, ...c.assets, titleOf(c)].join(' ').toLowerCase().includes(text))),
              )
              .sort((a, b) => b.score - a.score);
            return shown.length === 0 ? (
              <p className="muted">No cases match these filters.</p>
            ) : (
              <CaseRows cases={shown} trust={trust} openId={openId} onToggle={setOpenId} />
            );
          }}
        </Loaded>
      </Panel>
    </>
  );
}
