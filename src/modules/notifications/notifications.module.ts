import { Module } from '@nestjs/common';
import { RuntimeConfigModule } from '../../infrastructure/config/runtime-config.module';
import type { DatabaseConnection } from '../../infrastructure/database/database';
import { DATABASE, DatabaseModule } from '../../infrastructure/database/database.module';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { NOTIFICATIONS_STORE } from './application/notifications-store';
import { PostgresNotificationsStore } from './infrastructure/postgres-notifications.store';
import { NotificationsController } from './presentation/http/notifications.controller';
import { RealtimeService } from './realtime.service';

export { attachRealtime, RealtimeService } from './realtime.service';

@Module({
  imports: [AdminAuthModule, DatabaseModule, RuntimeConfigModule],
  controllers: [NotificationsController],
  providers: [
    RealtimeService,
    {
      provide: NOTIFICATIONS_STORE,
      inject: [DATABASE],
      useFactory: (database: DatabaseConnection) => new PostgresNotificationsStore(database.pool),
    },
  ],
  exports: [RealtimeService],
})
export class NotificationsModule {}
