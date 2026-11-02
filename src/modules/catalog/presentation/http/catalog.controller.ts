import { Controller, Get, Inject, Param } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { GetCatalogUseCase } from '../../application/get-catalog';
import { ProductResponseDto } from './product-response.dto';
import { HttpErrorResponseDto } from '../../../../presentation/http/http-error.dto';

@ApiTags('Catalog')
@Controller('products')
export class CatalogController {
  constructor(@Inject(GetCatalogUseCase) private readonly catalog: GetCatalogUseCase) {}
  @Get()
  @ApiOperation({ operationId: 'listProducts' })
  @ApiOkResponse({ type: ProductResponseDto, isArray: true })
  list(): Promise<ProductResponseDto[]> {
    return this.catalog.list();
  }

  @Get(':slug')
  @ApiOperation({ operationId: 'getProduct' })
  @ApiOkResponse({ type: ProductResponseDto })
  @ApiNotFoundResponse({ type: HttpErrorResponseDto })
  find(@Param('slug') slug: string): Promise<ProductResponseDto> {
    return this.catalog.bySlug(slug);
  }
}
