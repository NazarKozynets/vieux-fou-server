import './copy-migrations.mjs';
import { existsSync } from 'node:fs';

// tsc-watch runs an executable directly, so keep startup sequencing in Node rather than a shell command.
if (existsSync('.env')) {
  process.loadEnvFile('.env');
}
await import('../dist/main.js');
