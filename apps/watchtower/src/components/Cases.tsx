import { useState } from 'react';
import type { Action, CaseDetail, CaseView, Identity, TrustEntry } from '../api.ts';
import { useLoad, useSession } from '../hooks.ts';
import { chipOf, describeItem, destinationLine, hasCredential, riskTone, titleOf, when, why } from '../words.ts';
import { Failure, Loaded, Owl, type Mood } from './ui.tsx';

type Simple = Exclude<Action, 'open-investigation'>;
interface Button {
  action: Simple;
  label: string;
  done: string;
}
const BUTTONS: Record<Simple, Button> = {
  'request-key-rotation': { action: 'request-key-rotation', label: 'Request key rotation', done: 'Rotation requested' },
  nudge: { action: 'nudge', label: 'Send a friendly nudge', done: 'Nudge sent' },
  'approve-cleaned': { action: 'approve-cleaned', label: 'Approve cleaned copy only', done: 'Cleaned copy approved' },
  'mark-expected': { action: 'mark-expected', label: 'Mark as expected', done: 'Marked expected' },
  close: { action: 'close', label: 'Close case', done: 'Case closed' },
  reopen: { action: 'reopen', label: 'Reopen', done: 'Reopened' },
};

/** What Hussh really did: most actions are a record, and only a nudge reaches the laptop. */
const OUTCOME: Record<Simple, string> = {
  'request-key-rotation': 'Rotation request recorded. Hussh does not rotate keys, so ask the owner of the key.',
  nudge: 'Nudge queued for their laptop.',
  'approve-cleaned': 'Approval recorded.',
  'mark-expected': 'Marked as expected. The same sharing will not be raised again.',
  close: 'Case closed.',
  reopen: 'Case reopened.',
};

function actionsFor(c: CaseView): Button[] {
  const b = BUTTONS;
  if (c.status === 'closed') return [b.reopen];
  if (c.status === 'watching') return [b.close, b.nudge, b['mark-expected']];
  const first = hasCredential(c.findingTypes) ? b['request-key-rotation'] : c.trigger === 'exception' ? b['approve-cleaned'] : null;
  return [...(first ? [first] : []), b.nudge, b['mark-expected'], b.close];
}

const moodOf = (c: CaseView): Mood =>
  c.status === 'closed' ? 'happy' : c.trigger === 'whispers' ? 'worried' : c.status === 'watching' ? 'calm' : 'shush';

export interface Result {
  text: string;
  done: Simple[];
}

function download(name: string, data: unknown): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

/** Who it is stays in this component: closing the case forgets it. */
function Investigation({ id }: { id: string }) {
  const { api, refresh } = useSession();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [identity, setIdentity] = useState<Identity>();

  if (identity) {
    return (
      <div className="identity" role="status">
        <strong>Who this is</strong>
        {identity.devices.map((d) => (
          <span key={d.name + d.registeredAt}>
            {d.name}
            {d.team ? ` · ${d.team}` : ''} · registered {when(d.registeredAt)}
          </span>
        ))}
        <span className="muted">This view and your reason are in the audit log.</span>
      </div>
    );
  }
  if (!asking) {
    return (
      <div className="investigate">
        <span className="muted">Name hidden until you open an investigation</span>
        <button type="button" className="button quiet" onClick={() => setAsking(true)}>
          Open investigation
        </button>
      </div>
    );
  }
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await api.act(id, 'open-investigation', reason.trim());
      setIdentity(result.identity);
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <label>
        Why do you need to know who this is?
        <textarea value={reason} maxLength={500} rows={2} onChange={(e) => setReason(e.target.value)} autoFocus />
      </label>
      <div className="buttons">
        <button type="submit" className="button" disabled={busy || reason.trim().length < 5}>
          {busy ? 'Opening…' : 'Show who it is'}
        </button>
        <button type="button" className="button quiet" onClick={() => setAsking(false)}>
          Cancel
        </button>
        <span className="muted">Do not put names or secrets in the reason.</span>
      </div>
      {error && <Failure message={error} />}
    </form>
  );
}

