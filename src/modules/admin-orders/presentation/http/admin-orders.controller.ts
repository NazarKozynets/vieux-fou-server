import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { HttpErrorResponseDto } from '../../../../presentation/http/http-error.dto';
import { AdminAuthGuard } from '../../../admin-auth/admin-auth.guard';
import { ADMIN_ORDERS_STORE, type AdminOrdersStore } from '../../application/admin-orders-store';
import {
  AdminOrderDetailDto,
  AdminOrderPageDto,
  AdminOrderQueryDto,
  AdminOverviewDto,
  ReceiveOrderReturnDto,
  UpdateAdminOrderDto,
} from './admin-orders.dto';

@ApiTags('Admin orders')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ type: HttpErrorResponseDto })
@ApiForbiddenResponse({ type: HttpErrorResponseDto })
@ApiServiceUnavailableResponse({ type: HttpErrorResponseDto })
@UseGuards(AdminAuthGuard)
@Controller('admin')
export class AdminOrdersController {
  constructor(@Inject(ADMIN_ORDERS_STORE) private readonly orders: AdminOrdersStore) {}

  @Get('orders')
  @ApiOperation({ operationId: 'listAdminOrders' })
  @ApiOkResponse({ type: AdminOrderPageDto })
  @ApiBadRequestResponse({ type: HttpErrorResponseDto })
  list(@Query() query: AdminOrderQueryDto): Promise<AdminOrderPageDto> {
    return this.orders.list(query);
  }

  @Get('orders/:id')
  @ApiOperation({ operationId: 'getAdminOrder' })
  @ApiOkResponse({ type: AdminOrderDetailDto })
  @ApiBadRequestResponse({ type: HttpErrorResponseDto })
  @ApiNotFoundResponse({ type: HttpErrorResponseDto })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<AdminOrderDetailDto> {
    return this.orders.get(id);
  }

  @Patch('orders/:id')
  @ApiOperation({ operationId: 'updateAdminOrder' })
  @ApiOkResponse({ type: AdminOrderDetailDto })
  @ApiBadRequestResponse({ type: HttpErrorResponseDto })
  @ApiNotFoundResponse({ type: HttpErrorResponseDto })
  @ApiConflictResponse({ type: HttpErrorResponseDto })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() patch: UpdateAdminOrderDto,
  ): Promise<AdminOrderDetailDto> {
    return this.orders.update(id, patch);
  }

  @Post('orders/:id/returns')
  @HttpCode(200)
  @ApiOperation({ operationId: 'receiveAdminOrderReturn' })
  @ApiOkResponse({ type: AdminOrderDetailDto })
  @ApiBadRequestResponse({ type: HttpErrorResponseDto })
  @ApiNotFoundResponse({ type: HttpErrorResponseDto })
  @ApiConflictResponse({ type: HttpErrorResponseDto })
  receiveReturn(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() request: ReceiveOrderReturnDto,
  ): Promise<AdminOrderDetailDto> {
    return this.orders.receiveReturn(id, request);
  }

  @Get('overview')
  @ApiOperation({ operationId: 'getAdminOverview' })
  @ApiOkResponse({ type: AdminOverviewDto })
  overview(): Promise<AdminOverviewDto> {
    return this.orders.overview();
  }
}
