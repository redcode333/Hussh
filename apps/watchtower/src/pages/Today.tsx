import { useState } from 'react';
import type { CaseView, Range, Status } from '../api.ts';
import { CaseRows } from '../components/Cases.tsx';
import { Exposure } from '../components/Exposure.tsx';
import { NewTools } from '../components/NewTools.tsx';
import { Loaded, Panel } from '../components/ui.tsx';
import { WhispersMap } from '../components/Whispers.tsx';
import { useLoad } from '../hooks.ts';
import { greeting, summaryLine } from '../words.ts';

const TABS: [Status, string][] = [['open', 'Open'], ['watching', 'Watching'], ['closed', 'Closed']];
const byRisk = (a: CaseView, b: CaseView) => b.score - a.score || b.updatedAt.localeCompare(a.updatedAt);

export function Today() {
  const [range, setRange] = useState<Range>('week');
  const [tab, setTab] = useState<Status>('open');
  const [openId, setOpenId] = useState<string | null>(null);
  const stats = useLoad((api) => api.stats(range), range);
  const list = useLoad(async (api) => ({ cases: await api.cases(), trust: await api.trust() }));

  const open = (list.data?.cases ?? []).filter((c) => c.status === 'open').sort(byRisk);
  const first = open[0];

  return (
    <>
      <div className="hero">
        <header className="page-title">
          <h1>{greeting(new Date())}</h1>
          <p>{stats.data && list.data ? summaryLine(stats.data, range, open) : stats.error || list.error ? '' : 'Loading…'}</p>
        </header>
        <div className="hero-actions">
          <div className="segmented" role="group" aria-label="Time range">
            {(['week', 'month'] as const).map((r) => (
              <button key={r} type="button" aria-pressed={range === r} onClick={() => setRange(r)}>
                This {r}
              </button>
            ))}
          </div>
          {first && (
            <button
              type="button"
              className="button"
              onClick={() => {
                setTab('open');
                setOpenId(first.id);
              }}
            >
              Review {first.assets[0] ?? 'the top case'}
            </button>
          )}
        </div>
      </div>

      <Exposure range={range} />

      <div className="columns">
        <Panel label="Cases" className="case-panel">
          <div className="case-head">
            <div className="segmented" role="tablist" aria-label="Case status">
              {TABS.map(([status, name]) => (
                <button
                  key={status}
                  type="button"
                  role="tab"
                  aria-selected={tab === status}
                  onClick={() => {
                    setTab(status);
                    setOpenId(null);
                  }}
                >
                  {name} <span>{list.data?.cases.filter((c) => c.status === status).length ?? ''}</span>
                </button>
              ))}
            </div>
            <span className="muted">Highest risk first</span>
          </div>
          <Loaded load={list}>
            {({ cases, trust }) => {
              // The open case stays in view when an action moves it to another tab.
              const shown = cases.filter((c) => c.status === tab || c.id === openId).sort(byRisk);
              return shown.length === 0 ? (
                <p className="muted">No {tab} cases.</p>
              ) : (
                <CaseRows cases={shown} trust={trust} openId={openId} onToggle={setOpenId} />
              );
            }}
          </Loaded>
        </Panel>
        <div className="side">
          <WhispersMap />
          <NewTools />
        </div>
      </div>
      <p className="foot muted">Click a case to open it. Every action is written to the audit log.</p>
    </>
  );
}
