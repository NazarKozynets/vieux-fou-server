import { Module } from '@nestjs/common';
import { GetCatalogUseCase } from './application/get-catalog';
import type { CatalogReader } from './application/catalog-reader';
import { StaticCatalogRepository } from './infrastructure/static-catalog.repository';
import { CatalogController } from './presentation/http/catalog.controller';

export const CATALOG_READER = Symbol('CatalogReader');
@Module({
  controllers: [CatalogController],
  providers: [
    { provide: CATALOG_READER, useClass: StaticCatalogRepository },
    {
      provide: GetCatalogUseCase,
      inject: [CATALOG_READER],
      useFactory: (catalog: CatalogReader) => new GetCatalogUseCase(catalog),
    },
  ],
  exports: [CATALOG_READER],
})
export class CatalogModule {}
