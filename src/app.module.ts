import { Module } from '@nestjs/common';
import { RuntimeConfigModule } from './infrastructure/config/runtime-config.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { OrdersModule } from './modules/orders/orders.module';
import { NewsletterModule } from './modules/newsletter/newsletter.module';
import { HealthModule } from './modules/health/health.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { DeliveryModule } from './modules/delivery/delivery.module';

@Module({
  imports: [
    RuntimeConfigModule,
    CatalogModule,
    OrdersModule,
    NewsletterModule,
    HealthModule,
    DeliveryModule,
    PaymentsModule,
  ],
})
export class AppModule {}
