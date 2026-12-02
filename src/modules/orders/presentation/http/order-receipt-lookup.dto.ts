import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class OrderReceiptLookupRequestDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Private request capability; send only in a POST body.',
  })
  @IsUUID()
  requestId!: string;
}
