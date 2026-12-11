import { Module } from '@nestjs/common';
import type { DatabaseConnection } from '../../infrastructure/database/database';
import { DATABASE, DatabaseModule } from '../../infrastructure/database/database.module';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { INVENTORY } from './application/inventory';
import { PostgresInventory } from './infrastructure/postgres-inventory';
import { AdminInventoryController } from './presentation/http/admin-inventory.controller';

@Module({
  imports: [AdminAuthModule, DatabaseModule],
  controllers: [AdminInventoryController],
  providers: [
    {
      provide: INVENTORY,
      inject: [DATABASE],
      useFactory: (database: DatabaseConnection) => new PostgresInventory(database.pool),
    },
  ],
})
export class InventoryModule {}
