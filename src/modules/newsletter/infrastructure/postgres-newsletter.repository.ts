import type { Pool } from 'pg';
import type { NewsletterRepository } from '../application/newsletter-repository';

export class PostgresNewsletterRepository implements NewsletterRepository {
  constructor(private readonly pool: Pool) {}
  async subscribe(email: string, createdAt: string) {
    await this.pool.query(
      'INSERT INTO newsletter (email, created_at) VALUES ($1, $2) ON CONFLICT(email) DO NOTHING',
      [email, createdAt],
    );
  }
}
