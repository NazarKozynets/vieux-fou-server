import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { HttpErrorResponseDto } from '../../../../presentation/http/http-error.dto';
import { AdminAuthGuard } from '../../../admin-auth/admin-auth.guard';
import {
  NOTIFICATIONS_STORE,
  type NotificationsStore,
} from '../../application/notifications-store';
import { NotificationPageDto, NotificationQueryDto } from './notifications.dto';

@ApiTags('Admin notifications')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ type: HttpErrorResponseDto })
@ApiForbiddenResponse({ type: HttpErrorResponseDto })
@ApiServiceUnavailableResponse({ type: HttpErrorResponseDto })
@UseGuards(AdminAuthGuard)
@Controller('admin/notifications')
export class NotificationsController {
  constructor(@Inject(NOTIFICATIONS_STORE) private readonly notifications: NotificationsStore) {}

  @Get()
  @ApiOperation({ operationId: 'listAdminNotifications' })
  @ApiOkResponse({ type: NotificationPageDto })
  @ApiBadRequestResponse({ type: HttpErrorResponseDto })
  list(@Query() query: NotificationQueryDto): Promise<NotificationPageDto> {
    return this.notifications.list(query);
  }

  @Patch(':id/read')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'markAdminNotificationRead' })
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ type: HttpErrorResponseDto })
  @ApiNotFoundResponse({ type: HttpErrorResponseDto })
  async markRead(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.notifications.markRead(id);
  }
}
