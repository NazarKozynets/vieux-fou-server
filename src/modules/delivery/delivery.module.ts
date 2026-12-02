import { Module } from '@nestjs/common';
import { BrowseDeliveryUseCase } from './application/browse-delivery';
import type { DeliveryDirectory } from './application/delivery-directory';
import { ResolveDeliveryUseCase } from './application/resolve-delivery';
import { JsonTransport } from './infrastructure/json-transport';
import { NovaPoshtaProvider } from './infrastructure/nova-poshta.provider';
import { ProviderDeliveryDirectory } from './infrastructure/provider-delivery-directory';
import { UkrposhtaProvider } from './infrastructure/ukrposhta.provider';
import { DeliveryController } from './presentation/http/delivery.controller';

const DELIVERY_DIRECTORY = Symbol('DeliveryDirectory');

@Module({
  controllers: [DeliveryController],
  providers: [
    {
      provide: DELIVERY_DIRECTORY,
      useFactory: (): DeliveryDirectory => {
        const http = new JsonTransport();
        return new ProviderDeliveryDirectory([
          new NovaPoshtaProvider(process.env.NOVA_POSHTA_API_KEY?.trim() ?? '', http),
          new UkrposhtaProvider(process.env.UKRPOSHTA_BEARER_TOKEN?.trim() ?? '', http),
        ]);
      },
    },
    {
      provide: BrowseDeliveryUseCase,
      inject: [DELIVERY_DIRECTORY],
      useFactory: (directory: DeliveryDirectory) => new BrowseDeliveryUseCase(directory),
    },
    {
      provide: ResolveDeliveryUseCase,
      inject: [DELIVERY_DIRECTORY],
      useFactory: (directory: DeliveryDirectory) => new ResolveDeliveryUseCase(directory),
    },
  ],
  exports: [ResolveDeliveryUseCase],
})
export class DeliveryModule {}
