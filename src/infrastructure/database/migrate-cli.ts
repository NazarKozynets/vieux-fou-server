import { readRuntimeConfig } from '../config/runtime-config';
import { openDatabase } from './database';

async function main() {
  const database = await openDatabase(readRuntimeConfig().database);
  try {
    console.log(`Database migrations applied (${database.driver})`);
  } finally {
    await database.close();
  }
}
void main().catch(() => {
  console.error('Database migration failed. Check database configuration and connectivity.');
  process.exitCode = 1;
});
