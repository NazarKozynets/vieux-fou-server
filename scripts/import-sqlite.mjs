import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';

// Explicit allowlist: never interpolate identifiers read from an untrusted database.
const tables = [
  ['orders', ['id', 'request_id', 'fingerprint', 'receipt', 'customer', 'created_at'], ['id']],
  ['newsletter', ['email', 'created_at'], ['email']],
  ['catalog', ['id', 'slug', 'payload'], ['id']],
  [
    'tryon_imports',
    ['sequence', 'fingerprint', 'token', 'product_id', 'created_at'],
    ['fingerprint'],
  ],
  [
    'tryon_jobs',
    [
      'id',
      'fingerprint',
      'payload',
      'status',
      'attempts',
      'error',
      'lease',
      'lease_expires',
      'created_at',
    ],
    ['id'],
  ],
  [
    'tryon_previews',
    ['product_id', 'size', 'color', 'profile_id', 'revision', 'payload'],
    ['product_id', 'size', 'color', 'profile_id'],
  ],
  ['tryon_settings', ['name', 'value'], ['name']],
];

export async function importLegacySqlite(source, pool) {
  const sqlite = new DatabaseSync(resolve(source), { readOnly: true });
  let client;
  try {
    sqlite.exec('BEGIN');
    const integrity = sqlite.prepare('PRAGMA integrity_check').get();
    if (integrity?.integrity_check !== 'ok') {
      throw new Error('Source SQLite integrity check failed');
    }
    const existing = new Set(
      sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type='table'")
        .all()
        .map((row) => row.name),
    );
    if (!existing.has('orders') || !existing.has('newsletter')) {
      throw new Error('Source is not a legacy application database');
    }
    client = await pool.connect();
    await client.query('BEGIN');
    // Block concurrent writes until the complete import commits or rolls back.
    await client.query(
      `LOCK TABLE ${tables.map(([name]) => name).join(',')} IN SHARE ROW EXCLUSIVE MODE`,
    );
    const empty =
      (
        await client.query(
          `SELECT ${tables
            .filter(([name]) => name !== 'tryon_settings')
            .map(([name]) => `(SELECT count(*) FROM ${name})`)
            .join('+')} AS count`,
        )
      ).rows[0].count === '0';
    const counts = {};
    for (const [name, columns, key] of tables) {
      counts[name] = 0;
      if (!existing.has(name)) {
        continue;
      }
      const select = sqlite.prepare(`SELECT ${columns.join(',')} FROM ${name}`);
      // Preserve 64-bit sequence/lease values when binding them to PostgreSQL.
      select.setReadBigInts(true);
      for (const row of select.iterate()) {
        const values = columns.map((column) => row[column]);
        if (empty && name === 'tryon_settings' && row.name === 'paused') {
          await client.query("DELETE FROM tryon_settings WHERE name='paused' AND value='false'");
        }
        const inserted = await client.query(
          `INSERT INTO ${name} (${columns.join(',')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(',')}) ON CONFLICT DO NOTHING`,
          values,
        );
        if (!inserted.rowCount) {
          // PostgreSQL compares JSONB/timestamps using their native types, so a
          // retry tolerates JSON key ordering but never changes saved snapshots.
          const matches = await client.query(
            `SELECT 1 FROM ${name} WHERE ${columns.map((column, i) => `${column} IS NOT DISTINCT FROM $${i + 1}`).join(' AND ')}`,
            values,
          );
          if (matches.rowCount !== 1) {
            throw new Error(
              `Legacy import conflict in ${name} (${key.join(',')}); no records imported`,
            );
          }
        }
        counts[name]++;
      }
    }
    // Explicit legacy sequence values must not collide with the next generated revision.
    await client.query(
      "SELECT setval(pg_get_serial_sequence('tryon_imports','sequence'), GREATEST(COALESCE((SELECT max(sequence) FROM tryon_imports),0),1), EXISTS(SELECT 1 FROM tryon_imports))",
    );
    await client.query('COMMIT');
    return counts;
  } catch (error) {
    if (client) {
      await client.query('ROLLBACK');
    }
    throw error;
  } finally {
    client?.release();
    sqlite.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { values } = parseArgs({ options: { source: { type: 'string' } } });
  if (!values.source) {
    throw new Error('Usage: npm run db:import:sqlite -- --source <legacy.sqlite>');
  }
  const require = createRequire(import.meta.url);
  const { readRuntimeConfig } = require('../dist/infrastructure/config/runtime-config.js');
  const { openDatabase } = require('../dist/infrastructure/database/database.js');
  const database = await openDatabase(readRuntimeConfig().database);
  try {
    const counts = await importLegacySqlite(values.source, database.pool);
    console.log('Legacy import committed; source retained:', JSON.stringify(counts));
  } finally {
    await database.close();
  }
}
