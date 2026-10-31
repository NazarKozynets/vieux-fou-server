import { ApiProperty } from '@nestjs/swagger';
import { CartItemRequestDto } from './create-order.dto';
import type { OrderLine, OrderReceipt } from '../../domain/order';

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
  @ApiProperty({ enum: ['demo'] }) status!: 'demo';
  @ApiProperty({ type: [OrderLineResponseDto] }) items!: OrderLineResponseDto[];
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}
export class StoreConfigResponseDto {
  @ApiProperty({ enum: ['UAH'] }) currency!: 'UAH';
  @ApiProperty({ type: 'integer', minimum: 0 }) shippingPrice!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) freeShippingFrom!: number;
}
