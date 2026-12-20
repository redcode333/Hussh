import { useState } from 'react';
import { Loaded, PageTitle, Panel } from '../components/ui.tsx';
import { useLoad } from '../hooks.ts';

export function Settings() {
  const code = useLoad((api) => api.enrolment());
  const [copied, setCopied] = useState(false);
  return (
    <>
      <PageTitle title="Settings" />
      <Panel label="Enrolment">
        <h2>Enrolment code</h2>
        <p className="muted">A laptop needs this once, to register with this server. It is set in the server's configuration.</p>
        <Loaded load={code}>
          {(value) => (
            <div className="buttons">
              <code className="secret">{value}</code>
              <button type="button" className="button secondary" onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true))}>
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          )}
        </Loaded>
      </Panel>
      <Panel label="LLM judge">
        <h2>LLM judge</h2>
        <p className="muted">Coming in the next step</p>
      </Panel>
    </>
  );
}
