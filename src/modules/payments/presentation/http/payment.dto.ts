import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import type {
  Checkout,
  PaymentProvider,
  PaymentSession,
  PaymentStatus,
} from '../../domain/payment';

const providers = ['monobank', 'liqpay', 'cod'];
const statuses = [
  'creating',
  'pending',
  'paid',
  'failed',
  'expired',
  'reversed',
  'reconciliation_required',
  'cod_due',
];

export class PaymentRequestDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Private saved-order capability. Send only in the request body.',
  })
  @IsUUID()
  requestId!: string;
}

export class CheckoutFieldsDto {
  @ApiProperty()
  data!: string;

  @ApiProperty()
  signature!: string;
}

export class CheckoutDto implements Checkout {
  @ApiProperty({ enum: ['redirect', 'form'] })
  kind!: 'redirect' | 'form';

  @ApiProperty({
    format: 'uri',
    description: 'HTTPS bank-hosted checkout. For form, POST fields to this URL.',
  })
  url!: string;

  @ApiPropertyOptional({ type: CheckoutFieldsDto })
  fields?: CheckoutFieldsDto;
}

export class PaymentSessionDto implements PaymentSession {
  @ApiProperty({ enum: statuses })
  status!: PaymentStatus;

  @ApiProperty({ enum: providers })
  provider!: PaymentProvider;

  @ApiPropertyOptional({ type: CheckoutDto })
  checkout?: CheckoutDto;

  @ApiPropertyOptional({
    format: 'date-time',
    description: 'Payment deadline confirmed by the provider.',
  })
  expiresAt?: string;
}

export class PaymentMethodDto {
  @ApiProperty({ enum: providers })
  id!: PaymentProvider;

  @ApiProperty()
  available!: boolean;
}

export class PaymentOptionsDto {
  @ApiProperty({ type: [PaymentMethodDto] })
  methods!: PaymentMethodDto[];
}

export class LiqPayCallbackDto {
  @ApiProperty({ description: 'Base64-encoded provider JSON.' })
  @IsString()
  @MinLength(1)
  @MaxLength(24000)
  data!: string;

  @ApiProperty({ description: 'SHA3-256 signature.' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  signature!: string;
}

export class PaymentWebhookAckDto {
  @ApiProperty({ enum: [true] })
  received!: true;
}
