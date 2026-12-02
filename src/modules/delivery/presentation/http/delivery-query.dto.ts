import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsString, Length, Max, MaxLength, Min } from 'class-validator';
import { carriers, type BranchQuery, type Carrier, type CityQuery } from '../../domain/delivery';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

class CarrierQueryDto {
  @ApiProperty({ enum: carriers })
  @IsIn(carriers)
  carrier!: Carrier;

  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: 100, default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  page = 1;
}

export class DeliveryCitiesQueryDto extends CarrierQueryDto implements CityQuery {
  @ApiProperty({
    minLength: 2,
    maxLength: 100,
    description: 'City name in Ukrainian; at least two characters.',
  })
  @Transform(trim)
  @IsString()
  @Length(2, 100)
  q!: string;
}

export class DeliveryBranchesQueryDto extends CarrierQueryDto implements BranchQuery {
  @ApiProperty({
    maxLength: 200,
    description: 'Opaque city identifier returned by the selected carrier city search.',
  })
  @IsString()
  @Length(1, 200)
  cityId!: string;

  @ApiPropertyOptional({
    maxLength: 100,
    default: '',
    description: 'Branch name, address or number.',
  })
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  q = '';
}
