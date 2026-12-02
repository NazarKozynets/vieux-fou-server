import { randomUUID } from 'node:crypto';
import type { DatabaseConnection } from '../../../infrastructure/database/database';
import { Sql, type Statement, type Row } from '../../../infrastructure/database/sql';
import type { Product, Size } from '../../catalog/domain/product';
import {
  publicProfile,
  type FittingJob,
  type QueuedJob,
  type ReadyPreview,
} from '../domain/try-on';

export interface PreviewColor {
  color: string;
  label: string;
  angles: ReadyPreview['angles'];
}
export interface StoredPreview extends ReadyPreview {
  color: string;
  label: string;
}
export class FittingStore {
  private readonly sql: Sql;
  constructor(private readonly database: DatabaseConnection) {
    this.sql = new Sql(database);
  }

  async importOnce(fingerprint: string, product: Product, jobs: FittingJob[]) {
    const token = randomUUID();
    const guard = 'EXISTS (SELECT 1 FROM tryon_imports WHERE fingerprint = ? AND token = ?)';
    const statements: Statement[] = [
      {
        sql: 'INSERT INTO tryon_imports (fingerprint,token,product_id,created_at) VALUES (?,?,?,?) ON CONFLICT(fingerprint) DO NOTHING',
        values: [fingerprint, token, product.id, new Date().toISOString()],
      },
      {
        sql: `INSERT INTO catalog (id,slug,payload) SELECT ?,?,? WHERE ${guard} ON CONFLICT(id) DO UPDATE SET slug=excluded.slug,payload=excluded.payload`,
        values: [product.id, product.slug, JSON.stringify(product), fingerprint, token],
      },
    ];
    for (const job of jobs) {
      statements.push({
        sql: `INSERT INTO tryon_jobs (id,fingerprint,payload,created_at) SELECT ?,?,?,? WHERE ${guard} ON CONFLICT(id) DO NOTHING`,
        values: [job.id, fingerprint, JSON.stringify(job), job.createdAt, fingerprint, token],
      });
    }
    return (await this.sql.batch(statements))[0] > 0;
  }

  async jobs(): Promise<QueuedJob[]> {
    return (await this.sql.rows('SELECT * FROM tryon_jobs ORDER BY created_at,id')).map(mapJob);
  }

  async claim(lease: string, now: number, expires: number): Promise<QueuedJob | undefined> {
    // Competing workers skip rows already leased by another transaction.
    const rows = await this.sql.rows(
      `UPDATE tryon_jobs SET status='running',attempts=attempts+1,error=NULL,lease=?,lease_expires=?
      WHERE id=(SELECT id FROM tryon_jobs WHERE (status='queued' OR (status='running' AND lease_expires < ?))
      AND (SELECT value FROM tryon_settings WHERE name='paused')='false' ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`,
      [lease, expires, now],
    );
    return rows[0] ? mapJob(rows[0]) : undefined;
  }

  async heartbeat(id: string, lease: string, expires: number) {
    return (
      (
        await this.sql.batch([
          {
            sql: "UPDATE tryon_jobs SET lease_expires=? WHERE id=? AND lease=? AND status='running'",
            values: [expires, id, lease],
          },
        ])
      )[0] > 0
    );
  }

  async pause(paused: boolean) {
    await this.sql.batch([
      { sql: "UPDATE tryon_settings SET value=? WHERE name='paused'", values: [String(paused)] },
    ]);
  }

  async isPaused() {
    return (
      (await this.sql.rows("SELECT value FROM tryon_settings WHERE name='paused'"))[0]?.value ===
      'true'
    );
  }

  async retryFailed() {
    await this.sql.batch([
      {
        sql: "UPDATE tryon_jobs SET status='queued',error=NULL,lease=NULL,lease_expires=NULL WHERE status='failed'",
      },
    ]);
  }

  async fail(id: string, lease: string, error: string) {
    return (
      (
        await this.sql.batch([
          {
            sql: "UPDATE tryon_jobs SET status='failed',error=?,lease=NULL,lease_expires=NULL WHERE id=? AND lease=? AND status='running'",
            values: [error.slice(0, 2000), id, lease],
          },
        ])
      )[0] > 0
    );
  }

  async complete(id: string, lease: string, previews: PreviewColor[]): Promise<boolean> {
    const [row] = await this.sql.rows(
      "SELECT * FROM tryon_jobs WHERE id=? AND lease=? AND status='running'",
      [id, lease],
    );
    if (!row) {
      return false;
    }
    const { job } = mapJob(row);
    validatePreviews(job, previews);
    const statements: Statement[] = previews.map((preview) => ({
      sql: `INSERT INTO tryon_previews (product_id,size,color,profile_id,revision,payload)
        SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM tryon_jobs WHERE id=? AND lease=? AND status='running')
        ON CONFLICT(product_id,size,color,profile_id) DO UPDATE SET revision=excluded.revision,payload=excluded.payload
        WHERE (SELECT sequence FROM tryon_imports WHERE fingerprint=excluded.revision) >=
        (SELECT sequence FROM tryon_imports WHERE fingerprint=tryon_previews.revision)`,
      values: [
        job.productId,
        job.variant.size,
        preview.color,
        job.profile.id,
        job.fingerprint,
        JSON.stringify({
          profile: publicProfile(job.profile),
          revision: job.fingerprint,
          ...preview,
        }),
        id,
        lease,
      ],
    }));
    statements.push({
      sql: "UPDATE tryon_jobs SET status='complete',lease=NULL,lease_expires=NULL,error=NULL WHERE id=? AND lease=? AND status='running'",
      values: [id, lease],
    });
    return (await this.sql.batch(statements)).at(-1)! > 0;
  }

  async previews(productId: string, size: Size): Promise<StoredPreview[]> {
    return (
      await this.sql.rows(
        'SELECT payload FROM tryon_previews WHERE product_id=? AND size=? ORDER BY profile_id,color',
        [productId, size],
      )
    ).map((row) => JSON.parse(String(row.payload)) as StoredPreview);
  }
}
function mapJob(row: Row): QueuedJob {
  return {
    job: JSON.parse(String(row.payload)) as FittingJob,
    status: row.status as QueuedJob['status'],
    attempts: Number(row.attempts),
    error: row.error == null ? null : String(row.error),
    lease: row.lease == null ? null : String(row.lease),
  };
}
function validatePreviews(job: FittingJob, previews: PreviewColor[]) {
  const expected = job.variant.colors.map((color) => color.id).sort();
  if (JSON.stringify(previews.map((p) => p.color).sort()) !== JSON.stringify(expected)) {
    throw new Error('Every color must have eight angles');
  }
  for (const preview of previews) {
    if (
      preview.angles.length !== 8 ||
      preview.angles.some((view, i) => view.angle !== i * 45 || !view.url.startsWith('/'))
    ) {
      throw new Error('Expected eight ordered angles');
    }
  }
}
