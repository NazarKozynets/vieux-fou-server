import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const directory = await mkdtemp(join(tmpdir(), 'vf-openapi-'));
process.env.DATABASE_DRIVER = 'sqlite';
process.env.DATA_DIRECTORY = directory;
const require = createRequire(import.meta.url);
const { createApplication } = require('../dist/bootstrap.js');
let app;
try {
  const created = await createApplication();
  app = created.app;
  await app.init();
  const serialized = `${JSON.stringify(created.document, null, 2)}\n`;
  if (process.argv.includes('--check')) {
    const existing = await readFile('openapi/openapi.json', 'utf8');
    if (existing !== serialized) {
      throw new Error('OpenAPI snapshot is stale; run npm run build && npm run openapi:export');
    }
    console.log('OpenAPI snapshot matches the compiled HTTP application');
  } else {
    await mkdir('openapi', { recursive: true });
    await writeFile('openapi/openapi.json', serialized);
    console.log('Exported openapi/openapi.json');
  }
} finally {
  if (app) {
    await app.close();
  }
  await rm(directory, { recursive: true, force: true });
}
