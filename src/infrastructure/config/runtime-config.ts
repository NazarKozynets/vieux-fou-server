import { resolve } from 'node:path';
import type { DatabaseSettings } from '../database/database';

export interface RuntimeConfig {
  host: string;
  port: number;
  corsOrigins: string[];
  database: DatabaseSettings;
  writeLimitPerMinute: number;
}
export function readRuntimeConfig(env: NodeJS.ProcessEnv = process.env): RuntimeConfig {
  const driver = env.DATABASE_DRIVER ?? 'sqlite';
  if (driver !== 'sqlite' && driver !== 'postgres') {
    throw new Error('DATABASE_DRIVER must be sqlite or postgres');
  }
  const port = integer(env.PORT ?? '3000', 'PORT', 1, 65535);
  const database: DatabaseSettings =
    driver === 'sqlite'
      ? { driver, directory: resolve(env.DATA_DIRECTORY ?? 'data') }
      : {
          driver,
          url: required(env.DATABASE_URL, 'DATABASE_URL'),
          poolSize: integer(env.DB_POOL_SIZE ?? '10', 'DB_POOL_SIZE', 1, 100),
        };
  return {
    host: env.HOST ?? '127.0.0.1',
    port,
    database,
    writeLimitPerMinute: integer(
      env.WRITE_LIMIT_PER_MINUTE ?? '120',
      'WRITE_LIMIT_PER_MINUTE',
      0,
      100000,
    ),
    corsOrigins: (env.CORS_ORIGINS ?? 'http://localhost:3001,http://127.0.0.1:3001')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  };
}
function required(value: string | undefined, name: string) {
  if (!value?.trim()) {
    throw new Error(`${name} is required`);
  }
  return value;
}
function integer(value: string, name: string, min: number, max: number) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return number;
}
