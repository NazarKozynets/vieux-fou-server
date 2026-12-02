import { testDatabase } from '../../../scripts/lib/test-database.mjs';
import { expect, it } from 'vitest';
import { openDatabase } from './database';
import { Sql } from './sql';

it('rolls back earlier batch writes when a later statement fails and releases the transaction', async () => {
  const target = await testDatabase();
  const database = await openDatabase({ url: target.url, poolSize: 2 });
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
    await target.close();
  }
});
