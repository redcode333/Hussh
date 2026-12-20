import { useState, type FormEvent } from 'react';
import type { HusshApi } from '../../shared/types.ts';
import { BANDS } from '../colours.ts';
import { dotOf, nameOf } from '../labels.ts';
import type { State } from '../state.ts';

export function Clipboard({ guard, api }: { guard: State['guard']; api: HusshApi }) {
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const { clip, judged } = guard;

  if (!clip && judged) {
    return (
      <div className="enter tile panel">
        <strong>{judged.title}</strong>
        <span className="small">
          Pasted into {judged.tool} · risk <b className="num">{judged.score}</b>. The context judge found this, not a pattern,
          so nothing was hidden. Your security team sees the label.
        </span>
      </div>
    );
  }

  if (!clip) {
    return (
      <div className="enter column">
        <span className="empty">Nothing caught</span>
        <span className="small">Copy something sensitive and it shows up here, cleaned, before it reaches an AI tool.</span>
      </div>
    );
  }

  const hidden = clip.items.filter((item) => item.hidden).length;
  const verb = clip.tool ? 'Paste' : 'Copy';
  const label = hidden === clip.items.length ? `${verb} cleaned` : hidden === 0 ? `${verb} as is` : `${verb} with ${hidden} hidden`;
  const toggle = (index: number) =>
    void api.setHidden(clip.items.flatMap((item, i) => (item.hidden !== (i === index) ? [i] : [])));
  const allow = (event: FormEvent) => {
    event.preventDefault();
    void api.allowOriginal(reason);
  };
  const band = BANDS[clip.band];

  return (
    <>
      <div className="enter clip">
        <div className="list">
          {clip.items.map((item, i) => (
            <div key={i} className="tile item">
              <span className="dot" style={{ background: dotOf[item.severity] }} />
              <div className="what">
                <span className="name">{nameOf(item.type)} <span className="muted">· {item.severity}</span></span>
                <code>{item.shown}{item.hidden ? `  →  ${item.placeholder}` : '  (will be sent)'}</code>
              </div>
              <button type="button" className="switch" aria-pressed={item.hidden} aria-label={`Hide ${nameOf(item.type)}`} onClick={() => toggle(i)}>
                <span className="knob" />
              </button>
            </div>
          ))}
        </div>
        <div className="tile risk">
          <div className="risk-head">
            <div className="column tight">
              <span className="small">Risk if pasted now</span>
              <span className="big num" style={{ color: band.colour }}>{clip.score}</span>
            </div>
            <span className="small right">{guard.held ? 'original held back' : band.words}<br />was {clip.asCopied} as copied</span>
          </div>
          <div className="track"><div className="bar" style={{ width: `${clip.score}%`, backgroundColor: band.colour }} /></div>
          {judged && <strong className="small">{judged.title}</strong>}
          <pre className="preview">{clip.preview}</pre>
        </div>
      </div>
      {asking ? (
        <form className="enter actions" onSubmit={allow}>
          <input
            className="tile reason" aria-label="Reason" placeholder="Why must the original go? Security sees this."
            value={reason} maxLength={400} autoFocus onChange={(e) => setReason(e.target.value)}
          />
          <button type="submit" className="primary press" disabled={!reason.trim()}>Allow original once</button>
          <button type="button" className="secondary press" onClick={() => setAsking(false)}>Cancel</button>
        </form>
      ) : (
        <div className="enter actions">
          <button type="button" className="primary press" onClick={() => void api.paste()}>{label}</button>
          {guard.companyTool && (
            <button type="button" className="secondary press" title={guard.companyTool} onClick={() => void api.openCompanyTool()}>
              Open in company AI
            </button>
          )}
          {clip.tool && (
            <button type="button" className="secondary press" onClick={() => setAsking(true)}>Paste original with a reason</button>
          )}
          <span className="small end">Nothing is sent until you paste</span>
        </div>
      )}
    </>
  );
}
