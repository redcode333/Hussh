import { useCallback, useEffect, useReducer, useState } from 'react';
import { maskable } from '../shared/findings.ts';
import type { HusshApi, Status, Summary } from '../shared/types.ts';
import { Clipboard } from './components/Clipboard.tsx';
import { Home } from './components/Home.tsx';
import { nameOf, worst } from './labels.ts';
import { Owl } from './owl.tsx';
import { dims, initialState, moodFor, reduce, riskFor, type Tab } from './state.ts';

const TABS: [Tab, string][] = [['home', 'Home'], ['clip', 'Clipboard'], ['drop', 'Drop zone'], ['agents', 'Agents']];
const NO_PASTES: Summary = { exposure: null, pastes: 0, cleaned: 0, destinations: [] };
const DONE_MS = 4000;

export function App({ api }: { api: HusshApi }) {
  const [state, dispatch] = useReducer(reduce, initialState);
  const [summary, setSummary] = useState(NO_PASTES);
  const size = dims(state);

  const refresh = useCallback(() => void api.summary().then(setSummary), [api]);
  useEffect(refresh, [refresh, state.stage]);

  useEffect(() => {
    const apply = ({ pausedUntil, notice }: Status) =>
      dispatch({ type: 'status', paused: pausedUntil !== null && pausedUntil > Date.now(), notice });
    void api.status().then(apply);
    const stopStatus = api.onStatus(apply);
    const stopOpen = api.onOpen(() => dispatch({ type: 'expand' }));
    return () => {
      stopStatus();
      stopOpen();
    };
  }, [api]);

  useEffect(() => api.resize(size.width, size.height), [api, size.width, size.height]);

  useEffect(() => {
    if (state.done === null) return undefined;
    const timer = setTimeout(() => dispatch({ type: 'revert' }), DONE_MS);
    return () => clearTimeout(timer);
  }, [state.done]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dispatch({ type: 'collapse' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const check = (text: string, asCopy: boolean) =>
    void api.analyze(text).then(({ findings }) => dispatch({ type: 'analyzed', text, findings, asCopy }));

  const copy = () => {
    const { clip, destination } = state;
    if (!clip) return;
    const { score } = riskFor(state);
    void api.commit({ text: clip.text, hidden: [...clip.hidden], destination }).then(({ hidden }) => {
      dispatch({ type: 'committed', hidden, score });
      refresh();
    });
  };

  const dismiss = () => {
    if (!state.notice) return;
    void api.dismissNotice(state.notice.id);
    dispatch({ type: 'status', paused: state.paused, notice: null });
  };

  const mood = moodFor(state);
  const caught = state.clip ? worst(maskable(state.clip.findings)) : undefined;
  const note = {
    home: state.paused ? 'Paused' : 'Protected',
    clip: `Scored for a ${state.destination} tool`,
    drop: 'Files never leave this laptop',
    agents: 'No agents connected',
  }[state.tab];
  // "Safely" only when what was copied scores as allowed.
  const safe = state.done !== null && state.done.score <= 25;
  const title = state.done !== null ? (safe ? 'Copied safely' : 'Copied') : state.paused ? 'Paused' : 'Protected';
  const side = state.done !== null
    ? safe ? `${state.done.hidden} hidden` : `risk ${state.done.score}`
    : summary.exposure === null ? 'no pastes yet' : `exposure ${summary.exposure}`;

  return (
    <div
      className="glass island" style={{ width: size.width, height: size.height, borderRadius: size.radius }}
      onMouseEnter={() => api.setInteractive(true)} onMouseLeave={() => api.setInteractive(false)}
    >
      {state.stage === 'pill' && state.notice && (
        <div className="enter banner" role="status">
          <Owl mood={mood} size={38} />
          <div className="column tight clipped">
            <span className="title">Message from security</span>
            <span className="small ellipsis" title={state.notice.message}>{state.notice.message}</span>
          </div>
          <button type="button" className="primary press end" onClick={dismiss}>Got it</button>
        </div>
      )}

      {state.stage === 'pill' && !state.notice && (
        <button type="button" className="enter pill" aria-label="Open Hussh" onClick={() => dispatch({ type: 'expand' })}>
          <Owl mood={mood} size={30} />
          <span className="title">{title}</span>
          <span className={safe ? 'end side good' : 'end side'}>{side}</span>
        </button>
      )}

      {state.stage === 'caught' && (
        <div className="enter banner">
          <Owl mood={mood} size={38} />
          <div className="column tight">
            <span className="title">{caught ? nameOf(caught.type) : 'Sensitive text'} copied</span>
            <span className="small">Review it before it goes to an AI tool</span>
          </div>
          <button type="button" className="primary press end" onClick={() => dispatch({ type: 'review' })}>Review</button>
        </div>
      )}

      {state.stage === 'open' && (
        <div className="open">
          <div className="head">
            <Owl mood={mood} size={36} />
            <div role="tablist" aria-label="Hussh sections" className="tabs">
              <span className="thumb" style={{ left: 3 + TABS.findIndex(([id]) => id === state.tab) * 96 }} />
              {TABS.map(([id, label]) => (
                <button key={id} type="button" role="tab" aria-selected={state.tab === id} onClick={() => dispatch({ type: 'tab', tab: id })}>
                  {label}
                </button>
              ))}
            </div>
            <span className="small end">{note}</span>
            {state.tab === 'clip' && (
              <button
                type="button" className="secondary press chip"
                onClick={() => dispatch({ type: 'destination', destination: state.destination === 'personal' ? 'company' : 'personal' })}
              >Change</button>
            )}
            <button type="button" className="close press" aria-label="Close" onClick={() => dispatch({ type: 'collapse' })}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>

          {state.tab === 'home' && <Home summary={summary} />}
          {state.tab === 'clip' && <Clipboard state={state} isDev={api.isDev} dispatch={dispatch} check={check} copy={copy} />}
          {state.tab === 'drop' && (
            <div className="enter dropzone">
              <strong>Drop a file before you upload it to AI</strong>
              <span className="small">Cleaning files is not built yet.</span>
            </div>
          )}
          {state.tab === 'agents' && (
            <div className="enter tile panel">
              <strong>No agents connected</strong>
              <span className="small">Agent Guard, which holds a coding agent’s read of secrets, is not built yet.</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
