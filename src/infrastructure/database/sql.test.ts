import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { openDatabase } from './database';
import { Sql } from './sql';

it('rolls back earlier batch writes when a later statement fails and releases the transaction', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'vf-batch-rollback-'));
  const database = await openDatabase({ driver: 'sqlite', directory });
  try {
    const sql = new Sql(database);
    await expect(
      sql.batch([
        {
          sql: 'INSERT INTO newsletter VALUES (?, ?)',
          values: ['rollback@example.test', '2026-11-02'],
        },
        { sql: 'INSERT INTO missing_table VALUES (?)', values: ['fail'] },
      ]),
    ).rejects.toThrow();
    expect(await sql.rows('SELECT email FROM newsletter')).toEqual([]);
    await sql.batch([
      { sql: 'INSERT INTO newsletter VALUES (?, ?)', values: ['after@example.test', '2026-11-02'] },
    ]);
    expect(await sql.rows('SELECT email FROM newsletter')).toEqual([
      { email: 'after@example.test' },
    ]);
  } finally {
    await database.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
