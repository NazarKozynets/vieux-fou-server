import { Transform, type TransformFnParams } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsString, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import {
  notificationKinds,
  type Notification,
  type NotificationPage,
  type NotificationQuery,
} from '../../application/notifications-store';

const maxPage = 10_000;
const maxPageSize = 100;
const readFilters = ['unread', 'read'] as const;
const sortOptions = ['newest', 'oldest'] as const;

function pageNumber({ value }: TransformFnParams): unknown {
  return typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
}

export class NotificationQueryDto implements NotificationQuery {
  @ApiPropertyOptional({
    maxLength: 100,
    description: 'Literal search by title, message or linked ID.',
  })
  @Transform(({ value }: TransformFnParams) => (typeof value === 'string' ? value.trim() : value))
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(100)
  @Matches(/^[^\p{Cc}]*$/u)
  q?: string;

  @ApiPropertyOptional({ enum: notificationKinds })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(notificationKinds)
  kind?: NotificationQuery['kind'];

  @ApiPropertyOptional({ enum: readFilters })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(readFilters)
  read?: NotificationQuery['read'];

  @ApiPropertyOptional({ enum: sortOptions, default: 'newest' })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(sortOptions)
  sort?: NotificationQuery['sort'];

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

class NotificationDto implements Notification {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: notificationKinds }) kind!: Notification['kind'];
  @ApiProperty() title!: string;
  @ApiProperty() message!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) readAt!: string | null;
  @ApiPropertyOptional() orderId?: string;
  @ApiPropertyOptional() productId?: string;
}

export class NotificationPageDto implements NotificationPage {
  @ApiProperty({ type: [NotificationDto] }) items!: NotificationDto[];
  @ApiProperty({ type: 'integer', minimum: 0 }) total!: number;
  @ApiProperty({ type: 'integer', minimum: 1, maximum: maxPage }) page!: number;
  @ApiProperty({ type: 'integer', minimum: 1, maximum: maxPageSize }) pageSize!: number;
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Unread notifications across all filters.',
  })
  unreadCount!: number;
}
