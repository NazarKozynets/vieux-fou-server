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

@Module({
  imports: [DatabaseModule, OrdersModule],
  controllers: [PaymentsController],
  providers: [
    {
      provide: Payments,
      inject: [DATABASE, PAYABLE_ORDER_READER],
      useFactory: (database: DatabaseConnection, orders: PayableOrderReader) => {
        const config = readPaymentConfig();
        return new Payments(
          orders,
          new PostgresPaymentsRepository(database.pool),
          [new MonobankGateway(config), new LiqPayGateway(config)],
          config.testMode,
        );
      },
    },
  ],
})
export class PaymentsModule {}
