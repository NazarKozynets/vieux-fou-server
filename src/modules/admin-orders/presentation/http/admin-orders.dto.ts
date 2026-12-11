import { Transform, Type, type TransformFnParams } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import type { Customer } from '../../../orders/domain/order';
import type { Size } from '../../../catalog/domain/product';
import { inventorySizes } from '../../../inventory/application/inventory';
import { CartItemRequestDto } from '../../../orders/presentation/http/create-order.dto';
import { OrderReceiptResponseDto } from '../../../orders/presentation/http/order-receipt.dto';
import type {
  AdminOrderDetail,
  AdminOrderListQuery,
  AdminOrderPage,
  AdminOrderSummary,
  AdminOverview,
  OrderReturn,
  ReceiveOrderReturn,
} from '../../application/admin-orders-store';
import {
  fulfillmentStatuses,
  trackingNumberPattern,
  type FulfillmentStatus,
} from '../../domain/fulfillment';

function pageNumber({ value }: TransformFnParams): unknown {
  return typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
}

function trim({ value }: TransformFnParams): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

const maxPage = 10_000;
const maxPageSize = 100;
const paymentStatuses = [
  'none',
  'creating',
  'pending',
  'paid',
  'failed',
  'expired',
  'reversed',
  'reconciliation_required',
  'cod_due',
] as const satisfies readonly AdminOrderSummary['paymentStatus'][];

export class AdminOrderQueryDto implements AdminOrderListQuery {
  @ApiPropertyOptional({
    maxLength: 100,
    description: 'Literal search by order or customer details and tracking number.',
  })
  @Transform(trim)
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(100)
  @Matches(/^[^\p{Cc}]*$/u)
  q?: string;

  @ApiPropertyOptional({ enum: fulfillmentStatuses })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(fulfillmentStatuses)
  status?: FulfillmentStatus;

  @ApiPropertyOptional({
    enum: ['paid', 'unpaid'],
    description: 'Confirmed production payment, or any unconfirmed payment state.',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(['paid', 'unpaid'])
  payment?: AdminOrderListQuery['payment'];

  @ApiPropertyOptional({ type: 'integer', default: 1, minimum: 1, maximum: maxPage })
  @Transform(pageNumber)
  @IsInt()
  @Min(1)
  @Max(maxPage)
  page = 1;

  @ApiPropertyOptional({ type: 'integer', default: 25, minimum: 1, maximum: maxPageSize })
  @Transform(pageNumber)
  @IsInt()
  @Min(1)
  @Max(maxPageSize)
  pageSize = 25;
}

export class UpdateAdminOrderDto {
  @ApiPropertyOptional({ enum: fulfillmentStatuses })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(fulfillmentStatuses)
  status?: FulfillmentStatus;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: 40,
    pattern: trackingNumberPattern.source,
  })
  @Transform(trim)
  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @IsString()
  @Matches(trackingNumberPattern)
  trackingNumber?: string | null;
}

export class AdminOrderSummaryDto implements AdminOrderSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() number!: string;
  @ApiProperty() customerName!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: 'integer', minimum: 0 }) total!: number;
  @ApiProperty({ enum: ['UAH'] }) currency!: 'UAH';
  @ApiProperty({ enum: fulfillmentStatuses }) fulfillmentStatus!: FulfillmentStatus;
  @ApiProperty({ enum: paymentStatuses }) paymentStatus!: AdminOrderSummary['paymentStatus'];
  @ApiProperty() paymentTestMode!: boolean;
  @ApiProperty({ type: String, nullable: true }) trackingNumber!: string | null;
}

class AdminOrderCustomerDto implements Customer {
  @ApiProperty() name!: string;
  @ApiProperty({ format: 'email' }) email!: string;
  @ApiProperty() phone!: string;
  @ApiProperty() city!: string;
  @ApiProperty() address!: string;
}

export class AdminOrderDetailDto extends AdminOrderSummaryDto implements AdminOrderDetail {
  @ApiProperty({ type: OrderReceiptResponseDto }) receipt!: OrderReceiptResponseDto;
  @ApiProperty({ type: AdminOrderCustomerDto }) customer!: AdminOrderCustomerDto;
  @ApiPropertyOptional({ type: () => [AdminOrderReturnDto] }) returns?: AdminOrderReturnDto[];
}

class AdminOrderReturnDto implements OrderReturn {
  @ApiProperty() productId!: string;
  @ApiProperty({ enum: inventorySizes }) size!: Size;
  @ApiProperty({ type: 'integer', minimum: 1 }) received!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) sellable!: number;
}

class ReturnItemDto extends CartItemRequestDto {
  @ApiProperty()
  @IsBoolean()
  sellable!: boolean;
}

export class ReceiveOrderReturnDto implements ReceiveOrderReturn {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  requestId!: string;

  @ApiProperty({ type: [ReturnItemDto], minItems: 1, maxItems: 40 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(40)
  @Type(() => ReturnItemDto)
  @ValidateNested({ each: true })
  items!: ReturnItemDto[];
}

export class AdminOrderPageDto implements AdminOrderPage {
  @ApiProperty({ type: [AdminOrderSummaryDto] }) items!: AdminOrderSummaryDto[];
  @ApiProperty({ type: 'integer', minimum: 0 }) total!: number;
  @ApiProperty({ type: 'integer', minimum: 1, maximum: maxPage }) page!: number;
  @ApiProperty({ type: 'integer', minimum: 1, maximum: maxPageSize }) pageSize!: number;
}

export class AdminOverviewDto implements AdminOverview {
  @ApiProperty({ type: 'integer', minimum: 0 }) orderCount!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) paidOrderCount!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) paidTotal!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) toShipCount!: number;
  @ApiProperty({ enum: ['UAH'] }) currency!: 'UAH';
}
