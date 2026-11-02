import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const exec = promisify(execFile);
const name = `vf-review-pg-${randomUUID().slice(0, 8)}`;
const password = randomUUID();
const cwd = fileURLToPath(new URL('..', import.meta.url));
let started = false;
try {
  await exec(
    'docker',
    [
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
    ],
    { timeout: 120_000 },
  );
  started = true;
  let ready = false;
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      await exec('docker', ['exec', name, 'pg_isready', '-U', 'vf_test', '-d', 'vf_test']);
      ready = true;
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  if (!ready) {
    throw new Error('Disposable PostgreSQL did not become ready');
  }
  const { stdout: address } = await exec('docker', ['port', name, '5432/tcp']);
  const port = address.trim().match(/^127\.0\.0\.1:(\d+)$/)?.[1];
  if (!port) {
    throw new Error('Unexpected disposable PostgreSQL port mapping');
  }
  const result = await exec(process.execPath, ['scripts/test-postgres.mjs'], {
    cwd,
    timeout: 90_000,
    env: {
      ...process.env,
      TEST_DATABASE_URL: `postgres://vf_test:${password}@127.0.0.1:${port}/vf_test`,
    },
  });
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
} catch (error) {
  // Never print child-process arguments: they contain the disposable database password.
  process.stderr.write(`${error.stderr || error.message}\n`);
  process.exitCode = 1;
} finally {
  if (started) {
    await exec('docker', ['stop', '--time', '5', name]);
  }
}
