import type { AgentView } from '../../shared/agent.ts';
import type { HusshApi } from '../../shared/types.ts';

const at = (ts: number): string => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function Agents({ agent, api }: { agent: AgentView; api: HusshApi }) {
  if (agent.state === 'error') {
    return (
      <div className="enter tile panel">
        <strong>Agent Guard is not running</strong>
        <span className="small">Another program is using port 47821, so nothing is checked. Close it, then restart Hussh.</span>
      </div>
    );
  }
  if (agent.log.length === 0) {
    return (
      <div className="enter tile panel">
        <strong>No agent has called yet</strong>
        <span className="small">With Agent Guard installed, Claude Code asks Hussh before it reads files or runs commands.</span>
        <button type="button" className="secondary press chip start" onClick={() => void api.openSettings()}>Set up in Settings</button>
      </div>
    );
  }
  return (
    <div className="enter agents">
      <div className="tile agent">
        <span className="dot" aria-hidden="true" />
        <span className="title ellipsis">Claude Code{agent.folder ? ` in ${agent.folder}` : ''}</span>
      </div>
      {agent.held && (
        <div className="tile agent held" role="status">
          <div className="column tight clipped">
            <span className="title ellipsis">{agent.held.title}</span>
            <span className="small ellipsis">{agent.held.detail} Claude was told to ask you.</span>
          </div>
        </div>
      )}
      <ul className="mono">
        {agent.log.map((line, i) => (
          <li key={`${line.ts} ${i}`}>
            <span className="muted">{at(line.ts)}</span>
            <span className="ellipsis">{line.summary}</span>
            <span className={line.held ? 'end bad' : 'end good'}>{line.held ? 'held' : 'allowed'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
