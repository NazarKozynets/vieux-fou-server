import { Sql } from '../../../infrastructure/database/sql';
import {
  ADMIN_LOGIN_WINDOW_SECONDS,
  ADMIN_SESSION_TTL_MS,
  type AdminAuthStore,
} from '../application/admin-auth';

const MAX_LOGIN_ATTEMPTS = 5;

export class PostgresAdminAuthStore implements AdminAuthStore {
  constructor(private readonly sql: Sql) {}

  async reserveLoginAttempt(): Promise<boolean> {
    // PostgreSQL serializes updates to the owner's bucket across all API processes.
    const rows = await this.sql.rows(
      `WITH boundary AS (
         SELECT statement_timestamp() - (? * INTERVAL '1 second') AS starts_after
       )
       INSERT INTO admin_login_budget (singleton, window_started_at, attempts)
       VALUES (TRUE, statement_timestamp(), 1)
       ON CONFLICT (singleton) DO UPDATE SET
         window_started_at = CASE
           WHEN admin_login_budget.window_started_at <= (SELECT starts_after FROM boundary)
           THEN EXCLUDED.window_started_at ELSE admin_login_budget.window_started_at END,
         attempts = CASE
           WHEN admin_login_budget.window_started_at <= (SELECT starts_after FROM boundary)
           THEN 1 ELSE admin_login_budget.attempts + 1 END
       WHERE admin_login_budget.window_started_at <= (SELECT starts_after FROM boundary)
          OR admin_login_budget.attempts < ?
       RETURNING attempts`,
      [ADMIN_LOGIN_WINDOW_SECONDS, MAX_LOGIN_ATTEMPTS],
    );
    return rows.length > 0;
  }

  async createSession(hash: string): Promise<void> {
    await this.sql.batch([
      { sql: 'DELETE FROM admin_sessions WHERE expires_at <= now()' },
      {
        sql: `INSERT INTO admin_sessions (token_hash, expires_at)
              VALUES (?, now() + (? * INTERVAL '1 millisecond'))`,
        values: [hash, ADMIN_SESSION_TTL_MS],
      },
    ]);
  }

  async hasSession(hash: string): Promise<boolean> {
    const rows = await this.sql.rows(
      'SELECT 1 FROM admin_sessions WHERE token_hash = ? AND expires_at > now()',
      [hash],
    );
    return rows.length > 0;
  }

  async deleteSession(hash: string): Promise<void> {
    await this.sql.rows('DELETE FROM admin_sessions WHERE token_hash = ?', [hash]);
  }
}
