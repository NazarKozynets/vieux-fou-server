import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';

const MAX_PASSWORD_LENGTH = 256;

export class AdminLoginDto {
  @ApiProperty({ maxLength: MAX_PASSWORD_LENGTH, writeOnly: true, format: 'password' })
  @IsString()
  @MaxLength(MAX_PASSWORD_LENGTH)
  password!: string;
}

export class AdminSessionDto {
  @ApiProperty({ enum: [true] })
  authenticated!: true;
}
