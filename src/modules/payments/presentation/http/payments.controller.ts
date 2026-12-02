import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Post,
  Req,
  type RawBodyRequest,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiServiceUnavailableResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { Payments } from '../../application/payments';
import { HttpErrorResponseDto } from '../../../../presentation/http/http-error.dto';
import {
  LiqPayCallbackDto,
  PaymentOptionsDto,
  PaymentRequestDto,
  PaymentSessionDto,
  PaymentWebhookAckDto,
} from './payment.dto';

@ApiTags('Payments')
@ApiBadRequestResponse({ type: HttpErrorResponseDto })
@ApiNotFoundResponse({ type: HttpErrorResponseDto })
@ApiConflictResponse({ type: HttpErrorResponseDto })
@ApiPayloadTooLargeResponse({ type: HttpErrorResponseDto })
@ApiTooManyRequestsResponse({ type: HttpErrorResponseDto })
@ApiServiceUnavailableResponse({ type: HttpErrorResponseDto })
@Controller('payments')
export class PaymentsController {
  constructor(@Inject(Payments) private readonly payments: Payments) {}

  @Get('options')
  @ApiOperation({ operationId: 'getPaymentOptions' })
  @ApiOkResponse({ type: PaymentOptionsDto })
  options(): PaymentOptionsDto {
    return this.payments.options();
  }

  @Post('session')
  @HttpCode(200)
  @ApiOperation({ operationId: 'createPaymentSession' })
  @ApiOkResponse({ type: PaymentSessionDto })
  session(@Body() body: PaymentRequestDto): Promise<PaymentSessionDto> {
    return this.payments.session(body.requestId);
  }

  @Post('status')
  @HttpCode(200)
  @ApiOperation({ operationId: 'getPaymentStatus' })
  @ApiOkResponse({ type: PaymentSessionDto })
  status(@Body() body: PaymentRequestDto): Promise<PaymentSessionDto> {
    return this.payments.status(body.requestId);
  }

  @Post('webhooks/monobank')
  @HttpCode(200)
  @ApiOperation({ operationId: 'monobankPaymentWebhook' })
  @ApiHeader({ name: 'X-Sign', required: true })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: true,
      description: 'Provider JSON; signature verification uses the exact raw body bytes.',
    },
  })
  @ApiOkResponse({ type: PaymentWebhookAckDto })
  async monobank(
    @Req() request: RawBodyRequest<Request>,
    @Headers('x-sign') signature = '',
  ): Promise<PaymentWebhookAckDto> {
    await this.payments.webhook('monobank', { raw: request.rawBody, signature });
    return { received: true };
  }

  @Post('webhooks/liqpay')
  @HttpCode(200)
  @ApiOperation({ operationId: 'liqpayPaymentWebhook' })
  @ApiConsumes('application/x-www-form-urlencoded')
  @ApiBody({ type: LiqPayCallbackDto })
  @ApiOkResponse({ type: PaymentWebhookAckDto })
  async liqpay(@Body() body: LiqPayCallbackDto): Promise<PaymentWebhookAckDto> {
    await this.payments.webhook('liqpay', body);
    return { received: true };
  }
}
