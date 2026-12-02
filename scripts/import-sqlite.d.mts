import type { Pool } from 'pg';
export function importLegacySqlite(source: string, pool: Pool): Promise<Record<string, number>>;
