import type { DatabaseSync } from 'node:sqlite';
import type { NewsletterRepository } from '../application/newsletter-repository';

export class SqliteNewsletterRepository implements NewsletterRepository {
  constructor(private readonly database: DatabaseSync) {}
  async subscribe(email: string, createdAt: string) {
    this.database.prepare('INSERT INTO newsletter (email, created_at) VALUES (?, ?) ON CONFLICT(email) DO NOTHING').run(email, createdAt);
  }
}
