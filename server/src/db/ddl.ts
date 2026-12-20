const TABLES = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, name TEXT NOT NULL, team TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, pseudonym TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, type TEXT NOT NULL, device_id TEXT NOT NULL, received_at TEXT NOT NULL, payload TEXT NOT NULL, prev_hash TEXT NOT NULL UNIQUE, hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notices (id TEXT PRIMARY KEY, pseudonym TEXT NOT NULL, case_id TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS assets (name TEXT PRIMARY KEY, criticality INTEGER NOT NULL, pieces TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS shares (key TEXT PRIMARY KEY, pseudonym TEXT NOT NULL, asset TEXT NOT NULL, destination TEXT NOT NULL, piece TEXT NOT NULL, seq INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS cases (id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, pseudonym TEXT NOT NULL, destination TEXT NOT NULL, asset TEXT NOT NULL, status TEXT NOT NULL, expected INTEGER NOT NULL, score INTEGER NOT NULL, shared INTEGER NOT NULL, total INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS case_events (key TEXT PRIMARY KEY, case_id TEXT NOT NULL, seq INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS trust (match TEXT PRIMARY KEY, entry TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sightings (match TEXT PRIMARY KEY, first_seen TEXT NOT NULL);
`;

const sqliteTrigger = (verb: string): string =>
  `CREATE TRIGGER IF NOT EXISTS events_no_${verb.toLowerCase()} BEFORE ${verb} ON events BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;`;

export const SQLITE_DDL = TABLES + sqliteTrigger('UPDATE') + sqliteTrigger('DELETE');

export const PG_DDL = `${TABLES}
CREATE OR REPLACE FUNCTION hussh_append_only() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'events are append-only'; END $$;
DROP TRIGGER IF EXISTS events_append_only ON events;
CREATE TRIGGER events_append_only BEFORE UPDATE OR DELETE ON events FOR EACH ROW EXECUTE FUNCTION hussh_append_only();
DROP TRIGGER IF EXISTS events_no_truncate ON events;
CREATE TRIGGER events_no_truncate BEFORE TRUNCATE ON events FOR EACH STATEMENT EXECUTE FUNCTION hussh_append_only();
`;
