import { testDatabase } from './lib/test-database.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const target = await testDatabase();
process.env.DATABASE_DRIVER = 'postgres';
process.env.DATABASE_URL = target.url;
const require = createRequire(import.meta.url);
const { createApplication } = require('../dist/bootstrap.js');
let app;
try {
  const created = await createApplication();
  app = created.app;
  await app.init();
  const checkOnly = process.argv.includes('--check');
  if (!checkOnly) {
    await mkdir('openapi', { recursive: true });
  }
  const snapshots = [
    ['openapi/openapi.json', created.document],
    ['openapi/admin.openapi.json', created.adminDocument],
  ];
  for (const [file, document] of snapshots) {
    const serialized = `${JSON.stringify(document, null, 2)}\n`;
    if (checkOnly) {
      const existing = await readFile(file, 'utf8');
      if (existing.replaceAll('\r\n', '\n') !== serialized) {
        throw new Error(`${file} is stale; run npm run build && npm run openapi:export`);
      }
      console.log(`${file} matches the compiled HTTP application`);
    } else {
      await writeFile(file, serialized);
      console.log(`Exported ${file}`);
    }
  }
} finally {
  if (app) {
    await app.close();
  }
  await target.close();
}
