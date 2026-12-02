import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  carriers,
  type BranchOption,
  type Carrier,
  type CityOption,
  type DeliveryOptions,
  type DirectoryPage,
} from '../../domain/delivery';

export class CarrierOptionResponseDto {
  @ApiProperty({ enum: carriers })
  id!: Carrier;

  @ApiProperty({
    description: 'Server credentials are configured. Provider requests may still fail temporarily.',
  })
  available!: boolean;
}

export class DeliveryOptionsResponseDto implements DeliveryOptions {
  @ApiProperty({ enum: ['UA'] })
  country!: 'UA';

  @ApiProperty({ type: [CarrierOptionResponseDto] })
  carriers!: CarrierOptionResponseDto[];
}

export class DeliveryCityResponseDto implements CityOption {
  @ApiProperty({ description: 'Opaque carrier-specific city identifier.' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  region!: string;
}

export class DeliveryBranchResponseDto implements BranchOption {
  @ApiProperty({ description: 'Opaque carrier-specific branch identifier.' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  address!: string;

  @ApiPropertyOptional({ pattern: '^\\d{5}$' })
  postcode?: string;

  @ApiProperty({ enum: ['branch', 'locker'] })
  kind!: 'branch' | 'locker';
}

export class DeliveryCitiesResponseDto implements DirectoryPage<CityOption> {
  @ApiProperty({ type: [DeliveryCityResponseDto], maxItems: 20 })
  items!: DeliveryCityResponseDto[];

  @ApiProperty()
  hasMore!: boolean;
}

export class DeliveryBranchesResponseDto implements DirectoryPage<BranchOption> {
  @ApiProperty({ type: [DeliveryBranchResponseDto], maxItems: 30 })
  items!: DeliveryBranchResponseDto[];

  @ApiProperty()
  hasMore!: boolean;
}
