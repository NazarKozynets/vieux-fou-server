import { Body, Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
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
  ApiServiceUnavailableResponse,
} from '@nestjs/swagger';
import { CreateOrderUseCase } from '../../application/create-order';
import { storeConfig } from '../../domain/shipping-policy';
import { CreateOrderRequestDto } from './create-order.dto';
import { OrderReceiptResponseDto, StoreConfigResponseDto } from './order-receipt.dto';
import { HttpErrorResponseDto } from '../../../../presentation/http/http-error.dto';
import { GetOrderReceiptUseCase } from '../../application/get-order-receipt';
import { OrderReceiptLookupRequestDto } from './order-receipt-lookup.dto';

@ApiTags('Orders')
@Controller()
export class OrdersController {
  constructor(
    @Inject(CreateOrderUseCase) private readonly createOrder: CreateOrderUseCase,
    @Inject(GetOrderReceiptUseCase) private readonly getReceipt: GetOrderReceiptUseCase,
  ) {}

  @Post('orders/receipt')
  @HttpCode(200)
  @ApiOperation({ operationId: 'getSavedOrderReceipt' })
  @ApiOkResponse({ type: OrderReceiptResponseDto })
  @ApiNotFoundResponse({ type: HttpErrorResponseDto })
  @ApiBadRequestResponse({ type: HttpErrorResponseDto })
  @ApiTooManyRequestsResponse({ type: HttpErrorResponseDto })
  @ApiPayloadTooLargeResponse({ type: HttpErrorResponseDto })
  receipt(@Body() body: OrderReceiptLookupRequestDto): Promise<OrderReceiptResponseDto> {
    return this.getReceipt.execute(body.requestId);
  }

  @Post('orders')
  @ApiOperation({ operationId: 'createOrder' })
  @ApiCreatedResponse({ type: OrderReceiptResponseDto })
  @ApiBadRequestResponse({ type: HttpErrorResponseDto })
  @ApiConflictResponse({ type: HttpErrorResponseDto })
  @ApiNotFoundResponse({ type: HttpErrorResponseDto })
  @ApiTooManyRequestsResponse({ type: HttpErrorResponseDto })
  @ApiPayloadTooLargeResponse({ type: HttpErrorResponseDto })
  @ApiServiceUnavailableResponse({ type: HttpErrorResponseDto })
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
