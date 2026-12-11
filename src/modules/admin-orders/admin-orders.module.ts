import { Module } from '@nestjs/common';
import type { DatabaseConnection } from '../../infrastructure/database/database';
import { DATABASE, DatabaseModule } from '../../infrastructure/database/database.module';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { ADMIN_ORDERS_STORE } from './application/admin-orders-store';
import { PostgresAdminOrdersStore } from './infrastructure/postgres-admin-orders.store';
import { AdminOrdersController } from './presentation/http/admin-orders.controller';

@Module({
  imports: [AdminAuthModule, DatabaseModule],
  controllers: [AdminOrdersController],
  providers: [
    {
      provide: ADMIN_ORDERS_STORE,
      inject: [DATABASE],
      useFactory: (database: DatabaseConnection) => new PostgresAdminOrdersStore(database.pool),
    },
  ],
})
export class AdminOrdersModule {}
