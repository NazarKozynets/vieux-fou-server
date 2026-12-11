import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import type { Category, Size } from '../../../catalog/domain/product';
import { ProductResponseDto } from '../../../catalog/presentation/http/product-response.dto';
import type { AdminProduct, AdminProductInput } from '../../application/admin-catalog';

const categories: Category[] = ['tees', 'sweats', 'denim', 'outerwear', 'knit'];
const sizes: Size[] = ['XS', 'S', 'M', 'L', 'XL'];
const slugFormat = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const colorFormat = /^#[0-9a-fA-F]{6}$/;
const imagePath =
  /^\/images\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.(?:avif|gif|jpe?g|png|webp)$/;
const maxPrice = 1_000_000;
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class AdminProductRequestDto implements AdminProductInput {
  @ApiProperty({ pattern: slugFormat.source, maxLength: 100 })
  @IsString()
  @MaxLength(100)
  @Matches(slugFormat)
  slug!: string;

  @ApiProperty({ minLength: 1, maxLength: 120 })
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  name!: string;

  @ApiProperty({ enum: categories })
  @IsIn(categories)
  category!: Category;

  @ApiProperty({ type: 'integer', minimum: 0, maximum: maxPrice })
  @IsInt()
  @Min(0)
  @Max(maxPrice)
  price!: number;

  @ApiProperty({ minLength: 1, maxLength: 80 })
  @Transform(trim)
  @IsString()
  @Length(1, 80)
  color!: string;

  @ApiProperty({ pattern: colorFormat.source })
  @IsString()
  @Matches(colorFormat)
  colorHex!: string;

  @ApiProperty({ pattern: imagePath.source, maxLength: 240, example: '/images/item.webp' })
  @IsString()
  @MaxLength(240)
  @Matches(imagePath)
  image!: string;

  @ApiPropertyOptional({
    type: 'array',
    items: { type: 'string', maxLength: 240, pattern: imagePath.source },
    maxItems: 8,
    uniqueItems: true,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(8)
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(240, { each: true })
  @Matches(imagePath, { each: true })
  images?: string[];

  @ApiProperty({ minLength: 1, maxLength: 1000 })
  @Transform(trim)
  @IsString()
  @Length(1, 1000)
  description!: string;

  @ApiProperty({ minLength: 1, maxLength: 500 })
  @Transform(trim)
  @IsString()
  @Length(1, 500)
  composition!: string;

  @ApiProperty({ minLength: 1, maxLength: 500 })
  @Transform(trim)
  @IsString()
  @Length(1, 500)
  fit!: string;

  @ApiProperty({ enum: sizes, isArray: true, minItems: 1, uniqueItems: true })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5)
  @ArrayUnique()
  @IsIn(sizes, { each: true })
  sizes!: Size[];

  @ApiPropertyOptional({ minLength: 1, maxLength: 60 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trim)
  @IsString()
  @Length(1, 60)
  tag?: string;

  @ApiProperty({ description: 'Published in the storefront catalog' })
  @IsBoolean()
  active!: boolean;
}

export class AdminProductResponseDto extends ProductResponseDto implements AdminProduct {
  @ApiProperty({ description: 'Published in the storefront catalog' })
  active!: boolean;
}

export class AdminCatalogResponseDto {
  @ApiProperty({ type: [AdminProductResponseDto] })
  items!: AdminProductResponseDto[];
}
