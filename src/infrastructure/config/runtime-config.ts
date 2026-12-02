import type { DatabaseSettings } from '../database/database';

export interface RuntimeConfig {
  host: string;
  port: number;
  corsOrigins: string[];
  database: DatabaseSettings;
  writeLimitPerMinute: number;
}
export function readRuntimeConfig(env: NodeJS.ProcessEnv = process.env): RuntimeConfig {
  if (env.DATABASE_DRIVER && env.DATABASE_DRIVER !== 'postgres') {
    throw new Error('Only PostgreSQL is supported; remove DATABASE_DRIVER and set DATABASE_URL');
  }
  const port = integer(env.PORT ?? '3000', 'PORT', 1, 65535);
  const url = postgresUrl(env);
  if (!/^postgres(?:ql)?:\/\//.test(url)) {
    throw new Error('DATABASE_URL must be a PostgreSQL URL');
  }
  const database: DatabaseSettings = {
    url,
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
function postgresUrl(env: NodeJS.ProcessEnv): string {
  if (env.DATABASE_URL || !env.PGHOST) {
    return required(env.DATABASE_URL, 'DATABASE_URL');
  }
  // Compose supplies raw credentials separately: URI delimiters in passwords
  // must never become URL syntax. The rest of the app still receives one URL.
  const user = encodeURIComponent(required(env.PGUSER, 'PGUSER'));
  const password = encodeURIComponent(required(env.PGPASSWORD, 'PGPASSWORD'));
  const database = encodeURIComponent(required(env.PGDATABASE, 'PGDATABASE'));
  const port = integer(env.PGPORT ?? '5432', 'PGPORT', 1, 65535);
  return `postgresql://${user}:${password}@${env.PGHOST}:${port}/${database}`;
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
