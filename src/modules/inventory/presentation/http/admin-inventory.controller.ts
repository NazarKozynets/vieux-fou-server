import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseEnumPipe,
  Patch,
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
  ApiParam,
  ApiProperty,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';
import { HttpErrorResponseDto } from '../../../../presentation/http/http-error.dto';
import { AdminAuthGuard } from '../../../admin-auth/admin-auth.guard';
import type { Size } from '../../../catalog/domain/product';
import {
  INVENTORY,
  inventorySizes,
  maxPhysical,
  type Inventory,
  type InventoryPosition,
  type PhysicalCount,
} from '../../application/inventory';

class InventoryPositionDto implements InventoryPosition {
  @ApiProperty({ enum: inventorySizes }) size!: Size;
  @ApiProperty({ type: 'integer', minimum: 0, nullable: true }) physical!: number | null;
  @ApiProperty({ type: 'integer', minimum: 0 }) reserved!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) available!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) version!: number;
}

class InventoryResponseDto {
  @ApiProperty({ type: [InventoryPositionDto] }) items!: InventoryPositionDto[];
}

class PhysicalCountDto implements PhysicalCount {
  @ApiProperty({ type: 'integer', minimum: 0, maximum: maxPhysical })
  @IsInt()
  @Min(0)
  @Max(maxPhysical)
  physical!: number;

  @ApiProperty({ type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER })
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  expectedVersion!: number;
}

@ApiTags('Admin inventory')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ type: HttpErrorResponseDto })
@ApiForbiddenResponse({ type: HttpErrorResponseDto })
@ApiServiceUnavailableResponse({ type: HttpErrorResponseDto })
@UseGuards(AdminAuthGuard)
@Controller('admin/inventory')
export class AdminInventoryController {
  constructor(@Inject(INVENTORY) private readonly inventory: Inventory) {}

  @Get(':productId')
  @ApiOperation({ operationId: 'getAdminInventory' })
  @ApiOkResponse({ type: InventoryResponseDto })
  @ApiNotFoundResponse({ type: HttpErrorResponseDto })
  list(@Param('productId') productId: string): Promise<InventoryResponseDto> {
    return this.inventory.list(productId);
  }

  @Patch(':productId/:size')
  @ApiOperation({ operationId: 'updateAdminInventory' })
  @ApiParam({ name: 'size', enum: inventorySizes })
  @ApiOkResponse({ type: InventoryPositionDto })
  @ApiBadRequestResponse({ type: HttpErrorResponseDto })
  @ApiNotFoundResponse({ type: HttpErrorResponseDto })
  @ApiConflictResponse({ type: HttpErrorResponseDto })
  setPhysical(
    @Param('productId') productId: string,
    @Param('size', new ParseEnumPipe(inventorySizes)) size: Size,
    @Body() change: PhysicalCountDto,
  ): Promise<InventoryPositionDto> {
    return this.inventory.setPhysical(productId, size, change);
  }
}
