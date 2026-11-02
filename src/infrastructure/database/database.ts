import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Pool } from 'pg';

export type DatabaseSettings =
  { driver: 'sqlite'; directory: string } | { driver: 'postgres'; url: string; poolSize: number };
export type DatabaseConnection =
  | { driver: 'sqlite'; connection: DatabaseSync; close(): Promise<void> }
  | { driver: 'postgres'; pool: Pool; close(): Promise<void> };

export async function openDatabase(settings: DatabaseSettings): Promise<DatabaseConnection> {
  if (settings.driver === 'sqlite') {
    mkdirSync(settings.directory, { recursive: true });
    const connection = new DatabaseSync(join(settings.directory, 'vieux-fou.sqlite'));
    try {
      // WAL permits readers alongside a writer; SQLite writes still block this Node thread.
      connection.exec(
        'PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;',
      );
      connection.exec('BEGIN IMMEDIATE');
      try {
        connection.exec(
          'CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)',
        );
        for (const migration of migrations('sqlite')) {
          if (
            connection
              .prepare('SELECT version FROM schema_migrations WHERE version = ?')
              .get(migration.version)
          ) {
            continue;
          }
          connection.exec(migration.sql);
          connection
            .prepare('INSERT INTO schema_migrations VALUES (?, ?)')
            .run(migration.version, new Date().toISOString());
        }
        connection.exec('COMMIT');
      } catch (error) {
        connection.exec('ROLLBACK');
        throw error;
      }
      return { driver: 'sqlite', connection, close: async () => connection.close() };
    } catch (error) {
      connection.close();
      throw error;
    }
  }

  const pool = new Pool({
    connectionString: settings.url,
    max: settings.poolSize,
    connectionTimeoutMillis: 5000,
  });
  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Serialize startup migrations across API instances; the transaction releases this lock.
      await client.query('SELECT pg_advisory_xact_lock(68402631)');
      await client.query(
        'CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL)',
      );
      for (const migration of migrations('postgres')) {
        const existing = await client.query(
          'SELECT version FROM schema_migrations WHERE version = $1',
          [migration.version],
        );
        if (existing.rowCount) {
          continue;
        }
        await client.query(migration.sql);
        await client.query('INSERT INTO schema_migrations VALUES ($1, $2)', [
          migration.version,
          new Date().toISOString(),
        ]);
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    return { driver: 'postgres', pool, close: async () => pool.end() };
  } catch (error) {
    await pool.end();
    throw error;
  }
}

function migrations(driver: DatabaseSettings['driver']) {
  const directory = join(__dirname, 'migrations', driver);
  return readdirSync(directory)
    .filter((file) => /^\d+_.+\.sql$/.test(file))
    .sort()
    .map((version) => ({
      version,
      sql: readFileSync(join(directory, version), 'utf8'),
    }));
}
