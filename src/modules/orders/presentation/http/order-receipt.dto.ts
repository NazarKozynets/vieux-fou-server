import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CartItemRequestDto, OrderDeliveryRequestDto } from './create-order.dto';
import type { OrderLine, OrderReceipt } from '../../domain/order';
import type { DeliverySnapshot } from '../../../delivery/domain/delivery';
import type { PaymentProvider } from '../../../payments/domain/payment';

export class OrderDeliveryResponseDto extends OrderDeliveryRequestDto implements DeliverySnapshot {
  @ApiProperty() cityName!: string;
  @ApiProperty() branchName!: string;
  @ApiProperty() address!: string;
  @ApiPropertyOptional() postcode?: string;
}

export class OrderLineResponseDto extends CartItemRequestDto implements OrderLine {
  @ApiProperty() name!: string;
  @ApiProperty({ type: 'integer', minimum: 0 }) unitPrice!: number;
}
export class OrderReceiptResponseDto implements OrderReceipt {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() number!: string;
  @ApiProperty({ type: 'integer', minimum: 0 }) subtotal!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) shipping!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) total!: number;
  @ApiProperty({ enum: ['UAH'] }) currency!: 'UAH';
  @ApiProperty({ enum: ['demo', 'placed'] }) status!: 'demo' | 'placed';
  @ApiPropertyOptional({ enum: ['monobank', 'liqpay', 'cod'] }) paymentMethod?: PaymentProvider;
  @ApiPropertyOptional({ type: OrderDeliveryResponseDto }) delivery?: OrderDeliveryResponseDto;
  @ApiProperty({ type: [OrderLineResponseDto] }) items!: OrderLineResponseDto[];
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}
export class StoreConfigResponseDto {
  @ApiProperty({ enum: ['UAH'] }) currency!: 'UAH';
  @ApiProperty({ type: 'integer', minimum: 0 }) shippingPrice!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) freeShippingFrom!: number;
}
