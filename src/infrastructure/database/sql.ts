import type { DatabaseConnection } from './database';

export interface Statement {
  sql: string;
  values?: (string | number | null)[];
}
export type Row = Record<string, unknown>;
export class Sql {
  constructor(private readonly db: DatabaseConnection) {}
  async rows(sql: string, values: Statement['values'] = []): Promise<Row[]> {
    if (this.db.driver === 'sqlite') {
      return this.db.connection.prepare(sql).all(...values) as Row[];
    }
    return (await this.db.pool.query(parameters(sql), values)).rows as Row[];
  }

  async batch(statements: Statement[]): Promise<number[]> {
    // A batch owns one connection and transaction: every statement commits or none does.
    if (this.db.driver === 'sqlite') {
      const db = this.db.connection;
      db.exec('BEGIN IMMEDIATE');
      try {
        const changes = statements.map(({ sql, values = [] }) =>
          Number(db.prepare(sql).run(...values).changes),
        );
        db.exec('COMMIT');
        return changes;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const changes: number[] = [];
      for (const { sql, values = [] } of statements) {
        changes.push((await client.query(parameters(sql), values)).rowCount ?? 0);
      }
      await client.query('COMMIT');
      return changes;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
// Only internal, static SQL is accepted here; all caller data is bound separately.
function parameters(sql: string) {
  let index = 0;
  return sql.replace(/\?/g, () => '$' + ++index);
}
