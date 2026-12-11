import { Module } from '@nestjs/common';
import { GetCatalogUseCase } from './application/get-catalog';
import type { StorefrontCatalogReader } from './application/catalog-reader';
import { DATABASE, DatabaseModule } from '../../infrastructure/database/database.module';
import type { DatabaseConnection } from '../../infrastructure/database/database';
import { DatabaseCatalogRepository } from './infrastructure/database-catalog.repository';
import { products } from './infrastructure/products';
import { CatalogController } from './presentation/http/catalog.controller';

export const CATALOG_READER = Symbol('CatalogReader');
@Module({
  imports: [DatabaseModule],
  controllers: [CatalogController],
  providers: [
    {
      provide: CATALOG_READER,
      inject: [DATABASE],
      useFactory: async (database: DatabaseConnection) => {
        const catalog = new DatabaseCatalogRepository(database);
        await catalog.seed(products);
        return catalog;
      },
    },
    {
      provide: GetCatalogUseCase,
      inject: [CATALOG_READER],
      useFactory: (catalog: StorefrontCatalogReader) => new GetCatalogUseCase(catalog),
    },
  ],
  exports: [CATALOG_READER],
})
export class CatalogModule {}
