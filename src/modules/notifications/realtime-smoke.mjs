import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import WebSocket from 'ws';
import { testDatabase } from '../../../scripts/lib/test-database.mjs';

const require = createRequire(import.meta.url);
const build = process.argv[2]
  ? resolve(process.argv[2])
  : fileURLToPath(new URL('../../../dist', import.meta.url));
const { createApplication } = require(join(build, 'bootstrap.js'));
const { createAdminPasswordHash } = require(
  join(build, 'modules/admin-auth/infrastructure/admin-credentials.js'),
);
const { CHANGE_CHANNEL, recordChange } = require(
  join(build, 'infrastructure/database/record-change.js'),
);

const target = await testDatabase();
const scopedUrl = new URL(target.url);
const applicationName = `vf-realtime-smoke-${randomUUID()}`;
scopedUrl.searchParams.set('application_name', applicationName);
const pool = new pg.Pool({ connectionString: target.url, max: 2 });
const origin = 'https://crm.example.test';
const password = `Synthetic-owner-${randomUUID()}`;
const applications = [];
const sockets = new Set();

async function eventually(check, timeout = 4_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) {
      return;
    }
    await delay(25);
  }
  assert.ok(await check(), 'Timed out waiting for the expected realtime state');
}

async function startApi() {
  const { app } = await createApplication();
  applications.push(app);
  await app.listen(0, '127.0.0.1');
  return app.getUrl();
}

function connect(base, path, headers) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`${base.replace('http:', 'ws:')}${path}`, {
      headers,
      handshakeTimeout: 2_000,
    });
    sockets.add(socket);
    const events = [];
    let closeCode;
    socket.on('message', (data) => events.push(JSON.parse(data.toString())));
    socket.once('close', (code) => {
      closeCode = code;
      sockets.delete(socket);
    });
    socket.once('open', () =>
      resolve({
        socket,
        events,
        get closeCode() {
          return closeCode;
        },
      }),
    );
    socket.once('unexpected-response', (_request, response) => {
      response.resume();
      socket.terminate();
      resolve(response.statusCode);
    });
    socket.on('error', reject);
  });
}

async function connectWhenListening(base, path, headers) {
  let connection;
  await eventually(async () => {
    connection = await connect(base, path, headers);
    return connection !== 503;
  });
  assert.equal(typeof connection, 'object');
  return connection;
}

