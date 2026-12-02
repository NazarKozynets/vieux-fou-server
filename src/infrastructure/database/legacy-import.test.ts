import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { testDatabase } from '../../../scripts/lib/test-database.mjs';
import { importLegacySqlite } from '../../../scripts/import-sqlite.mjs';
import { openDatabase } from './database';

it('imports legacy records without changing fingerprints and rolls back conflicting imports', async () => {
  const target = await testDatabase();
  const database = await openDatabase({ url: target.url, poolSize: 2 });
  const directory = await mkdtemp(join(tmpdir(), 'vf-import-test-'));
  const source = join(directory, 'legacy.sqlite');
  const legacy = new DatabaseSync(source);
  legacy.exec(`CREATE TABLE orders (id TEXT PRIMARY KEY, request_id TEXT UNIQUE,
    fingerprint TEXT, receipt TEXT, customer TEXT, created_at TEXT);
    CREATE TABLE newsletter (email TEXT PRIMARY KEY, created_at TEXT);`);
  const id = crypto.randomUUID();
  const requestId = crypto.randomUUID();
  const timestamp = '2026-11-02T00:00:00.000Z';
  // This fixture represents every legacy table, not just the HTTP-facing data.
  legacy.exec(
    await readFile(
      'src/infrastructure/database/migrations/postgres/002_prepared_fitting.sql',
      'utf8',
    ).then((sql) => sql.replace('BIGSERIAL PRIMARY KEY', 'INTEGER PRIMARY KEY AUTOINCREMENT')),
  );
  legacy.prepare('INSERT INTO catalog VALUES (?,?,?)').run('test-product', 'test-slug', '{}');
  legacy
    .prepare('INSERT INTO tryon_imports VALUES (?,?,?,?,?)')
    .run(42, 'revision', 'token', 'test-product', timestamp);
  legacy
    .prepare('INSERT INTO tryon_jobs (id,fingerprint,payload,created_at) VALUES (?,?,?,?)')
    .run('job', 'revision', '{}', timestamp);
  legacy
    .prepare('INSERT INTO tryon_previews VALUES (?,?,?,?,?,?)')
    .run('test-product', 'M', 'black', 'profile', 'revision', '{}');
  legacy.exec("UPDATE tryon_settings SET value='true' WHERE name='paused'");
  legacy
    .prepare('INSERT INTO orders VALUES (?,?,?,?,?,?)')
    .run(
      id,
      requestId,
      'legacy-fingerprint',
      JSON.stringify({ id, createdAt: timestamp }),
      JSON.stringify({ email: 'synthetic@example.test' }),
      timestamp,
    );
  legacy.prepare('INSERT INTO newsletter VALUES (?,?)').run('original@example.test', timestamp);
  try {
    const first = await importLegacySqlite(source, database.pool);
    expect(first.orders).toBe(1);
    expect(first.tryon_previews).toBe(1);
    expect(
      (await database.pool.query("SELECT value FROM tryon_settings WHERE name='paused'")).rows[0]
        .value,
    ).toBe('true');
    expect(
      (
        await database.pool.query(
          "INSERT INTO tryon_imports (fingerprint,token,product_id,created_at) VALUES ('next','next','test-product',$1) RETURNING sequence",
          [timestamp],
        )
      ).rows[0].sequence,
    ).toBe('43');
    expect((await database.pool.query('SELECT fingerprint FROM orders')).rows[0].fingerprint).toBe(
      'legacy-fingerprint',
    );
    await importLegacySqlite(source, database.pool);
    expect((await database.pool.query('SELECT count(*)::int AS n FROM orders')).rows[0].n).toBe(1);
    legacy.prepare('INSERT INTO newsletter VALUES (?,?)').run('rollback@example.test', timestamp);
    const rolledBackId = crypto.randomUUID();
    legacy
      .prepare('INSERT INTO orders VALUES (?,?,?,?,?,?)')
      .run(rolledBackId, crypto.randomUUID(), 'new', '{}', '{}', timestamp);
    await database.pool.query(
      "UPDATE newsletter SET created_at = '2020-01-01' WHERE email = 'original@example.test'",
    );
    await expect(importLegacySqlite(source, database.pool)).rejects.toThrow('conflict');
    expect(
      (
        await database.pool.query(
          "SELECT email FROM newsletter WHERE email = 'rollback@example.test'",
        )
      ).rowCount,
    ).toBe(0);
    expect(
      (await database.pool.query('SELECT id FROM orders WHERE id=$1', [rolledBackId])).rowCount,
    ).toBe(0);
    expect(legacy.prepare('SELECT count(*) AS n FROM orders').get()?.n).toBe(2);
  } finally {
    legacy.close();
    await database.close();
    await target.close();
    await rm(directory, { recursive: true });
  }
});
