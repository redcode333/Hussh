import type { Summary } from '../../shared/types.ts';
import { riskColour } from '../colours.ts';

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
      </div>
      <div className="tile stat">
        <span className="muted">Whispers</span>
        <span className="empty">Nothing to show on this laptop</span>
        <span className="small">Your security team’s server watches for pieces that add up.</span>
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
