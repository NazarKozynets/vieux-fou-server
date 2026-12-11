import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type {
  Category,
  Product,
  Size,
  SizeAvailability,
  SizeMeasurement,
} from '../../domain/product';

const sizes: Size[] = ['XS', 'S', 'M', 'L', 'XL'];

export class SizeMeasurementResponseDto implements SizeMeasurement {
  @ApiProperty({ enum: sizes }) size!: Size;
  @ApiProperty({ minimum: 0, exclusiveMinimum: true }) widthCm!: number;
  @ApiProperty({ minimum: 0, exclusiveMinimum: true }) lengthCm!: number;
}

export class SizeAvailabilityResponseDto implements SizeAvailability {
  @ApiProperty({ enum: sizes }) size!: Size;
  @ApiProperty({ description: 'The size has configured stock and at least one available unit' })
  available!: boolean;
}

export class ProductResponseDto implements Product {
  @ApiProperty() id!: string;
  @ApiProperty() slug!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: ['tees', 'sweats', 'denim', 'outerwear', 'knit'] }) category!: Category;
  @ApiProperty({ minimum: 0, type: 'integer' }) price!: number;
  @ApiProperty() color!: string;
  @ApiProperty() colorHex!: string;
  @ApiProperty() image!: string;
  @ApiPropertyOptional({ type: [String] }) images?: string[];
  @ApiProperty() description!: string;
  @ApiProperty() composition!: string;
  @ApiProperty() fit!: string;
  @ApiProperty({ enum: sizes, isArray: true }) sizes!: Size[];
  @ApiPropertyOptional() tag?: string;
  @ApiPropertyOptional() modelId?: string;
  @ApiPropertyOptional() modelName?: string;
  @ApiPropertyOptional({ type: [SizeMeasurementResponseDto] }) measurements?: SizeMeasurement[];
  @ApiPropertyOptional({ type: [SizeAvailabilityResponseDto] }) availability?: SizeAvailability[];
}
