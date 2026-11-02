import type { DatabaseSync, StatementSync } from 'node:sqlite';
import type { NewsletterRepository } from '../application/newsletter-repository';

export class SqliteNewsletterRepository implements NewsletterRepository {
  private readonly insert: StatementSync;

  constructor(database: DatabaseSync) {
    this.insert = database.prepare(
      'INSERT INTO newsletter (email, created_at) VALUES (?, ?) ON CONFLICT(email) DO NOTHING',
    );
  }

  async subscribe(email: string, createdAt: string) {
    this.insert.run(email, createdAt);
  }
}
