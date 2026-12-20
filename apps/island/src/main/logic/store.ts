import Database from 'better-sqlite3';
import type { LocalSummary } from '../../shared/types.ts';

export interface LocalEvent {
  ts: number;
  destination: string;
  action: 'allowed' | 'cleaned';
  /** Risk of what was actually sent. */
  score: number;
}

/**
 * The laptop's own record. Text is here only masked (events waiting to be sent)
 * or encrypted (originals, for half an hour).
 */
export function openStore(path: string) {
  const db = new Database(path);
  // Deleted rows are overwritten, so an expired original does not linger in the file.
  db.pragma('secure_delete = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS events (ts INTEGER NOT NULL, destination TEXT NOT NULL, action TEXT NOT NULL, score INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS files (ts INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS seen_notices (id TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS clips (id TEXT PRIMARY KEY, sealed TEXT NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL);
  `);
  return {
    add(e: LocalEvent): void {
      db.prepare('INSERT INTO events (ts, destination, action, score) VALUES (@ts, @destination, @action, @score)').run(e);
    },
    /** A file cleaned in the drop zone. Not a paste: it has not gone anywhere. */
    addFile(ts: number): void {
      db.prepare('INSERT INTO files (ts) VALUES (?)').run(ts);
    },
    /** Totals since the start of the local day. */
    summary(now: number): LocalSummary {
      const since = new Date(now).setHours(0, 0, 0, 0);
      const total = db
        .prepare("SELECT COUNT(*) AS pastes, SUM(action = 'cleaned') AS cleaned, AVG(score) AS exposure FROM events WHERE ts >= ?")
        .get(since) as { pastes: number; cleaned: number | null; exposure: number | null };
      const destinations = db
        .prepare(
          'SELECT destination AS name, COUNT(*) AS pastes, CAST(ROUND(AVG(score)) AS INTEGER) AS risk FROM events WHERE ts >= ? GROUP BY destination ORDER BY pastes DESC, name LIMIT 3',
        )
        .all(since) as LocalSummary['destinations'];
      const files = db.prepare('SELECT COUNT(*) AS n FROM files WHERE ts >= ?').get(since) as { n: number };
      return {
        filesCleaned: files.n,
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
    saveClip(id: string, sealed: string, expiresAt: number): void {
      db.prepare('INSERT OR REPLACE INTO clips (id, sealed, expires_at) VALUES (?, ?, ?)').run(id, sealed, expiresAt);
    },
    clips(): { id: string; sealed: string }[] {
      return db.prepare('SELECT id, sealed FROM clips ORDER BY expires_at').all() as { id: string; sealed: string }[];
    },
    purgeClips(now: number): void {
      db.prepare('DELETE FROM clips WHERE expires_at <= ?').run(now);
    },
    queueOutgoing(body: string): void {
      db.prepare('INSERT INTO outbox (body) VALUES (?)').run(body);
      db.prepare('DELETE FROM outbox WHERE id <= (SELECT MAX(id) FROM outbox) - 1000').run();
    },
    nextOutgoing(): { id: number; body: string } | undefined {
      return db.prepare('SELECT id, body FROM outbox ORDER BY id LIMIT 1').get() as { id: number; body: string } | undefined;
    },
    removeOutgoing(id: number): void {
      db.prepare('DELETE FROM outbox WHERE id = ?').run(id);
    },
    outgoingCount(): number {
      return (db.prepare('SELECT COUNT(*) AS n FROM outbox').get() as { n: number }).n;
    },
    close(): void {
      db.close();
    },
  };
}

export type LocalStore = ReturnType<typeof openStore>;
