import { Module } from '@nestjs/common';
import { DATABASE, DatabaseModule } from '../../infrastructure/database/database.module';
import type { DatabaseConnection } from '../../infrastructure/database/database';
import { OrdersModule, PAYABLE_ORDER_READER } from '../orders/orders.module';
import type { PayableOrderReader } from './application/payable-order-reader';
import { Payments } from './application/payments';
import { PostgresPaymentsRepository } from './infrastructure/postgres-payments.repository';
import { readPaymentConfig } from './infrastructure/payment-config';
import { LiqPayGateway, MonobankGateway } from './infrastructure/providers';
import { PaymentsController } from './presentation/http/payments.controller';
import { PaymentReconciliationWorker } from './infrastructure/payment-reconciliation.worker';

@Module({
  imports: [DatabaseModule, OrdersModule],
  controllers: [PaymentsController],
  providers: [
    {
      provide: PostgresPaymentsRepository,
      inject: [DATABASE],
      useFactory: (database: DatabaseConnection) => new PostgresPaymentsRepository(database.pool),
    },
    {
      provide: Payments,
      inject: [PostgresPaymentsRepository, PAYABLE_ORDER_READER],
      useFactory: (repository: PostgresPaymentsRepository, orders: PayableOrderReader) => {
        const config = readPaymentConfig();
        return new Payments(
          orders,
          repository,
          [new MonobankGateway(config), new LiqPayGateway(config)],
          config.testMode,
        );
      },
    },
    PaymentReconciliationWorker,
  ],
})
export class PaymentsModule {}
