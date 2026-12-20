import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Api } from './api.ts';
import { PAGES, Shell, type Page } from './components/Shell.tsx';
import { Failure } from './components/ui.tsx';
import { SessionContext } from './hooks.ts';
import { Audit } from './pages/Audit.tsx';
import { CasesPage } from './pages/CasesPage.tsx';
import { Login } from './pages/Login.tsx';
import { Policies } from './pages/Policies.tsx';
import { Settings } from './pages/Settings.tsx';
import { Today } from './pages/Today.tsx';
import { Tools } from './pages/Tools.tsx';
import { WhispersPage } from './pages/WhispersPage.tsx';
import { Words } from './pages/Words.tsx';

const VIEWS: Record<Page, () => ReactNode> = {
  today: Today, cases: CasesPage, whispers: WhispersPage, tools: Tools, audit: Audit, policies: Policies, words: Words, settings: Settings,
};
const pageOf = (hash: string): Page => PAGES.find(([id]) => hash === `#/${id}`)?.[0] ?? 'today';
const REFRESH_MS = 30_000;

export function App({ api }: { api: Api }) {
  const [state, setState] = useState<'checking' | 'out' | 'in' | 'unreachable'>('checking');
  const [page, setPage] = useState(() => pageOf(window.location.hash));
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  const check = useCallback(() => {
    setState('checking');
    api.session().then(
      () => setState('in'),
      (error: { status?: number }) => setState(error.status === 401 ? 'out' : 'unreachable'),
    );
  }, [api]);

  useEffect(() => {
    api.onSignedOut(() => setState('out'));
    check();
    const onHash = () => setPage(pageOf(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [api, check]);

  useEffect(() => {
    if (state !== 'in') return;
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, [state, refresh]);

  const session = useMemo(() => ({ api, version, refresh }), [api, version, refresh]);

  if (state === 'checking') return <p className="centred muted" aria-busy="true">Loading…</p>;
  if (state === 'unreachable') {
    return (
      <div className="centred">
        <Failure message="Cannot reach the server." retry={check} />
      </div>
    );
  }
  if (state === 'out') return <Login api={api} onSignedIn={() => setState('in')} />;

  const View = VIEWS[page];
  const title = PAGES.find(([id]) => id === page)![1];
  return (
    <SessionContext.Provider value={session}>
      <Shell page={page} title={title} onSignOut={() => void api.logout().finally(() => setState('out'))}>
        <View />
      </Shell>
    </SessionContext.Provider>
  );
}
