import { Body, Controller, Get, Inject, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiPayloadTooLargeResponse,
} from '@nestjs/swagger';
import { CreateOrderUseCase } from '../../application/create-order';
import { storeConfig } from '../../domain/shipping-policy';
import { CreateOrderRequestDto } from './create-order.dto';
import { OrderReceiptResponseDto, StoreConfigResponseDto } from './order-receipt.dto';
import { HttpErrorResponseDto } from '../../../../presentation/http/http-error.dto';

@ApiTags('Orders')
@Controller()
export class OrdersController {
  constructor(@Inject(CreateOrderUseCase) private readonly createOrder: CreateOrderUseCase) {}
  @Post('orders')
  @ApiOperation({ operationId: 'createOrder' })
  @ApiCreatedResponse({ type: OrderReceiptResponseDto })
  @ApiBadRequestResponse({ type: HttpErrorResponseDto })
  @ApiConflictResponse({ type: HttpErrorResponseDto })
  @ApiNotFoundResponse({ type: HttpErrorResponseDto })
  @ApiTooManyRequestsResponse({ type: HttpErrorResponseDto })
  @ApiPayloadTooLargeResponse({ type: HttpErrorResponseDto })
  create(@Body() body: CreateOrderRequestDto): Promise<OrderReceiptResponseDto> {
    return this.createOrder.execute(body);
  }

  @Get('store-config')
  @ApiOperation({ operationId: 'getStoreConfig' })
  @ApiOkResponse({ type: StoreConfigResponseDto })
  config(): StoreConfigResponseDto {
    return storeConfig;
  }
}
