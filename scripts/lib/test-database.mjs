import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const exec = promisify(execFile);

export async function testPostgres() {
  if (process.env.TEST_DATABASE_URL) {
    return { url: process.env.TEST_DATABASE_URL, close: async () => {} };
  }
  const name = `vf-test-pg-${randomUUID().slice(0, 12)}`;
  const password = randomUUID();
  let started = false;
  try {
    await exec('docker', [
      'run',
      '--rm',
      '-d',
      '--name',
      name,
      '-e',
      'POSTGRES_USER=vf_test',
      '-e',
      `POSTGRES_PASSWORD=${password}`,
      '-e',
      'POSTGRES_DB=vf_test',
      '-p',
      '127.0.0.1::5432',
      'postgres:17-alpine',
    ]);
    started = true;
    let ready = false;
    for (let attempt = 0; attempt < 120; attempt++) {
      try {
        await exec('docker', [
          'exec',
          name,
          'pg_isready',
          '-h',
          '127.0.0.1',
          '-U',
          'vf_test',
          '-d',
          'vf_test',
        ]);
        ready = true;
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    if (!ready) {
      throw new Error('Disposable PostgreSQL did not become ready');
    }
    const { stdout } = await exec('docker', ['port', name, '5432/tcp']);
    const port = stdout.trim().match(/^127\.0\.0\.1:(\d+)$/)?.[1];
    if (!port) {
      throw new Error('Unexpected disposable PostgreSQL port mapping');
    }
    return {
      url: `postgres://vf_test:${password}@127.0.0.1:${port}/vf_test`,
      close: async () => {
        await exec('docker', ['stop', '--time', '5', name]);
      },
    };
  } catch {
    if (started) {
      await exec('docker', ['stop', '--time', '5', name]);
    }
    // exec errors include command arguments, so never propagate Docker credentials.
    throw new Error('Cannot start test PostgreSQL; provide TEST_DATABASE_URL or start Docker');
  }
}

export async function testDatabase() {
  const postgres = await testPostgres();
  const admin = new pg.Pool({ connectionString: postgres.url, max: 1 });
  const schema = `vf_test_${randomUUID().replaceAll('-', '')}`;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    const url = new URL(postgres.url);
    // Override search_path on every pooled connection; never run tests in public.
    url.searchParams.set('options', `-c search_path=${schema}`);
    return {
      url: url.toString(),
      close: async () => {
        try {
          await admin.query(`DROP SCHEMA ${schema} CASCADE`);
        } finally {
          await admin.end();
          await postgres.close();
        }
      },
    };
  } catch (error) {
    await admin.end();
    await postgres.close();
    throw error;
  }
}
