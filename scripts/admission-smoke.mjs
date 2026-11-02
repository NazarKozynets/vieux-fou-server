import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const directory = await mkdtemp(join(tmpdir(), 'vf-admission-'));
process.env.DATABASE_DRIVER = 'sqlite';
process.env.DATA_DIRECTORY = directory;
process.env.WRITE_LIMIT_PER_MINUTE = '2';
const { createApplication } = createRequire(import.meta.url)('../dist/bootstrap.js');
let app;
try {
  ({ app } = await createApplication());
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl();
  const post = (body, extraHeaders = {}, path = '/api/newsletter') =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...extraHeaders },
      body: JSON.stringify(body),
    });
  assert.equal((await post({ email: 'a'.repeat(17_000) })).status, 413);
  for (let i = 0; i < 2; i++) {
    assert.equal((await post({ email: 'test@example.test', consent: true })).status, 201);
  }
  const limited = await post(
    { email: 'other@example.test', consent: true },
    { 'x-forwarded-for': '203.0.113.99', origin: 'http://localhost:3001' },
    '/API/NEWSLETTER/',
  );
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('access-control-allow-origin'), 'http://localhost:3001');
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  assert.equal((await fetch(`${base}/api/health`)).status, 200);
  assert.equal((await fetch(`${base}/api/products`)).status, 200);
  console.log(
    'HTTP write budgets, header-spoof resistance, body limits and independent reads passed',
  );
} finally {
  if (app) {
    await app.close();
  }
  await rm(directory, { recursive: true, force: true });
}
