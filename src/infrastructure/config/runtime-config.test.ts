import { expect, it } from 'vitest';
import { readRuntimeConfig } from './runtime-config';

it('requires an explicit PostgreSQL connection instead of creating a SQLite database', () => {
  expect(() => readRuntimeConfig({})).toThrow('DATABASE_URL');
  expect(() => readRuntimeConfig({ DATABASE_DRIVER: 'sqlite' })).toThrow('PostgreSQL');
});

it('accepts PostgreSQL URLs and bounds the shared pool', () => {
  const url = 'postgresql://app:password@localhost:15432/vieux_fou';
  expect(readRuntimeConfig({ DATABASE_URL: url, DB_POOL_SIZE: '4' }).database).toEqual({
    url,
    poolSize: 4,
  });
  expect(() => readRuntimeConfig({ DATABASE_URL: 'file:old.sqlite' })).toThrow('PostgreSQL');
  expect(() => readRuntimeConfig({ DATABASE_URL: url, DB_POOL_SIZE: '0' })).toThrow('DB_POOL_SIZE');
});

it('encodes raw PostgreSQL container credentials without treating delimiters as URL syntax', () => {
  const password = 'synthetic#/@:%? password';
  const config = readRuntimeConfig({
    PGHOST: 'postgres',
    PGUSER: 'test',
    PGPASSWORD: password,
    PGDATABASE: 'test/db',
  });
  const url = new URL(config.database.url);
  expect(url.hostname).toBe('postgres');
  expect(decodeURIComponent(url.password)).toBe(password);
  expect(decodeURIComponent(url.pathname)).toBe('/test/db');
  expect(() => readRuntimeConfig({ PGHOST: 'postgres' })).toThrow('PGUSER');
});
