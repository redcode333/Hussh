import type { Summary } from '../../shared/types.ts';
import { riskColour } from '../colours.ts';

/** The time, with the day when it was not today. */
const when = (ts: number): string => {
  const date = new Date(ts);
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return date.toDateString() === new Date().toDateString() ? time : `${date.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`;
};

export function Home({ summary }: { summary: Summary }) {
  return (
    <div className="enter home">
      <div className="tile stat">
        <span className="muted">Your exposure today</span>
        {summary.exposure === null ? (
          <span className="empty">No pastes yet today</span>
        ) : (
          <>
            <span className="big" style={{ color: riskColour(summary.exposure) }}>{summary.exposure}</span>
            <span className="small">{summary.pastes} {summary.pastes === 1 ? 'paste' : 'pastes'} · {summary.cleaned} cleaned</span>
          </>
        )}
        {summary.filesCleaned > 0 && (
          <span className="small">{summary.filesCleaned} {summary.filesCleaned === 1 ? 'file' : 'files'} cleaned</span>
        )}
        {summary.offline && summary.syncedAt !== null && <span className="small">Offline · last synced {when(summary.syncedAt)}</span>}
      </div>
      <div className="tile stat">
        <span className="muted">Whispers</span>
        {summary.whispers.length === 0 ? (
          <>
            <span className="empty">Nothing adding up</span>
            <span className="small">Your security team’s server watches for pieces that add up.</span>
          </>
        ) : (
          summary.whispers.slice(0, 3).map((w) => (
            <div key={`${w.asset} ${w.destination}`} className="row" title={`Shared with ${w.destination}`}>
              <span className="ellipsis">{w.asset}</span>
              <strong style={{ color: w.raised ? '#C2412D' : undefined }}>{w.shared} of {w.total}</strong>
            </div>
          ))
        )}
      </div>
      <div className="tile stat">
        <span className="muted">Where you paste</span>
        {summary.destinations.length === 0 ? (
          <span className="empty">Nothing pasted yet</span>
        ) : (
          summary.destinations.map((d) => (
            <div key={d.name} className="row">
              <span>{d.name} · {d.pastes}</span>
              <strong style={{ color: riskColour(d.risk) }} title="Average risk sent">{d.risk}</strong>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
