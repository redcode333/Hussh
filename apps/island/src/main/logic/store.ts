import Database from 'better-sqlite3';
import type { Summary } from '../../shared/types.ts';

export interface LocalEvent {
  ts: number;
  destination: string;
  action: 'allowed' | 'cleaned';
  /** Risk of what was actually sent. */
  score: number;
}

/** The laptop's own record. It holds no text and no values. */
export function openStore(path: string) {
  const db = new Database(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS events (ts INTEGER NOT NULL, destination TEXT NOT NULL, action TEXT NOT NULL, score INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS seen_notices (id TEXT PRIMARY KEY);
  `);
  return {
    add(e: LocalEvent): void {
      db.prepare('INSERT INTO events (ts, destination, action, score) VALUES (@ts, @destination, @action, @score)').run(e);
    },
    /** Totals since the start of the local day. */
    summary(now: number): Summary {
      const since = new Date(now).setHours(0, 0, 0, 0);
      const total = db
        .prepare("SELECT COUNT(*) AS pastes, SUM(action = 'cleaned') AS cleaned, AVG(score) AS exposure FROM events WHERE ts >= ?")
        .get(since) as { pastes: number; cleaned: number | null; exposure: number | null };
      const destinations = db
        .prepare(
          'SELECT destination AS name, COUNT(*) AS pastes, CAST(ROUND(AVG(score)) AS INTEGER) AS risk FROM events WHERE ts >= ? GROUP BY destination ORDER BY pastes DESC, name LIMIT 3',
        )
        .all(since) as Summary['destinations'];
      return {
        pastes: total.pastes,
        cleaned: total.cleaned ?? 0,
        exposure: total.exposure === null ? null : Math.round(total.exposure),
        destinations,
      };
    },
    get(key: string): string | undefined {
      return (db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value;
    },
    set(key: string, value: string): void {
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value);
    },
    markSeen(id: string): void {
      db.prepare('INSERT OR IGNORE INTO seen_notices (id) VALUES (?)').run(id);
    },
    isSeen(id: string): boolean {
      return db.prepare('SELECT 1 FROM seen_notices WHERE id = ?').get(id) !== undefined;
    },
    close(): void {
      db.close();
    },
  };
}

export type LocalStore = ReturnType<typeof openStore>;
