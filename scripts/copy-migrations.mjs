import { cp } from 'node:fs/promises';
await cp('src/infrastructure/database/migrations', 'dist/infrastructure/database/migrations', {
  recursive: true,
});
