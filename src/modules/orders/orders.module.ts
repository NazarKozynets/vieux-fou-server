import { Module } from '@nestjs/common';
import { DATABASE, DatabaseModule } from '../../infrastructure/database/database.module';
import type { DatabaseConnection } from '../../infrastructure/database/database';
import { CatalogModule, CATALOG_READER } from '../catalog/catalog.module';
import type { CatalogReader } from '../catalog/application/catalog-reader';
import { CreateOrderUseCase } from './application/create-order';
import type { OrdersRepository } from './application/orders-repository';
import { SqliteOrdersRepository } from './infrastructure/sqlite-orders.repository';
import { PostgresOrdersRepository } from './infrastructure/postgres-orders.repository';
import { CryptoOrderIdentity } from './infrastructure/crypto-order-identity';
import { OrdersController } from './presentation/http/orders.controller';

const ORDERS_REPOSITORY = Symbol('OrdersRepository');
@Module({
  imports: [CatalogModule, DatabaseModule],
  controllers: [OrdersController],
  providers: [
    {
      provide: ORDERS_REPOSITORY,
      inject: [DATABASE],
      useFactory: (database: DatabaseConnection) =>
        database.driver === 'sqlite'
          ? new SqliteOrdersRepository(database.connection)
          : new PostgresOrdersRepository(database.pool),
    },
    {
      provide: CreateOrderUseCase,
      inject: [CATALOG_READER, ORDERS_REPOSITORY],
      useFactory: (catalog: CatalogReader, orders: OrdersRepository) =>
        new CreateOrderUseCase(catalog, orders, new CryptoOrderIdentity()),
    },
  ],
})
export class OrdersModule {}
