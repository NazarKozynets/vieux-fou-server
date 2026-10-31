import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { Category, Product, Size } from '../../domain/product';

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
  @ApiProperty({ enum: ['XS', 'S', 'M', 'L', 'XL'], isArray: true }) sizes!: Size[];
  @ApiPropertyOptional() tag?: string;
}
