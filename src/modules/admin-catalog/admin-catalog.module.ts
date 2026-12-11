import { randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { CATALOG_READER, CatalogModule } from '../catalog/catalog.module';
import { AdminCatalog, type CatalogEditor } from './application/admin-catalog';
import { AdminCatalogController } from './presentation/http/admin-catalog.controller';

@Module({
  imports: [CatalogModule, AdminAuthModule],
  controllers: [AdminCatalogController],
  providers: [
    {
      provide: AdminCatalog,
      inject: [CATALOG_READER],
      useFactory: (catalog: CatalogEditor) => new AdminCatalog(catalog, randomUUID),
    },
  ],
})
export class AdminCatalogModule {}
