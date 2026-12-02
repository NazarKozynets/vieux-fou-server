import { unavailable } from './provider-error';

export type ProviderRecord = Record<string, unknown>;

export function record(value: unknown): ProviderRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw unavailable();
  }
  return value as ProviderRecord;
}

export function text(value: unknown): string {
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    return String(value);
  }
  return typeof value === 'string' ? value.trim() : '';
}

export function required(value: unknown): string {
  const result = text(value);
  if (!result || result.length > 1_000) {
    throw unavailable();
  }
  return result;
}

export function rows(value: unknown): ProviderRecord[] {
  if (!Array.isArray(value) || value.length > 2_000) {
    throw unavailable();
  }
  return value.map(record);
}
