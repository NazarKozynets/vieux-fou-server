import assert from 'node:assert/strict';
import { createConnection } from 'node:net';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const directory = await mkdtemp(join(tmpdir(), 'vf-reception-'));
process.env.DATABASE_DRIVER = 'sqlite';
process.env.DATA_DIRECTORY = directory;
const { createApplication } = createRequire(import.meta.url)('../dist/bootstrap.js');
let app;
try {
  ({ app } = await createApplication());
  await app.listen(0, '127.0.0.1');
  const url = new URL(await app.getUrl());
  const incomplete = (payload) =>
    new Promise((resolve, reject) => {
      let response = '';
      const socket = createConnection({ host: '127.0.0.1', port: Number(url.port) }, () =>
        socket.write(payload),
      );
      socket.setTimeout(45_000, () =>
        socket.destroy(new Error('Incomplete request was not bounded')),
      );
      socket.on('data', (data) => {
        response = (response + data).slice(0, 4096);
      });
      socket.on('error', reject);
      socket.on('close', () => {
        try {
          assert.match(response, /^HTTP\/1\.1 408 /);
          resolve();
        } catch (error) {
          reject(error);
        }
      });
    });
  const pending = Promise.all([
    incomplete('GET /api/health HTTP/1.1\r\nHost: localhost\r\nX-Incomplete: '),
    incomplete(
      'POST /api/orders HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{',
    ),
  ]);
  assert.equal((await fetch(`${url.origin}/api/health`)).status, 200);
  await pending;
  console.log('Real incomplete HTTP headers/body receive 408 while health remains available');
} finally {
  if (app) {
    app.getHttpServer().closeAllConnections();
    await app.close();
  }
  await rm(directory, { recursive: true, force: true });
}
