import { mask } from '@hussh/engine';
import { useState } from 'react';
import { maskable } from '../../shared/findings.ts';
import { riskColour, riskWords } from '../colours.ts';
import { dotOf, nameOf, shortened } from '../labels.ts';
import { riskFor, type Action, type State } from '../state.ts';

interface Props {
  state: State;
  isDev: boolean;
  dispatch(action: Action): void;
  check(text: string, asCopy: boolean): void;
  copy(): void;
}

export function Clipboard({ state, isDev, dispatch, check, copy }: Props) {
  const [draft, setDraft] = useState('');
  const { clip } = state;

  if (!clip) {
    return (
      <div className="enter column">
        <span className="empty">Nothing caught yet. Clipboard watching is not built yet.</span>
        {isDev && (
          <>
            <textarea
              className="tile try" aria-label="Try it" value={draft} spellCheck={false}
              placeholder="Development only: paste text here to run the real engine on it."
              onChange={(e) => setDraft(e.target.value)}
            />
            <div className="actions">
              <button type="button" className="primary press" onClick={() => check(draft, false)}>Check</button>
              <button type="button" className="secondary press" onClick={() => check(draft, true)}>Try as a copy</button>
            </div>
          </>
        )}
      </div>
    );
  }

  const items = maskable(clip.findings);
  const risk = riskFor(state);
  const preview = mask(clip.text, items.filter((_, i) => clip.hidden.has(i))).text;

  const label =
    clip.hidden.size === 0 ? 'Copy as is' : clip.hidden.size === items.length ? 'Copy cleaned' : `Copy with ${clip.hidden.size} hidden`;

  return (
    <>
      <div className="enter clip">
        <div className="list">
          {items.length === 0 && <span className="empty">Nothing to hide in this text.</span>}
          {items.map((item, i) => {
            const on = clip.hidden.has(i);
            const placeholder = mask(item.value, [{ ...item, start: 0, end: item.value.length }]).text.replace(/_\d+\]$/, ']');
            return (
              <div key={`${item.start}-${item.type}`} className="tile item">
                <span className="dot" style={{ background: dotOf[item.severity] }} />
                <div className="what">
                  <span className="name">{nameOf(item.type)} <span className="muted">· {item.severity}</span></span>
                  <code>{shortened(item.value)}{on ? `  →  ${placeholder}` : '  (will be sent)'}</code>
                </div>
                <button
                  type="button" className="switch" aria-pressed={on} aria-label={`Hide ${nameOf(item.type)}`}
                  onClick={() => dispatch({ type: 'toggle', index: i })}
                ><span className="knob" /></button>
              </div>
            );
          })}
        </div>
        <div className="tile risk">
          <div className="risk-head">
            <div className="column tight">
              <span className="small">Risk if pasted now</span>
              <span className="big num" style={{ color: riskColour(risk.score) }}>{risk.score}</span>
            </div>
            <span className="small right">{riskWords(risk.score)}<br />was {risk.asCopied} as copied</span>
          </div>
          <div className="track"><div className="bar" style={{ width: `${risk.score}%`, backgroundColor: riskColour(risk.score) }} /></div>
          <pre className="preview">{preview}</pre>
        </div>
      </div>
      <div className="enter actions">
        <button type="button" className="primary press" onClick={copy}>{label}</button>
        <button type="button" className="secondary press" onClick={() => dispatch({ type: 'clear' })}>Clear</button>
        <span className="small end">Nothing happens until you click</span>
      </div>
    </>
  );
}
