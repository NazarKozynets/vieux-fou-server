import { DatabaseSync, backup } from 'node:sqlite';
import { mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

const sourcePath = resolve(process.argv[2] ?? '../data/vieux-fou.sqlite');
const destination = resolve('data/vieux-fou.sqlite');
if (!existsSync(sourcePath)) {
  throw new Error(`Legacy database missing: ${sourcePath}`);
}
if (existsSync(destination)) {
  throw new Error('Destination exists; refusing to overwrite data');
}
await mkdir(dirname(destination), { recursive: true });
const source = new DatabaseSync(sourcePath, { readOnly: true });
try {
  await backup(source, destination);
  const target = new DatabaseSync(destination, { readOnly: true });
  try {
    const integrity = target.prepare('PRAGMA integrity_check').get();
    if (integrity.integrity_check !== 'ok') {
      throw new Error('Database integrity check failed');
    }
    for (const table of ['orders', 'newsletter']) {
      const expected = source.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count;
      const actual = target.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count;
      if (expected !== actual) {
        throw new Error(`Row count mismatch in ${table}`);
      }
      console.log(`${table}: ${actual} rows preserved`);
    }
    console.log(`Verified online SQLite snapshot: ${destination}`);
  } finally {
    target.close();
  }
} finally {
  source.close();
}