function Body({ detail, where, result, onResult }: { detail: CaseDetail; where: string; result?: Result; onResult: (r: Result) => void }) {
  const { api, refresh } = useSession();
  const [busy, setBusy] = useState<Action>();
  const [error, setError] = useState('');
  const reason = detail.timeline.findLast((i) => i.data.reason)?.data.reason;

  const run = async (button: Button) => {
    setBusy(button.action);
    setError('');
    try {
      await api.act(detail.id, button.action);
      onResult({ text: OUTCOME[button.action], done: [button.action] });
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(undefined);
    }
  };
  // What was just done stays on its button, though the case now offers other actions.
  const buttons = actionsFor(detail);
  for (const action of result?.done ?? []) {
    if (!buttons.some((b) => b.action === action)) buttons.unshift(BUTTONS[action]);
  }

  return (
    <div className="case-body">
      <div className="happened">
        <span className="label">What happened</span>
        <ol>
          {detail.timeline.map((item) => {
            const { text, tone } = describeItem(item);
            return (
              <li key={item.id} className={`dot-${tone}`}>
                <span>
                  {text} <span className="muted">{when(item.data.ts ?? item.receivedAt)}</span>
                </span>
                {item.data.maskedPreview && <code>{item.data.maskedPreview}</code>}
              </li>
            );
          })}
        </ol>
      </div>
      <div className={`why why-${chipOf(detail).tone}`}>
        <h3>
          <Owl mood={moodOf(detail)} size={28} />
          Why this needs you
        </h3>
        <p>{why(detail, where, reason)}</p>
      </div>
      <div className="actions">
        <div className="buttons">
          {buttons.map((b, i) => {
            const done = result?.done.includes(b.action) ?? false;
            return (
              <button key={b.action} type="button" className={`button ${done ? 'done' : i === 0 ? '' : 'secondary'}`} disabled={done || busy !== undefined} onClick={() => void run(b)}>
                {busy === b.action ? `${b.label}…` : done ? b.done : b.label}
              </button>
            );
          })}
          <button type="button" className="button quiet" onClick={() => download(`hussh-case-${detail.id}.json`, detail)}>
            Export for audit
          </button>
        </div>
        {result && <p className="result" role="status">{result.text}</p>}
        {error && <Failure message={error} />}
        <Investigation id={detail.id} />
      </div>
    </div>
  );
}

function Detail(props: { id: string; where: string; result?: Result; onResult: (r: Result) => void }) {
  const detail = useLoad((api) => api.caseDetail(props.id), props.id);
  return (
    <div className="case-detail">
      <Loaded load={detail}>{(data) => <Body detail={data} {...props} />}</Loaded>
    </div>
  );
}

export function CaseRows({ cases, trust, openId, onToggle }: { cases: CaseView[]; trust: TrustEntry[]; openId: string | null; onToggle: (id: string | null) => void }) {
  const [results, setResults] = useState<Record<string, Result>>({});
  return (
    <ul className="cases">
      {cases.map((c) => {
        const open = c.id === openId;
        const chip = chipOf(c);
        const where = destinationLine(c, trust);
        return (
          <li key={c.id} className={open ? 'case open' : 'case'}>
            <button type="button" className="case-row" aria-expanded={open} onClick={() => onToggle(open ? null : c.id)}>
              <span className={`ring ring-${c.status === 'closed' ? 'green' : riskTone(c.score)}`} title={`Risk ${c.score} of 100`}>
                {c.score}
              </span>
              <span className="case-name">
                <span className="case-title">{titleOf(c)}</span>
                <span className="muted">{[c.pseudonymousUser, c.team, where].filter(Boolean).join(' · ')}</span>
              </span>
              <span className={`chip chip-${chip.tone}`}>{chip.text}</span>
              <span className="case-when muted">{when(c.updatedAt)}</span>
              <span className="chevron" aria-hidden="true" />
            </button>
            {open && (
              <Detail id={c.id} where={where} result={results[c.id]} onResult={(r) => setResults((old) => ({ ...old, [c.id]: r }))} />
            )}
          </li>
        );
      })}
    </ul>
  );
}
