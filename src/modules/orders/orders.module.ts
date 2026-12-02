import { Module } from '@nestjs/common';
import { DATABASE, DatabaseModule } from '../../infrastructure/database/database.module';
import type { DatabaseConnection } from '../../infrastructure/database/database';
import { CatalogModule, CATALOG_READER } from '../catalog/catalog.module';
import type { CatalogReader } from '../catalog/application/catalog-reader';
import { CreateOrderUseCase } from './application/create-order';
import type { OrdersRepository } from './application/orders-repository';
import { PostgresOrdersRepository } from './infrastructure/postgres-orders.repository';
import { CryptoOrderIdentity } from './infrastructure/crypto-order-identity';
import { OrdersController } from './presentation/http/orders.controller';
import { DeliveryModule } from '../delivery/delivery.module';
import { ResolveDeliveryUseCase } from '../delivery/application/resolve-delivery';
import { SavedPayableOrderReader } from './application/payable-order-reader';
import { GetOrderReceiptUseCase } from './application/get-order-receipt';

const ORDERS_REPOSITORY = Symbol('OrdersRepository');
export const PAYABLE_ORDER_READER = Symbol('PayableOrderReader');
@Module({
  imports: [CatalogModule, DatabaseModule, DeliveryModule],
  controllers: [OrdersController],
  providers: [
    {
      provide: GetOrderReceiptUseCase,
      inject: [ORDERS_REPOSITORY],
      useFactory: (orders: OrdersRepository) => new GetOrderReceiptUseCase(orders),
    },
    {
      provide: ORDERS_REPOSITORY,
      inject: [DATABASE],
      useFactory: (database: DatabaseConnection) => new PostgresOrdersRepository(database.pool),
    },
    {
      provide: PAYABLE_ORDER_READER,
      inject: [ORDERS_REPOSITORY],
      useFactory: (orders: OrdersRepository) => new SavedPayableOrderReader(orders),
    },
    {
      provide: CreateOrderUseCase,
      inject: [CATALOG_READER, ORDERS_REPOSITORY, ResolveDeliveryUseCase],
      useFactory: (
        catalog: CatalogReader,
        orders: OrdersRepository,
        delivery: ResolveDeliveryUseCase,
      ) => new CreateOrderUseCase(catalog, orders, new CryptoOrderIdentity(), undefined, delivery),
    },
  ],
  exports: [PAYABLE_ORDER_READER],
})
export class OrdersModule {}
