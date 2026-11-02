import { Transform } from 'class-transformer';
import { Equals, IsEmail, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class NewsletterRequestDto {
  @ApiProperty({ format: 'email', maxLength: 254 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ enum: [true], type: Boolean })
  @Equals(true)
  consent!: true;
}
export class NewsletterResponseDto {
  @ApiProperty({ enum: [true], type: Boolean }) subscribed!: true;
}
