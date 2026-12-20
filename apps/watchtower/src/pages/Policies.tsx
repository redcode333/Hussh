import { useState } from 'react';
import type { Policy } from '../api.ts';
import { Failure, Loaded, PageTitle, Panel, Switch } from '../components/ui.tsx';
import { useLoad, useSession } from '../hooks.ts';

type Team = Policy['teams'][string];
const BANDS: [keyof Policy['bands'], string][] = [['warn', 'Warn from'], ['clean', 'Clean from'], ['hold', 'Hold from']];

function Bands({ bands, prefix, onChange }: { bands: Policy['bands']; prefix: string; onChange: (bands: Policy['bands']) => void }) {
  return (
    <>
      {BANDS.map(([key, name]) => (
        <label key={key}>
          {prefix ? `${prefix}: ${name.toLowerCase()}` : name}
          <input type="number" min={1} max={100} value={bands[key]} onChange={(e) => onChange({ ...bands, [key]: Number(e.target.value) })} />
        </label>
      ))}
    </>
  );
}

function TeamRow({ name, team, base, onChange, onRemove }: { name: string; team: Team; base: Policy; onChange: (team: Team) => void; onRemove: () => void }) {
  const set = <K extends keyof Team>(key: K, value: Team[K] | undefined) => {
    const next = { ...team };
    if (value === undefined) delete next[key];
    else next[key] = value;
    onChange(next);
  };
  return (
    <fieldset>
      <legend>{name}</legend>
      <div className="fields">
        <label className="check">
          <input type="checkbox" checked={team.bands !== undefined} onChange={(e) => set('bands', e.target.checked ? base.bands : undefined)} />
          {name}: own risk bands
        </label>
        {team.bands && <Bands bands={team.bands} prefix={name} onChange={(b) => set('bands', b)} />}
        <label>
          {name}: Whispers threshold (%)
          <input
            type="number" min={1} max={100} placeholder="Same as everyone"
            value={team.whispersThreshold === undefined ? '' : Math.round(team.whispersThreshold * 100)}
            onChange={(e) => set('whispersThreshold', e.target.value ? Number(e.target.value) / 100 : undefined)}
          />
        </label>
        <label>
          {name}: hold unknown tools
          <select
            value={team.holdUnknownTools === undefined ? '' : team.holdUnknownTools ? 'on' : 'off'}
            onChange={(e) => set('holdUnknownTools', e.target.value ? e.target.value === 'on' : undefined)}
          >
            <option value="">Same as everyone</option>
            <option value="on">On</option>
            <option value="off">Off</option>
          </select>
        </label>
        <button type="button" className="button quiet" onClick={onRemove}>
          Remove override for {name}
        </button>
      </div>
    </fieldset>
  );
}

function Editor({ saved, teams }: { saved: Policy; teams: string[] }) {
  const { api, refresh } = useSession();
  const [draft, setDraft] = useState<Policy>();
  const [company, setCompany] = useState<{ name: string; url: string }>();
  const [adding, setAdding] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ error?: string; saved?: boolean }>({});
  const policy = draft ?? saved;
  const tool = company ?? { name: policy.companyTool?.name ?? '', url: policy.companyTool?.url ?? '' };
  const change = (next: Partial<Policy>) => {
    setDraft({ ...policy, ...next });
    setNote({});
  };

  const save = async () => {
    setBusy(true);
    setNote({});
    const rest = { ...policy };
    delete rest.companyTool;
    try {
      await api.savePolicy({ ...rest, ...(tool.name || tool.url ? { companyTool: tool } : {}) });
      setDraft(undefined);
      setCompany(undefined);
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
      noValidate
    >
      <h2>Everyone</h2>
      <p className="muted">A paste is scored 0 to 100. These are the scores from which Hussh warns, cleans and holds.</p>
      <div className="fields">
        <Bands bands={policy.bands} prefix="" onChange={(bands) => change({ bands })} />
        <label>
          Whispers threshold (% of an asset's pieces)
          <input
            type="number" min={1} max={100} value={Math.round(policy.whispersThreshold * 100)}
            onChange={(e) => change({ whispersThreshold: Number(e.target.value) / 100 })}
          />
        </label>
      </div>
      <div className="hold">
        <span>Hold pastes to unknown AI tools</span>
        <Switch label="Hold pastes to unknown AI tools" on={policy.holdUnknownTools} onChange={(holdUnknownTools) => change({ holdUnknownTools })} />
      </div>
      <div className="hold">
        <span>Block coding agents when Hussh is not running</span>
        <Switch label="Block coding agents when Hussh is not running" on={policy.failClosed === true} onChange={(failClosed) => change({ failClosed })} />
      </div>
      <h2>Company AI tool</h2>
      <p className="muted">Where “Open in company AI” goes on a laptop. Leave both empty for none.</p>
      <div className="fields">
        <label>
          Company AI name
          <input value={tool.name} onChange={(e) => setCompany({ ...tool, name: e.target.value })} />
        </label>
        <label>
          Company AI address
          <input type="url" placeholder="https://" value={tool.url} onChange={(e) => setCompany({ ...tool, url: e.target.value })} />
        </label>
      </div>
      <h2>Team overrides</h2>
      {Object.entries(policy.teams).map(([name, team]) => (
        <TeamRow
          key={name} name={name} team={team} base={policy}
          onChange={(next) => change({ teams: { ...policy.teams, [name]: next } })}
          onRemove={() => change({ teams: Object.fromEntries(Object.entries(policy.teams).filter(([t]) => t !== name)) })}
        />
      ))}
      <div className="fields">
        <label>
          Add an override for
          <select value={adding} onChange={(e) => setAdding(e.target.value)}>
            <option value="">Choose a team</option>
            {teams.filter((t) => !Object.hasOwn(policy.teams, t)).map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <button
          type="button" className="button secondary" disabled={!adding}
          onClick={() => {
            change({ teams: { ...policy.teams, [adding]: {} } });
            setAdding('');
          }}
        >
          Add override
        </button>
      </div>
      <div className="buttons">
        <button type="submit" className="button" disabled={busy}>
          {busy ? 'Saving…' : 'Save policy'}
        </button>
      </div>
      {note.saved && <p className="result" role="status">Saved. Laptops pick it up within 5 minutes.</p>}
      {note.error && <Failure message={note.error} />}
    </form>
  );
}

export function Policies() {
  const load = useLoad(async (api) => {
    const [policy, org] = await Promise.all([api.policy(), api.org()]);
    return { policy, teams: org.teams };
  });
  return (
    <>
      <PageTitle title="Policies">What laptops do at each level of risk.</PageTitle>
      <Panel label="Policy">
        <Loaded load={load}>{({ policy, teams }) => <Editor saved={policy} teams={teams} />}</Loaded>
      </Panel>
    </>
  );
}
