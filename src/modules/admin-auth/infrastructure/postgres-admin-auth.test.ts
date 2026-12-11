import { describe, expect, it } from 'vitest';
import { testDatabase } from '../../../../scripts/lib/test-database.mjs';
import { openDatabase } from '../../../infrastructure/database/database';
import { Sql } from '../../../infrastructure/database/sql';
import { AdminAuth } from '../application/admin-auth';
import { createAdminPasswordHash, readAdminCredentials } from './admin-credentials';
import { PostgresAdminAuthStore } from './postgres-admin-auth.store';

async function withStore(check: (sql: Sql, store: PostgresAdminAuthStore) => Promise<void>) {
  const target = await testDatabase();
  try {
    const database = await openDatabase({ url: target.url, poolSize: 4 });
    try {
      const sql = new Sql(database);
      await check(sql, new PostgresAdminAuthStore(sql));
    } finally {
      await database.close();
    }
  } finally {
    await target.close();
  }
}

describe('admin auth with PostgreSQL', () => {
  it('atomically admits five attempts and resets the owner-wide budget only after expiry', async () => {
    await withStore(async (sql, store) => {
      const anotherStore = new PostgresAdminAuthStore(sql);
      const decisions = await Promise.all(
        Array.from({ length: 12 }, (_, index) =>
          (index % 2 === 0 ? store : anotherStore).reserveLoginAttempt(),
        ),
      );
      expect(decisions.filter(Boolean)).toHaveLength(5);
      expect(await anotherStore.reserveLoginAttempt()).toBe(false);

      await sql.rows(
        "UPDATE admin_login_budget SET window_started_at = now() - INTERVAL '1 minute'",
      );
      expect(await store.reserveLoginAttempt()).toBe(true);
      expect(await sql.rows('SELECT attempts FROM admin_login_budget')).toEqual([{ attempts: 1 }]);
    });
  });

  it('persists only digests, expires and revokes sessions, and invalidates them after credential rotation', async () => {
    await withStore(async (sql, store) => {
      const password = 'synthetic fixture password';
      const credentials = readAdminCredentials(await createAdminPasswordHash(password))!;
      const auth = new AdminAuth(store, credentials);
      expect(await auth.login('incorrect synthetic password')).toEqual({ status: 'invalid' });
      expect(await sql.rows('SELECT token_hash FROM admin_sessions')).toHaveLength(0);

      const first = await auth.login(password);
      const second = await auth.login(password);
      if (first.status !== 'authenticated' || second.status !== 'authenticated') {
        throw new Error('Fixture login failed');
      }
      expect(first.token).not.toBe(second.token);
      expect(await sql.rows('SELECT token_hash FROM admin_sessions')).toEqual(
        expect.arrayContaining([
          { token_hash: credentials.hashToken(first.token) },
          { token_hash: credentials.hashToken(second.token) },
        ]),
      );
      expect(await auth.isAuthenticated(first.token)).toBe(true);

      const rotated = readAdminCredentials(await createAdminPasswordHash(password))!;
      expect(await new AdminAuth(store, rotated).isAuthenticated(first.token)).toBe(false);

      await auth.logout(first.token);
      expect(await auth.isAuthenticated(first.token)).toBe(false);
      expect(await auth.isAuthenticated(second.token)).toBe(true);

      await sql.rows('UPDATE admin_sessions SET expires_at = now()');
      expect(await auth.isAuthenticated(second.token)).toBe(false);
      expect((await auth.login(password)).status).toBe('authenticated');
      expect(await sql.rows('SELECT token_hash FROM admin_sessions')).toHaveLength(1);
    });
  });
});
