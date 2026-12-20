import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Api } from './api.ts';

export interface Session {
  api: Api;
  /** Goes up whenever something changed, so that every panel loads again. */
  version: number;
  refresh(): void;
}

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('No session');
  return session;
}

export interface Load<T> {
  data?: T;
  error?: string;
  loading: boolean;
  retry(): void;
}

/** Load from the server. What was there stays on screen while it loads again. */
export function useLoad<T>(load: (api: Api) => Promise<T>, key = ''): Load<T> {
  const { api, version } = useSession();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean; key: string }>({ loading: true, key });

  useEffect(() => {
    let current = true;
    setState((old) => ({ ...(old.key === key ? { data: old.data } : {}), loading: true, key }));
    load(api).then(
      (data) => current && setState({ data, loading: false, key }),
      (error: Error) => current && setState({ error: error.message, loading: false, key }),
    );
    return () => {
      current = false;
    };
    // `load` is a new function on every render; `key` says when it asks something else.
  }, [api, version, attempt, key]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...state, retry };
}
