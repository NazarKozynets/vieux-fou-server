import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDefined,
  IsEmail,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import type { CartItem, CreateOrderInput, Customer } from '../../domain/order';
import type { Size } from '../../../catalog/domain/product';
import type { DeliverySelection } from '../../../delivery/domain/delivery';
import type { PaymentProvider } from '../../../payments/domain/payment';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;
export class CustomerRequestDto implements Customer {
  @ApiProperty({ minLength: 2, maxLength: 100 })
  @Transform(trim)
  @IsString()
  @Length(2, 100)
  name!: string;

  @ApiProperty({ format: 'email', maxLength: 254 })
  @Transform(trim)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ pattern: '^\\+?[\\d\\s()\\-]{9,22}$' })
  @Transform(trim)
  @IsString()
  @Matches(/^\+?[\d\s()-]{9,22}$/)
  phone!: string;

  @ApiProperty({ minLength: 2, maxLength: 100 })
  @Transform(trim)
  @IsString()
  @Length(2, 100)
  city!: string;

  @ApiProperty({ minLength: 5, maxLength: 250 })
  @Transform(trim)
  @IsString()
  @Length(5, 250)
  address!: string;
}
export class CartItemRequestDto implements CartItem {
  @ApiProperty({ minLength: 1, maxLength: 100 })
  @IsString()
  @Length(1, 100)
  productId!: string;

  @ApiProperty({ enum: ['XS', 'S', 'M', 'L', 'XL'] })
  @IsIn(['XS', 'S', 'M', 'L', 'XL'])
  size!: Size;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: 10 })
  @IsInt()
  @Min(1)
  @Max(10)
  quantity!: number;
}
export class OrderDeliveryRequestDto implements DeliverySelection {
  @ApiProperty({ enum: ['UA'] })
  @IsIn(['UA'])
  country!: 'UA';

  @ApiProperty({ enum: ['nova_poshta', 'ukrposhta'] })
  @IsIn(['nova_poshta', 'ukrposhta'])
  carrier!: DeliverySelection['carrier'];

  @ApiProperty({ minLength: 1, maxLength: 200 })
  @Transform(trim)
  @IsString()
  @Length(1, 200)
  cityId!: string;

  @ApiProperty({ minLength: 1, maxLength: 100 })
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  branchId!: string;
}

export class CreateOrderRequestDto implements CreateOrderInput {
  @ApiPropertyOptional({
    enum: ['monobank', 'liqpay', 'cod'],
    description:
      'Required together with delivery for purchase checkout; omitted only for legacy demo requests.',
  })
  @IsOptional()
  @IsIn(['monobank', 'liqpay', 'cod'])
  paymentMethod?: PaymentProvider;

  @ApiPropertyOptional({ type: OrderDeliveryRequestDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => OrderDeliveryRequestDto)
  delivery?: OrderDeliveryRequestDto;

  @ApiProperty({ type: CustomerRequestDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => CustomerRequestDto)
  customer!: CustomerRequestDto;

  @ApiProperty({ type: [CartItemRequestDto], minItems: 1, maxItems: 20 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CartItemRequestDto)
  items!: CartItemRequestDto[];

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  requestId!: string;
}