async function login(base) {
  const response = await fetch(`${base}/api/admin/auth/login`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie');
  assert.match(cookie, /\bPath=\/api\/admin;/);
  assert.match(cookie, /\bHttpOnly;/);
  assert.match(cookie, /\bSecure;/);
  assert.match(cookie, /\bSameSite=Strict\b/);
  return { Origin: origin, Cookie: cookie.split(';', 1)[0] };
}

async function history(base, headers, filter = '') {
  const response = await fetch(`${base}/api/admin/notifications${filter}`, { headers });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  return response.json();
}

async function write(change, finish = 'COMMIT', beforeFinish) {
  const writer = await pool.connect();
  try {
    await writer.query('BEGIN');
    await recordChange(writer, change);
    await beforeFinish?.();
    await writer.query(finish);
  } catch (error) {
    await writer.query('ROLLBACK');
    throw error;
  } finally {
    writer.release();
  }
}

try {
  process.env.DATABASE_URL = scopedUrl.toString();
  process.env.DB_POOL_SIZE = '1';
  process.env.ADMIN_ORIGIN = origin;
  process.env.ADMIN_PASSWORD_HASH = await createAdminPasswordHash(password);
  const base = await startApi();
  const replica = await startApi();
  const storefront = await connectWhenListening(base, '/api/realtime');
  assert.equal(await connect(base, '/api/admin/realtime', { Origin: origin }), 401);
  assert.equal((await fetch(`${base}/api/admin/notifications`)).status, 401);

  const credentials = await login(base);
  assert.equal(await connect(base, '/api/admin/realtime', { Cookie: credentials.Cookie }), 403);
  assert.equal(
    await connect(base, '/api/admin/realtime', {
      ...credentials,
      Origin: 'https://other.example.test',
    }),
    403,
  );
  assert.equal(
    await connect(base, '/api/admin/realtime', {
      ...credentials,
      Cookie: `${credentials.Cookie}; ${credentials.Cookie}`,
    }),
    401,
  );
  const owner = await connectWhenListening(base, '/api/admin/realtime', credentials);
  const otherOwner = await connectWhenListening(replica, '/api/admin/realtime', credentials);

  const orderChange = {
    type: 'orders.changed',
    notification: {
      key: 'synthetic-order:created',
      kind: 'order.created',
      title: 'Тестове замовлення',
      message: 'Покупець: синтетичні дані; 100% тест',
      orderId: randomUUID(),
    },
  };
  await write(orderChange, 'ROLLBACK', async () => {
    assert.equal((await history(base, credentials)).total, 0);
    assert.deepEqual(owner.events, []);
    assert.deepEqual(storefront.events, []);
  });
  await write(orderChange);
  await write(orderChange);
  await eventually(
    () =>
      owner.events.some(({ type }) => type === 'notifications.changed') &&
      otherOwner.events.some(({ type }) => type === 'orders.changed'),
  );
  await pool.query('SELECT pg_notify($1, $2)', [
    CHANGE_CHANNEL,
    JSON.stringify({ schema: `unrelated_${randomUUID()}`, type: 'catalog.changed' }),
  ]);
  await write({
    type: 'catalog.changed',
    notification: {
      key: 'synthetic-product:sold-out',
      kind: 'stock.sold_out',
      title: 'Розмір закінчився',
      message: 'Синтетичний товар',
      productId: 'test-variant',
    },
  });
  await eventually(
    () =>
      storefront.events.length >= 1 && owner.events.some(({ type }) => type === 'catalog.changed'),
  );
  assert.deepEqual(storefront.events, [{ type: 'catalog.changed' }]);
  assert.ok(owner.events.every((event) => Object.keys(event).join() === 'type'));

  await pool.query(`UPDATE admin_notifications SET created_at = '2026-01-01T00:00:00Z'`);
  const first = await history(base, credentials, '?pageSize=1');
  const second = await history(replica, credentials, '?pageSize=1&page=2');
  assert.equal(first.total, 2);
  assert.equal(first.unreadCount, 2);
  assert.notEqual(first.items[0].id, second.items[0].id);
  assert.equal(
    (await history(base, credentials, '?pageSize=1&sort=oldest')).items[0].id,
    second.items[0].id,
  );
  assert.deepEqual(await history(base, credentials, '?pageSize=1&page=8'), {
    items: [],
    total: 2,
    page: 8,
    pageSize: 1,
    unreadCount: 2,
  });
  const filtered = await history(
    base,
    credentials,
    '?kind=order.created&read=unread&q=%D0%A2%D0%95%D0%A1%D0%A2%D0%9E%D0%92%D0%95',
  );
  assert.equal(filtered.total, 1);
  assert.equal(filtered.unreadCount, 2);
  const notification = filtered.items[0];
  assert.equal(notification.orderId, orderChange.notification.orderId);
  assert.equal('productId' in notification, false);
  assert.equal((await history(base, credentials, '?q=%25')).total, 1);
  for (const invalid of [
    'kind=unknown',
    'read=all',
    'sort=invalid',
    'page=0',
    'pageSize=101',
    'page=1&page=2',
    'extra=1',
    'q=%00',
  ]) {
    assert.equal(
      (await fetch(`${base}/api/admin/notifications?${invalid}`, { headers: credentials })).status,
      400,
      invalid,
    );
  }

  owner.events.length = 0;
  const readUrl = `${base}/api/admin/notifications/${notification.id}/read`;
  assert.equal(
    (await fetch(readUrl, { method: 'PATCH', headers: { Cookie: credentials.Cookie } })).status,
    403,
  );
  const read = () => fetch(readUrl, { method: 'PATCH', headers: credentials });
  assert.deepEqual(
    (await Promise.all([read(), read()])).map((response) => response.status),
    [204, 204],
  );
  await eventually(() => owner.events.length >= 1);
  assert.deepEqual(owner.events, [{ type: 'notifications.changed' }]);
  const readItem = (await history(base, credentials, '?read=read')).items[0];
  assert.ok(readItem.readAt);
  assert.equal((await read()).status, 204);
  assert.equal((await history(base, credentials, '?read=read')).items[0].readAt, readItem.readAt);
  assert.equal(
    (
      await fetch(`${base}/api/admin/notifications/${randomUUID()}/read`, {
        method: 'PATCH',
        headers: credentials,
      })
    ).status,
    404,
  );

  const listeners = await pool.query(
    `SELECT pid FROM pg_stat_activity WHERE application_name = $1 AND query IN ($2, 'SELECT 1')`,
    [applicationName, `LISTEN ${CHANGE_CHANNEL}`],
  );
  assert.equal(listeners.rowCount, 2);
  for (const { pid } of listeners.rows) {
    assert.equal(
      (await pool.query('SELECT pg_terminate_backend($1) AS terminated', [pid])).rows[0].terminated,
      true,
    );
  }
  await eventually(() =>
    [storefront, owner, otherOwner].every((connection) => connection.closeCode === 1012),
  );
  await write({
    type: 'orders.changed',
    notification: { ...orderChange.notification, key: 'synthetic-order:missed' },
  });
  const resumedStorefront = await connectWhenListening(base, '/api/realtime');
  const resumedOwner = await connectWhenListening(base, '/api/admin/realtime', credentials);
  const resumedOtherOwner = await connectWhenListening(replica, '/api/admin/realtime', credentials);
  assert.equal((await history(base, credentials)).total, 3);
  await write({ type: 'catalog.changed' });
  await eventually(
    () =>
      resumedOtherOwner.events.some(({ type }) => type === 'catalog.changed') &&
      resumedStorefront.events.length === 1,
  );
  assert.deepEqual(resumedStorefront.events, [{ type: 'catalog.changed' }]);

  assert.equal(
    (await fetch(`${replica}/api/admin/auth/session`, { method: 'DELETE', headers: credentials }))
      .status,
    204,
  );
  await eventually(() => resumedOwner.closeCode === 1008 && resumedOtherOwner.closeCode === 1008);
  assert.equal(await connect(base, '/api/admin/realtime', credentials), 401);
  const expiring = await login(base);
  const expiringOwner = await connectWhenListening(base, '/api/admin/realtime', expiring);
  await pool.query(
    `UPDATE admin_sessions SET expires_at = statement_timestamp() + INTERVAL '400 milliseconds'`,
  );
  await eventually(() => expiringOwner.closeCode === 1008, 6_500);
  assert.equal(await connect(base, '/api/admin/realtime', expiring), 401);

  const blocked = await login(base);
  const blockedOwner = await connectWhenListening(base, '/api/admin/realtime', blocked);
  const blocker = await pool.connect();
  try {
    await blocker.query('BEGIN');
    await blocker.query('LOCK TABLE admin_sessions IN ACCESS EXCLUSIVE MODE');
    await write({ type: 'orders.changed' });
    await eventually(() => blockedOwner.closeCode === 1008, 6_500);
    assert.deepEqual(blockedOwner.events, []);
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
  }
  assert.equal(resumedStorefront.socket.readyState, WebSocket.OPEN);
  console.log(
    'Realtime smoke passed: PostgreSQL commit/reconnect, both WebSockets and the owner history',
  );
} finally {
  await Promise.all(
    [...sockets].map(async (socket) => {
      const closed = once(socket, 'close').catch(() => {});
      socket.terminate();
      await closed;
    }),
  );
  await Promise.all(applications.map((app) => app.close()));
  await pool.end();
  await target.close();
}
