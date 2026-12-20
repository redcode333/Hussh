import Database from 'better-sqlite3';
import { drizzle as drizzleSqlite, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { PG_DDL, SQLITE_DDL } from './ddl.ts';
import { pgTables, sqliteTables, type Tables } from './schema.ts';

export interface Store {
  dialect: 'sqlite' | 'postgres';
  db: BetterSQLite3Database;
  t: Tables;
  /** Plain SQL with no parameters. For maintenance and tests. */
  raw(sql: string): Promise<Record<string, unknown>[]>;
  close(): Promise<void>;
}

export interface StoreOptions {
  databaseUrl?: string | undefined;
  sqlitePath: string;
  /** Postgres schema to work in (tests use one each). */
  schema?: string | undefined;
}

export async function openStore({ databaseUrl, sqlitePath, schema }: StoreOptions): Promise<Store> {
  if (databaseUrl) {
    if (schema && !/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error('Bad schema name');
    const pool = new pg.Pool({ connectionString: databaseUrl, ...(schema ? { options: `-c search_path=${schema}` } : {}) });
    if (schema) await pool.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
    await pool.query(PG_DDL);
    return {
      dialect: 'postgres',
      // Same query builder calls, all awaited, so one type serves both.
      db: drizzlePg(pool) as unknown as BetterSQLite3Database,
      t: pgTables,
      raw: async (sql) => (await pool.query(sql)).rows as Record<string, unknown>[],
      close: () => pool.end(),
    };
  }
  const sqlite = new Database(sqlitePath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.exec(SQLITE_DDL);
  return {
    dialect: 'sqlite',
    db: drizzleSqlite(sqlite),
    t: sqliteTables,
    raw: async (sql) => {
      const statement = sqlite.prepare(sql);
      if (statement.reader) return statement.all() as Record<string, unknown>[];
      statement.run();
      return [];
    },
    close: async () => {
      sqlite.close();
    },
  };
}
