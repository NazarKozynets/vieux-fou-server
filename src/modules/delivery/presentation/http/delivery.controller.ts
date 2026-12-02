import { Controller, Get, Inject, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { HttpErrorResponseDto } from '../../../../presentation/http/http-error.dto';
import { BrowseDeliveryUseCase } from '../../application/browse-delivery';
import { DeliveryBranchesQueryDto, DeliveryCitiesQueryDto } from './delivery-query.dto';
import {
  DeliveryBranchesResponseDto,
  DeliveryCitiesResponseDto,
  DeliveryOptionsResponseDto,
} from './delivery-response.dto';

@ApiTags('Delivery')
@Controller('delivery')
export class DeliveryController {
  constructor(@Inject(BrowseDeliveryUseCase) private readonly delivery: BrowseDeliveryUseCase) {}

  @Get('options')
  @ApiOperation({ operationId: 'getDeliveryOptions' })
  @ApiOkResponse({ type: DeliveryOptionsResponseDto })
  options(): DeliveryOptionsResponseDto {
    return this.delivery.options();
  }

  @Get('cities')
  @ApiOperation({ operationId: 'searchDeliveryCities' })
  @ApiOkResponse({ type: DeliveryCitiesResponseDto })
  @ApiBadRequestResponse({ type: HttpErrorResponseDto })
  @ApiServiceUnavailableResponse({ type: HttpErrorResponseDto })
  cities(@Query() query: DeliveryCitiesQueryDto): Promise<DeliveryCitiesResponseDto> {
    return this.delivery.cities(query);
  }

  @Get('branches')
  @ApiOperation({ operationId: 'searchDeliveryBranches' })
  @ApiOkResponse({ type: DeliveryBranchesResponseDto })
  @ApiBadRequestResponse({ type: HttpErrorResponseDto })
  @ApiServiceUnavailableResponse({ type: HttpErrorResponseDto })
  branches(@Query() query: DeliveryBranchesQueryDto): Promise<DeliveryBranchesResponseDto> {
    return this.delivery.branches(query);
  }
}
