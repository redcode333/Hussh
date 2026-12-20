import type { ReactNode } from 'react';
import alert from '../assets/owl-alert.svg';
import calm from '../assets/owl-calm.svg';
import happy from '../assets/owl-happy.svg';
import shush from '../assets/owl-shush.svg';
import worried from '../assets/owl-worried.svg';
import type { Load } from '../hooks.ts';

const OWLS = { alert, calm, happy, shush, worried };
export type Mood = keyof typeof OWLS;

export const Owl = ({ mood = 'calm', size = 34 }: { mood?: Mood; size?: number }) => (
  <img src={OWLS[mood]} width={size} height={size} alt="" />
);

export const Failure = ({ message, retry }: { message: string; retry?: () => void }) => (
  <div className="failure" role="alert">
    <span>{message}</span>
    {retry && (
      <button type="button" className="button quiet" onClick={retry}>
        Try again
      </button>
    )}
  </div>
);

/** Loading, error and empty states, the same for every panel. */
export function Loaded<T>({ load, empty, children }: { load: Load<T>; empty?: [(data: T) => boolean, string]; children: (data: T) => ReactNode }) {
  if (load.error) return <Failure message={load.error} retry={load.retry} />;
  if (load.data === undefined) return <p className="muted" aria-busy="true">Loading…</p>;
  if (empty && empty[0](load.data)) return <p className="muted">{empty[1]}</p>;
  return <>{children(load.data)}</>;
}

export const Panel = ({ label, className = '', children }: { label: string; className?: string; children: ReactNode }) => (
  <section aria-label={label} className={`panel ${className}`}>
    {children}
  </section>
);

export function Switch({ label, on, disabled, onChange }: { label: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className="switch" onClick={() => onChange(!on)}>
      <span aria-hidden="true" />
    </button>
  );
}

export const PageTitle = ({ title, children }: { title: string; children?: ReactNode }) => (
  <header className="page-title">
    <h1>{title}</h1>
    {children && <p>{children}</p>}
  </header>
);
