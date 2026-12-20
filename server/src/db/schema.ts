import { pgTable, integer as pgInteger, text as pgText } from 'drizzle-orm/pg-core';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// One definition for both databases. Every column is text or integer, which behave the same.
function define(table: typeof sqliteTable, str: typeof text, int: typeof integer) {
  return {
    meta: table('meta', { key: str('key').primaryKey(), value: str('value').notNull() }),
    devices: table('devices', {
      id: str('id').primaryKey(), name: str('name').notNull(), team: str('team').notNull(),
      tokenHash: str('token_hash').notNull(), pseudonym: str('pseudonym').notNull(), createdAt: str('created_at').notNull(),
    }),
    events: table('events', {
      seq: int('seq').primaryKey(), id: str('id').notNull(), type: str('type').notNull(),
      deviceId: str('device_id').notNull(), receivedAt: str('received_at').notNull(),
      payload: str('payload').notNull(), prevHash: str('prev_hash').notNull(), hash: str('hash').notNull(),
    }),
    notices: table('notices', {
      id: str('id').primaryKey(), pseudonym: str('pseudonym').notNull(), caseId: str('case_id').notNull(),
      message: str('message').notNull(), createdAt: str('created_at').notNull(),
    }),
    assets: table('assets', {
      name: str('name').primaryKey(), criticality: int('criticality').notNull(), pieces: str('pieces').notNull(),
    }),
    shares: table('shares', {
      key: str('key').primaryKey(), pseudonym: str('pseudonym').notNull(), asset: str('asset').notNull(),
      destination: str('destination').notNull(), piece: str('piece').notNull(), seq: int('seq').notNull(),
    }),
    cases: table('cases', {
      id: str('id').primaryKey(), key: str('key').notNull(), kind: str('kind').notNull(),
      pseudonym: str('pseudonym').notNull(), destination: str('destination').notNull(), asset: str('asset').notNull(),
      status: str('status').notNull(), expected: int('expected').notNull(), score: int('score').notNull(),
      shared: int('shared').notNull(), total: int('total').notNull(),
      createdAt: str('created_at').notNull(), updatedAt: str('updated_at').notNull(),
    }),
    caseEvents: table('case_events', {
      key: str('key').primaryKey(), caseId: str('case_id').notNull(), seq: int('seq').notNull(),
    }),
    trust: table('trust', {
      match: str('match').primaryKey(), entry: str('entry').notNull(),
    }),
    sightings: table('sightings', {
      match: str('match').primaryKey(), firstSeen: str('first_seen').notNull(),
    }),
  };
}

export type Tables = ReturnType<typeof define>;

export const sqliteTables: Tables = define(sqliteTable, text, integer);
// The pg builders take the same arguments and produce tables the query builder treats alike.
export const pgTables: Tables = define(
  pgTable as unknown as typeof sqliteTable,
  pgText as unknown as typeof text,
  pgInteger as unknown as typeof integer,
);
