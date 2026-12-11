import { Module } from '@nestjs/common';
import { RuntimeConfigModule } from './infrastructure/config/runtime-config.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { OrdersModule } from './modules/orders/orders.module';
import { NewsletterModule } from './modules/newsletter/newsletter.module';
import { HealthModule } from './modules/health/health.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { DeliveryModule } from './modules/delivery/delivery.module';
import { AdminAuthModule } from './modules/admin-auth/admin-auth.module';
import { AdminCatalogModule } from './modules/admin-catalog/admin-catalog.module';
import { AdminOrdersModule } from './modules/admin-orders/admin-orders.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { NotificationsModule } from './modules/notifications/notifications.module';

export const storeModules = [
  CatalogModule,
  OrdersModule,
  NewsletterModule,
  HealthModule,
  DeliveryModule,
  PaymentsModule,
];
export const adminModules = [
  AdminAuthModule,
  AdminOrdersModule,
  AdminCatalogModule,
  InventoryModule,
  NotificationsModule,
];

@Module({
  imports: [RuntimeConfigModule, ...storeModules, ...adminModules],
})
export class AppModule {}
