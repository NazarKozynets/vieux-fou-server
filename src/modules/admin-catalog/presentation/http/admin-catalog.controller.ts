import { Body, Controller, Get, Inject, Param, Patch, Post, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { HttpErrorResponseDto } from '../../../../presentation/http/http-error.dto';
import { AdminAuthGuard } from '../../../admin-auth/admin-auth.guard';
import { AdminCatalog } from '../../application/admin-catalog';
import {
  AdminCatalogResponseDto,
  AdminProductRequestDto,
  AdminProductResponseDto,
  CatalogModelRequestDto,
  CatalogModelResponseDto,
  CatalogModelsResponseDto,
} from './admin-product.dto';

@ApiTags('Admin catalog')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ type: HttpErrorResponseDto })
@ApiForbiddenResponse({ type: HttpErrorResponseDto })
@ApiServiceUnavailableResponse({ type: HttpErrorResponseDto })
@UseGuards(AdminAuthGuard)
@Controller('admin/catalog')
export class AdminCatalogController {
  constructor(@Inject(AdminCatalog) private readonly catalog: AdminCatalog) {}

  @Get()
  @ApiOkResponse({ type: AdminCatalogResponseDto })
  list(): Promise<AdminCatalogResponseDto> {
    return this.catalog.list();
  }

  @Get('models')
  @ApiOkResponse({ type: CatalogModelsResponseDto })
  async listModels(): Promise<CatalogModelsResponseDto> {
    return { items: await this.catalog.listModels() };
  }

  @Patch('models/:id')
  @ApiOkResponse({ type: CatalogModelResponseDto })
  @ApiBadRequestResponse({ type: HttpErrorResponseDto })
  @ApiNotFoundResponse({ type: HttpErrorResponseDto })
  updateModel(
    @Param('id') id: string,
    @Body() model: CatalogModelRequestDto,
  ): Promise<CatalogModelResponseDto> {
    return this.catalog.updateModel(id, model);
  }

  @Post()
  @ApiCreatedResponse({ type: AdminProductResponseDto })
  @ApiBadRequestResponse({ type: HttpErrorResponseDto })
  @ApiConflictResponse({ type: HttpErrorResponseDto })
  @ApiNotFoundResponse({ type: HttpErrorResponseDto })
  create(@Body() product: AdminProductRequestDto): Promise<AdminProductResponseDto> {
    return this.catalog.create(product);
  }

  @Patch(':id')
  @ApiOkResponse({ type: AdminProductResponseDto })
  @ApiBadRequestResponse({ type: HttpErrorResponseDto })
  @ApiConflictResponse({ type: HttpErrorResponseDto })
  @ApiNotFoundResponse({ type: HttpErrorResponseDto })
  update(
    @Param('id') id: string,
    @Body() product: AdminProductRequestDto,
  ): Promise<AdminProductResponseDto> {
    return this.catalog.update(id, product);
  }
}
