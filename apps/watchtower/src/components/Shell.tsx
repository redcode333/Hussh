import type { ReactNode } from 'react';
import { useLoad } from '../hooks.ts';
import { plural } from '../words.ts';
import { Owl } from './ui.tsx';

export const PAGES = [
  ['today', 'Today'], ['cases', 'Cases'], ['whispers', 'Whispers'], ['tools', 'AI tools'],
  ['audit', 'Audit log'], ['policies', 'Policies'], ['words', 'Company words'], ['settings', 'Settings'],
] as const;
export type Page = (typeof PAGES)[number][0];

export function Shell({ page, title, onSignOut, children }: { page: Page; title: string; onSignOut: () => void; children: ReactNode }) {
  const org = useLoad((api) => api.org());
  const cases = useLoad((api) => api.cases());
  const chain = useLoad((api) => api.verify());
  const open = cases.data?.filter((c) => c.status === 'open').length ?? 0;
  const now = new Date();

  return (
    <div className="shell">
      <nav aria-label="Watchtower">
        <div className="brand">
          <Owl /> Hussh
        </div>
        <div className="card">
          <strong>{org.data ? plural(org.data.devices, 'laptop') : '…'}</strong>
          <span className="muted">registered</span>
        </div>
        <span className="label">Watchtower</span>
        {PAGES.map(([id, name]) => (
          <a key={id} href={`#/${id}`} className={id === 'words' ? 'under' : undefined} aria-current={id === page ? 'page' : undefined}>
            {name}
            {id === 'cases' && open > 0 && <span className="chip chip-red">{open} open</span>}
          </a>
        ))}
        <div className="card chain">
          <strong className={chain.data ? (chain.data.ok ? 'intact' : 'broken') : ''}>
            {chain.error ? 'Audit chain not checked' : !chain.data ? 'Checking the audit chain…' : chain.data.ok ? 'Audit chain intact' : 'Audit chain broken'}
          </strong>
          <span className="muted">
            {chain.data ? `${plural(chain.data.count, 'entry', 'entries')} checked. ` : ''}Only masked text and hashes reach this console.
          </span>
        </div>
        <div className="me">
          <span className="muted">Signed in as admin</span>
          <button type="button" className="button quiet" onClick={onSignOut}>
            Sign out
          </button>
        </div>
      </nav>
      <main>
        <div className="crumbs muted">
          <span>Watchtower / {title}</span>
          <span>
            {now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} ·{' '}
            {now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })}
          </span>
        </div>
        {children}
      </main>
    </div>
  );
}
