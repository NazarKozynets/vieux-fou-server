import { Body, Controller, Inject, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiPayloadTooLargeResponse,
} from '@nestjs/swagger';
import { SubscribeNewsletterUseCase } from '../../application/subscribe-newsletter';
import { NewsletterRequestDto, NewsletterResponseDto } from './newsletter.dto';
import { HttpErrorResponseDto } from '../../../../presentation/http/http-error.dto';

@ApiTags('Newsletter')
@Controller('newsletter')
export class NewsletterController {
  constructor(
    @Inject(SubscribeNewsletterUseCase) private readonly subscribe: SubscribeNewsletterUseCase,
  ) {}

  @Post()
  @ApiOperation({ operationId: 'subscribeNewsletter' })
  @ApiCreatedResponse({ type: NewsletterResponseDto })
  @ApiBadRequestResponse({ type: HttpErrorResponseDto })
  @ApiTooManyRequestsResponse({ type: HttpErrorResponseDto })
  @ApiPayloadTooLargeResponse({ type: HttpErrorResponseDto })
  create(@Body() body: NewsletterRequestDto): Promise<NewsletterResponseDto> {
    return this.subscribe.execute(body.email, body.consent);
  }
}
