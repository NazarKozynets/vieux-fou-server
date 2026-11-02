import { Module } from '@nestjs/common';
import { DATABASE, DatabaseModule } from '../../infrastructure/database/database.module';
import type { DatabaseConnection } from '../../infrastructure/database/database';
import { SubscribeNewsletterUseCase } from './application/subscribe-newsletter';
import type { NewsletterRepository } from './application/newsletter-repository';
import { SqliteNewsletterRepository } from './infrastructure/sqlite-newsletter.repository';
import { PostgresNewsletterRepository } from './infrastructure/postgres-newsletter.repository';
import { NewsletterController } from './presentation/http/newsletter.controller';

const NEWSLETTER_REPOSITORY = Symbol('NewsletterRepository');
@Module({
  imports: [DatabaseModule],
  controllers: [NewsletterController],
  providers: [
    {
      provide: NEWSLETTER_REPOSITORY,
      inject: [DATABASE],
      useFactory: (database: DatabaseConnection) =>
        database.driver === 'sqlite'
          ? new SqliteNewsletterRepository(database.connection)
          : new PostgresNewsletterRepository(database.pool),
    },
    {
      provide: SubscribeNewsletterUseCase,
      inject: [NEWSLETTER_REPOSITORY],
      useFactory: (repository: NewsletterRepository) => new SubscribeNewsletterUseCase(repository),
    },
  ],
})
export class NewsletterModule {}
