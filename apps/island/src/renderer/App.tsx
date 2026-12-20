import { useCallback, useEffect, useReducer, useState, type DragEvent } from 'react';
import type { HusshApi, Status, Summary } from '../shared/types.ts';
import { Agents } from './components/Agents.tsx';
import { Clipboard } from './components/Clipboard.tsx';
import { Drop } from './components/Drop.tsx';
import { Home } from './components/Home.tsx';
import { nameOf, worst } from './labels.ts';
import { Owl } from './owl.tsx';
import { dims, initialState, moodFor, reduce, type State, type Tab } from './state.ts';

const TABS: [Tab, string][] = [['home', 'Home'], ['clip', 'Clipboard'], ['drop', 'Drop zone'], ['agents', 'Agents']];
const NO_PASTES: Summary = { exposure: null, pastes: 0, cleaned: 0, filesCleaned: 0, destinations: [], whispers: [], syncedAt: null, offline: false };
const DONE_MS = 4000;

const values = (n: number): string => `${n} ${n === 1 ? 'value' : 'values'}`;

const hasFiles = (e: DragEvent | globalThis.DragEvent): boolean => e.dataTransfer?.types.includes('Files') ?? false;

/** The two halves of the pill. */
function pillText({ guard, done, drop, agent }: State, summary: Summary): { title: string; side: string; good?: boolean } {
  if (drop.phase === 'scanning') return { title: 'Reading a file', side: `${Math.round(drop.progress * 100)}%` };
  if (done?.kind === 'pasted') {
    return done.score <= 25
      ? { title: 'Pasted safely', side: `${done.count} hidden`, good: true }
      : { title: 'Pasted', side: `risk ${done.score}` };
  }
  if (done?.kind === 'filled') return { title: `Filled back ${values(done.count)}`, side: '', good: true };
  if (done?.kind === 'ready') return { title: 'Cleaned', side: 'press Ctrl+V', good: true };
  if (done?.kind === 'original') return { title: 'Original for 60 s', side: 'press Ctrl+V' };
  if (agent.alert) return { title: 'Agent held', side: agent.folder ?? '' };
  if (guard.pausedUntil !== null) {
    return { title: `Paused · ${Math.max(1, Math.ceil((guard.pausedUntil - Date.now()) / 60_000))} min`, side: '' };
  }
  return { title: guard.held ? 'Held' : 'Protected', side: summary.exposure === null ? 'no pastes yet' : `exposure ${summary.exposure}` };
}

export function App({ api }: { api: HusshApi }) {
  const [state, dispatch] = useReducer(reduce, initialState);
  const [summary, setSummary] = useState(NO_PASTES);
  const [company, setCompany] = useState(false);
  const [, setMinute] = useState(0);
  const size = dims(state);
  const { guard } = state;

  const refresh = useCallback(() => void api.summary().then(setSummary), [api]);
  useEffect(refresh, [refresh, state.stage, state.done]);

  useEffect(() => {
    const apply = (status: Status) => {
      dispatch({ type: 'status', status });
      refresh();
    };
    void api.status().then(apply);
    const stopStatus = api.onStatus(apply);
    const stopOpen = api.onOpen(() => dispatch({ type: 'expand' }));
    return () => {
      stopStatus();
      stopOpen();
    };
  }, [api, refresh]);

  useEffect(() => api.resize(size.width, size.height), [api, size.width, size.height]);

  useEffect(() => {
    if (state.done === null) return undefined;
    const timer = setTimeout(() => dispatch({ type: 'revert' }), DONE_MS);
    return () => clearTimeout(timer);
  }, [state.done]);

  useEffect(() => {
    if (guard.pausedUntil === null) return undefined;
    const timer = setInterval(() => setMinute((n) => n + 1), 5000);
    return () => clearInterval(timer);
  }, [guard.pausedUntil]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dispatch({ type: 'collapse' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // A file that misses the island must not open in its window.
  useEffect(() => {
    const swallow = (e: globalThis.DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    window.addEventListener('dragover', swallow);
    window.addEventListener('drop', swallow);
    return () => {
      window.removeEventListener('dragover', swallow);
      window.removeEventListener('drop', swallow);
    };
  }, []);

  const onDragEnter = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    api.setInteractive(true);
    dispatch({ type: 'dragin' });
  };
  const onDragOver = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDrop = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dispatch({ type: 'dragin' });
    void api.dropFiles([...e.dataTransfer.files]);
  };

  const dismiss = () => {
    if (state.notice) void api.dismissNotice(state.notice.id);
  };

  const mood = moodFor(state, summary.whispers.some((w) => w.raised));
  const item = guard.clip ? worst(guard.clip.items) : undefined;
  const tool = guard.clip?.tool;
  const note = {
    home: guard.pausedUntil !== null ? 'Paused' : 'Protected',
    clip: tool ? `${tool} is in front` : 'Watching your clipboard',
    drop: 'Files never leave this laptop',
    agents: { listening: 'Listening on 127.0.0.1:47821', off: 'Not listening', error: 'Not listening' }[state.agent.state],
  }[state.tab];
  const pill = pillText(state, summary);

  return (
    <div
      className="glass island" data-testid="island" style={{ width: size.width, height: size.height, borderRadius: size.radius }}
      onDragEnter={onDragEnter} onDragOver={onDragOver} onDrop={onDrop}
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
          <span className="title">{pill.title}</span>
          <span className={pill.good ? 'end side good' : 'end side'}>{pill.side}</span>
        </button>
      )}

      {state.stage === 'caught' && (
        <div className="enter banner">
          <Owl mood={mood} size={38} />
          <div className="column tight">
            <span className="title">
              {guard.judged ? guard.judged.title : `${item ? nameOf(item.type) : 'Sensitive text'} ${tool ? 'cleaned' : 'copied'}`}
            </span>
            <span className="small">
              {guard.judged
                ? `Pasted into ${guard.judged.tool}. Review what Hussh heard`
                : guard.held
                ? `The original is held back from ${tool}`
                : tool ? `Paste as usual: ${tool} gets the cleaned text` : 'Review it before it goes to an AI tool'}
            </span>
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
            {api.isDev && state.tab === 'clip' && guard.clip && (
              <button
                type="button" className="secondary press chip" title="Development only: score as a company or a personal tool"
                onClick={() => {
                  void api.scoreAs(company ? 'personal' : 'company');
                  setCompany(!company);
                }}
              >Dev: {company ? 'company' : 'as found'}</button>
            )}
            <button type="button" className="close press" aria-label="Close" onClick={() => dispatch({ type: 'collapse' })}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>

          {state.tab === 'home' && <Home summary={summary} />}
          {state.tab === 'clip' && <Clipboard key={guard.clip?.id} guard={guard} api={api} />}
          {state.tab === 'drop' && <Drop drop={state.drop} api={api} />}
          {state.tab === 'agents' && <Agents agent={state.agent} api={api} />}
        </div>
      )}
    </div>
  );
}
