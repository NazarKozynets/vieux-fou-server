import { rm } from 'node:fs/promises';

// A clean build cannot ship removed database adapters or obsolete SQL migrations.
await rm(new URL('../dist/', import.meta.url), { recursive: true, force: true });
