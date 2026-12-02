import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';

export interface DatabaseSettings {
  url: string;
  poolSize: number;
}
export interface DatabaseConnection {
  pool: Pool;
  close(): Promise<void>;
}

export async function openDatabase(settings: DatabaseSettings): Promise<DatabaseConnection> {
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
      for (const migration of migrations()) {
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
    return { pool, close: async () => pool.end() };
  } catch (error) {
    await pool.end();
    throw error;
  }
}

function migrations() {
  const directory = join(__dirname, 'migrations', 'postgres');
  return readdirSync(directory)
    .filter((file) => /^\d+_.+\.sql$/.test(file))
    .sort()
    .map((version) => ({
      version,
      sql: readFileSync(join(directory, version), 'utf8'),
    }));
}
